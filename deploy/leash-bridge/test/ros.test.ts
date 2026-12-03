import { WebSocketServer, type ServerSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { connectRosbridge, type RosPort } from '../src/ros';

/**
 * The real roslib client (pinned 2.1.0) against a stand-in rosbridge v2 server on a local port:
 * proves roslib runs on this Node and speaks the JSON ops the real rosbridge expects
 * (igor-ros2 design 8, "30-minute fallback rule": not needed).
 */
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

function until(pred: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() > end) return reject(new Error('timed out'));
      setTimeout(tick, 10);
    };
    tick();
  });
}

describe('roslib rosbridge client', () => {
  it('advertises, publishes and subscribes with rosbridge v2 JSON ops', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => server.on('listening', resolve));
    const ops: Record<string, unknown>[] = [];
    let socket: ServerSocket | undefined;
    server.on('connection', (s) => {
      socket = s;
      s.on('message', (data) => ops.push(JSON.parse(data.toString()) as Record<string, unknown>));
    });
    const logs: string[] = [];
    const port: RosPort = connectRosbridge(`ws://127.0.0.1:${server.address().port}`, (l) =>
      logs.push(l),
    );
    cleanup = () =>
      new Promise((resolve) => {
        port.close();
        server.close(() => resolve());
      });
    let up = false;
    port.onConnection((c) => (up = c));
    await until(() => up && socket !== undefined);

    const got: unknown[] = [];
    port.subscribe('/igor/ui/world_hash', 'std_msgs/msg/String', (m) => got.push(m));
    port.publish('/igor/heartbeat', 'igor_interfaces/msg/Heartbeat', { session: 'ab', seq: 1 });
    await until(() => ops.some((o) => o['op'] === 'publish'));
    const sub = ops.find((o) => o['op'] === 'subscribe');
    expect(sub).toMatchObject({ topic: '/igor/ui/world_hash', type: 'std_msgs/msg/String' });
    expect(ops.find((o) => o['op'] === 'advertise')).toMatchObject({
      topic: '/igor/heartbeat',
      type: 'igor_interfaces/msg/Heartbeat',
    });
    expect(ops.find((o) => o['op'] === 'publish')).toMatchObject({
      topic: '/igor/heartbeat',
      msg: { session: 'ab', seq: 1 },
    });

    socket?.send(
      JSON.stringify({ op: 'publish', topic: '/igor/ui/world_hash', msg: { data: 'fc9e' } }),
    );
    await until(() => got.length === 1);
    expect(got[0]).toEqual({ data: 'fc9e' });
    expect(logs.some((l) => l.startsWith('rosbridge connected'))).toBe(true);
  });
});
