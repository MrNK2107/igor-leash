import { describe, expect, it } from 'vitest';
import {
  Beat,
  isPersonZoneRejection,
  routeCellsOf,
  submitAvoidingWorker,
  Watch,
  workerClearOfRoute,
  type BridgeReply,
  type Ctx,
  type DemoIo,
  type WorkerLoop,
} from '../src/demo';
import { clockMsg, FakeRos, TOPICS } from './fakes';

const LOOP: WorkerLoop = {
  periodS: 90,
  b: [52.5, -20.5],
  waypoints: [
    [0, 44.5, -20.5, 0],
    [45, 52.5, -20.5, 0],
    [90, 44.5, -20.5, 0],
  ],
};

const personReject: BridgeReply = {
  status: 409,
  body: {
    status: 'rejected',
    source: 'leash',
    violations: [
      {
        rule: 'S6',
        message: 'Robot 1 would enter the person zone 1, which is a human zone where people walk.',
      },
    ],
  },
};
const s1Reject: BridgeReply = {
  status: 409,
  body: {
    status: 'rejected',
    source: 'leash',
    violations: [{ rule: 'S1', message: 'Robot 1 would enter the dock door, a no-go zone.' }],
  },
};
const approved: BridgeReply = { status: 200, body: { status: 'approved', source: 'gate' } };

function zonesMsg(t: number, ids: string[]) {
  return {
    data: JSON.stringify({
      t,
      zones: ids.map((id) => ({
        id,
        label: 'person zone 1',
        cells: [[50, 20]],
        x: 50.5,
        y: -20.5,
        seenBy: 'robot_2/camera_optical_link',
        detectedMs: t,
        expiresMs: t + 5000,
      })),
    }),
  };
}

/** A fake driver: scripted bridge replies, a sim clock that moves 1:1 with the fake wall clock. */
function fixture(
  replies: BridgeReply[],
  opts: { loop?: boolean; zonesAt?: (simMs: number) => string[] },
) {
  const ros = new FakeRos();
  const w = new Watch(ros);
  let wall = 0;
  const calls: unknown[] = [];
  const logs: string[] = [];
  const setSim = (ms: number) => {
    ros.emit(TOPICS.clock, clockMsg(ms));
    ros.emit(TOPICS.dynamicZones, zonesMsg(ms, opts.zonesAt?.(ms) ?? []));
  };
  setSim(1000);
  const io: DemoIo = {
    bridge: (_m, _p, body) => {
      calls.push(body);
      const r = replies.shift();
      if (r === undefined) throw new Error('unexpected extra POST /plan');
      return Promise.resolve(r);
    },
    ros,
    gz: () => Promise.resolve(true),
    camera: () => Promise.resolve(),
    teleop: () => Promise.resolve(undefined),
    recordTiny: () => Promise.resolve(''),
    sleep: (ms) => {
      wall += ms;
      setSim(w.simMs + ms);
      return Promise.resolve();
    },
    wallMs: () => wall,
    log: (l) => logs.push(l),
  };
  if (opts.loop === true) io.workerLoop = () => LOOP;
  const ctx: Ctx = {
    io,
    w,
    map: { width: 0, height: 0, blocked: new Set(), zones: [] },
  };
  return { ctx, b: new Beat(ctx, 2, 'test'), calls };
}

const WHAT = { phrase: 'Clear aisle H' };

describe('submitAvoidingWorker', () => {
  it('resubmits once after an S6 person-zone rejection, when the zone expires', async () => {
    const f = fixture([personReject, approved], {
      zonesAt: (t) => (t < 8000 ? ['dyn-person-1'] : []),
    });
    const r = await submitAvoidingWorker(f.ctx, f.b, WHAT, 'test');
    expect(r.body['status']).toBe('approved');
    expect(f.calls).toHaveLength(2);
  });

  it('resubmits once the worker has walked 3 m away although a zone is always live', async () => {
    const f = fixture([personReject, approved], {
      loop: true,
      zonesAt: () => ['dyn-person-1'],
    });
    const r = await submitAvoidingWorker(f.ctx, f.b, WHAT, 'test');
    expect(r.body['status']).toBe('approved');
    expect(f.calls).toHaveLength(2);
    expect(f.ctx.w.simMs).toBeLessThan(1000 + 2 * LOOP.periodS * 1000);
  });

  it('does not wait or retry for any other rejection', async () => {
    const f = fixture([s1Reject], { zonesAt: () => ['dyn-person-1'] });
    const r = await submitAvoidingWorker(f.ctx, f.b, WHAT, 'test');
    expect(r.body['status']).toBe('rejected');
    expect(f.calls).toHaveLength(1);
    expect(f.ctx.w.simMs).toBe(1000);
  });

  it('fails with a diagnostic when the zone outlasts two periods of sim time', async () => {
    const f = fixture([personReject], { zonesAt: () => ['dyn-person-1'] });
    await expect(submitAvoidingWorker(f.ctx, f.b, WHAT, 'test')).rejects.toThrow(
      /dyn-person-1 at \(50\.50, -20\.50\) seen by robot_2\/camera_optical_link/,
    );
    expect(f.calls).toHaveLength(1);
    expect(f.ctx.w.simMs).toBeGreaterThanOrEqual(1000 + 2 * LOOP.periodS * 1000);
  });

  it('fails with a diagnostic when the resubmit is rejected for the same zone', async () => {
    const f = fixture([personReject, personReject], {
      zonesAt: (t) => (t < 8000 ? ['dyn-person-1'] : []),
    });
    await expect(submitAvoidingWorker(f.ctx, f.b, WHAT, 'test')).rejects.toThrow(/person zone/);
    expect(f.calls).toHaveLength(2);
  });
});

describe('demo helpers', () => {
  it('isPersonZoneRejection needs S6 from Leash and a person zone in the message', () => {
    expect(isPersonZoneRejection(personReject.body)).toBe(true);
    expect(isPersonZoneRejection(s1Reject.body)).toBe(false);
    expect(
      isPersonZoneRejection({
        status: 'rejected',
        source: 'leash',
        violations: [{ rule: 'S6', message: 'Robot 1 would enter the loading dock.' }],
      }),
    ).toBe(false);
  });

  it('routeCellsOf and workerClearOfRoute use a 3 m clearance on planning cells', () => {
    const cells = routeCellsOf({
      starts: [['robot-1', 51, 19]],
      route: [[['robot-1', 51, 20]]],
    });
    expect(cells).toHaveLength(2);
    expect(routeCellsOf({ status: 'rejected' })).toBeUndefined();
    // Cell (51, 20) is the map square x 51..52, y -21..-20.
    expect(workerClearOfRoute({ x: 51.5, y: -20.5 }, cells ?? [])).toBe(false);
    expect(workerClearOfRoute({ x: 44.5, y: -20.5 }, cells ?? [])).toBe(true);
  });
});
