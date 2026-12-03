import { describe, expect, it } from 'vitest';
import {
  connectRosbridge,
  parseRosbridge,
  RECONNECT_MS,
  UI_TOPICS,
  type RosMessage,
  type SocketLike,
} from './rosbridge';
import {
  hashStatus,
  initialRosLive,
  liveSample,
  liveVerdict,
  liveViolations,
  reduceRos,
  rosPillText,
  sendBlock,
} from './rosSlice';

const FRAME = {
  t: 1000,
  r: [['robot-1', 50500, -14500, 0, 0, 0, 0, 0, 'green', 'band_0', 90, 'following']],
};
const pub = (topic: string, data: string) =>
  JSON.stringify({ op: 'publish', topic, msg: { data } });

class FakeSocket implements SocketLike {
  sent: string[] = [];
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.onclose?.({});
  }
  receive(data: unknown) {
    this.onmessage?.({ data });
  }
}

function harness() {
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const messages: RosMessage[] = [];
  const links: string[] = [];
  const drops: string[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const client = connectRosbridge(
    (url) => {
      urls.push(url);
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    {
      onMessage: (m) => messages.push(m),
      onLink: (l) => links.push(l),
      onDropped: (r) => drops.push(r),
    },
    {
      setTimeout: (fn, ms) => timers.push({ fn, ms }),
      clearTimeout: () => {},
    },
  );
  return { client, sockets, urls, messages, links, drops, timers };
}

describe('parseRosbridge (zod on every message)', () => {
  it('reads frames, events and the world hash from the UI topics', () => {
    expect(parseRosbridge(pub(UI_TOPICS.frame, JSON.stringify(FRAME)))).toMatchObject({
      kind: 'frame',
    });
    expect(parseRosbridge(pub(UI_TOPICS.worldHash, 'fc9ef371e303d818'))).toEqual({
      kind: 'worldHash',
      hash: 'fc9ef371e303d818',
    });
    const v = parseRosbridge(
      pub(
        UI_TOPICS.events,
        JSON.stringify({
          t: 2,
          kind: 'violation',
          rule: 'monitor.estop',
          message: 'Stopped.',
          step: -1,
          subject: 'robot-1',
        }),
      ),
    );
    expect(v).toMatchObject({ kind: 'event', event: { rule: 'monitor.estop' } });
  });

  it('drops anything malformed with a reason, and ignores ops and kinds it does not use', () => {
    const dropped = [
      'not json',
      42,
      JSON.stringify({ hello: 1 }),
      JSON.stringify({ op: 'publish', topic: UI_TOPICS.frame, msg: { data: 5 } }),
      pub(UI_TOPICS.frame, '{"t":-1,"r":[]}'),
      pub(UI_TOPICS.frame, '{broken'),
      pub(UI_TOPICS.events, '{"t":1,"kind":"verdict"}'),
      pub(UI_TOPICS.worldHash, 'zzz'),
      pub('/igor/robot_1/cmd_vel', '{}'),
      'x'.repeat(300 * 1024),
    ];
    for (const d of dropped) expect(parseRosbridge(d)).toHaveProperty('dropped');
    expect(parseRosbridge(JSON.stringify({ op: 'status', level: 'error', msg: 'x' }))).toBeNull();
    expect(
      parseRosbridge(pub(UI_TOPICS.events, '{"t":1,"kind":"lifecycle","nodes":{}}')),
    ).toBeNull();
  });
});

describe('connectRosbridge', () => {
  it('subscribes to the three read-only UI topics and never publishes', () => {
    const h = harness();
    expect(h.urls).toEqual(['ws://localhost:9090']);
    h.sockets[0]?.onopen?.({});
    const ops = (h.sockets[0]?.sent ?? []).map(
      (s) => JSON.parse(s) as { op: string; topic: string },
    );
    expect(ops.map((o) => o.op)).toEqual(['subscribe', 'subscribe', 'subscribe']);
    expect(ops.map((o) => o.topic).sort()).toEqual(Object.values(UI_TOPICS).sort());
    expect(ops.every((o) => o.topic.startsWith('/igor/ui/'))).toBe(true);
    expect(h.links).toEqual(['connecting', 'open']);
  });

  it('passes good messages on, counts bad ones, and reconnects after a close', () => {
    const h = harness();
    const s = h.sockets[0];
    s?.onopen?.({});
    s?.receive(pub(UI_TOPICS.frame, JSON.stringify(FRAME)));
    s?.receive('garbage');
    expect(h.messages).toHaveLength(1);
    expect(h.drops).toEqual(['not JSON']);
    s?.onclose?.({});
    expect(h.links.at(-1)).toBe('closed');
    expect(h.timers[0]?.ms).toBe(RECONNECT_MS);
    h.timers[0]?.fn();
    expect(h.sockets).toHaveLength(2);
  });

  it('stops for good on close()', () => {
    const h = harness();
    h.client.close();
    expect(h.sockets[0]?.closed).toBe(true);
    expect(h.timers).toHaveLength(0);
    h.sockets[0]?.receive(pub(UI_TOPICS.frame, JSON.stringify(FRAME)));
    expect(h.messages).toHaveLength(0);
  });
});

describe('rosSlice', () => {
  const own = 'fc9ef371e303d818';
  const frame = (t: number, x: number) => ({
    kind: 'frame' as const,
    frame: {
      t,
      r: [['robot-1', x, -14500, 0, 0, 0, 0, 0, 'green', 'band_0', 90, 'following'] as never],
    },
  });

  it('starts off without a bridge and connecting with one', () => {
    expect(initialRosLive(own, false).link).toBe('off');
    expect(initialRosLive(own, true).link).toBe('connecting');
    expect(reduceRos(initialRosLive(own, false), { type: 'link', state: 'open' }).link).toBe('off');
  });

  it('reads the pill in words: connecting, live <map>, hash mismatch, rosbridge down', () => {
    let s = initialRosLive(own, true);
    expect(rosPillText(s, 'fulfilment')).toBe('ROS · connecting');
    s = reduceRos(s, { type: 'link', state: 'open' });
    s = reduceRos(s, { type: 'message', message: frame(100, 50000), at: 0 });
    expect(rosPillText(s, 'fulfilment')).toBe('ROS · live fulfilment');
    s = reduceRos(s, { type: 'message', message: { kind: 'worldHash', hash: own }, at: 0 });
    expect(hashStatus(s)).toBe('match');
    expect(sendBlock(s)).toBeNull();
    const bad = reduceRos(s, {
      type: 'message',
      message: { kind: 'worldHash', hash: '0000000000000000' },
      at: 0,
    });
    expect(hashStatus(bad)).toBe('mismatch');
    expect(rosPillText(bad, 'fulfilment')).toBe('ROS · hash mismatch');
    expect(sendBlock(bad)).toMatch(/Sending is off: the ROS world/);
    expect(rosPillText(reduceRos(s, { type: 'link', state: 'closed' }), 'fulfilment')).toBe(
      'ROS · rosbridge down',
    );
  });

  it('counts drops and keeps the last reason for TELEMETRY', () => {
    let s = initialRosLive(own, true);
    s = reduceRos(s, { type: 'dropped', reason: 'malformed frame' });
    s = reduceRos(s, { type: 'dropped', reason: 'not JSON' });
    expect([s.dropped, s.lastDrop]).toEqual([2, 'not JSON']);
  });

  it('draws robots from odometry, gliding between the last two frames', () => {
    let s = initialRosLive(own, true);
    expect(liveSample(s, 0)).toBeNull();
    s = reduceRos(s, { type: 'message', message: frame(100, 50000), at: 1000 });
    expect(liveSample(s, 1000)?.robots[0]?.x).toBe(50);
    s = reduceRos(s, { type: 'message', message: frame(200, 51000), at: 1100 });
    expect(liveSample(s, 1150)?.robots[0]?.x).toBeCloseTo(50.5, 6);
    expect(liveSample(s, 5000)?.robots[0]?.x).toBe(51);
    expect(liveSample(s, 5000)?.robots[0]?.z).toBe(14.5);
    // Gazebo restarted: no gliding across the restart
    s = reduceRos(s, { type: 'message', message: frame(50, 60000), at: 1200 });
    expect(s.prev).toBeNull();
  });

  it('keeps the latest verdict and runtime violations from the events topic', () => {
    let s = initialRosLive(own, true);
    for (let i = 0; i < 60; i++) {
      s = reduceRos(s, {
        type: 'message',
        message: {
          kind: 'event',
          event: { t: i, kind: 'violation', rule: 'monitor.corridor', message: `v${i}` },
        },
        at: 0,
      });
    }
    s = reduceRos(s, {
      type: 'message',
      message: {
        kind: 'event',
        event: {
          t: 99,
          kind: 'verdict',
          status: 'rejected',
          source: 'gate',
          violations: [],
          proofs: null,
        },
      },
      at: 0,
    });
    expect(s.events).toHaveLength(50);
    expect(liveViolations(s).map((v) => v.message)).toEqual(['v59', 'v58', 'v57']);
    expect(liveVerdict(s)?.status).toBe('rejected');
  });
});
