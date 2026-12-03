import { z } from 'zod';
import { frameSchema, otherEventSchema, uiEventSchema, type UiEvent, type UiFrame } from './frames';

/**
 * Browser client for rosbridge v2 JSON (igor-ros2 design 9, igor-amr design 9): subscribes to the
 * read-only `/igor/ui/**` mirrors only, never publishes (plans go through the leash-bridge, which
 * holds the key). Every message is parsed with zod; anything malformed is dropped and counted,
 * so a bad or hostile publisher on `/igor/ui/**` can blank the view but never break the page.
 */

export const ROSBRIDGE_URL = 'ws://localhost:9090';
export const UI_TOPICS = {
  frame: '/igor/ui/frame',
  events: '/igor/ui/events',
  worldHash: '/igor/ui/world_hash',
} as const;
const STRING = 'std_msgs/msg/String';
/** Largest rosbridge message read (the allowlist caps rosbridge at 64 KB too). */
export const MAX_MESSAGE_CHARS = 256 * 1024;
export const RECONNECT_MS = 2000;

/** The part of the browser `WebSocket` this client uses (a fake in tests). */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}
export type SocketFactory = (url: string) => SocketLike;

export type RosMessage =
  | { kind: 'frame'; frame: UiFrame }
  | { kind: 'event'; event: UiEvent }
  | { kind: 'worldHash'; hash: string };

export type LinkState = 'connecting' | 'open' | 'closed';

export interface RosbridgeHandlers {
  onMessage(m: RosMessage): void;
  onLink(state: LinkState): void;
  /** A message was refused by zod (or was not JSON): what to count, and why. */
  onDropped(reason: string): void;
}

export interface RosbridgeClient {
  close(): void;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const publishSchema = z.object({
  op: z.literal('publish'),
  topic: z.string().max(128),
  msg: z.object({ data: z.string().max(MAX_MESSAGE_CHARS) }),
});
const opSchema = z.object({ op: z.string().max(32) });
const hashSchema = z.string().regex(/^[0-9a-f]{16}$/);

/** One rosbridge message -> a typed message, `null` for ignored ops, or a drop reason. */
export function parseRosbridge(raw: unknown): RosMessage | null | { dropped: string } {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_CHARS) {
    return { dropped: 'not a text message or too large' };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { dropped: 'not JSON' };
  }
  const op = opSchema.safeParse(json);
  if (!op.success) return { dropped: 'no rosbridge op' };
  // status, service replies and other ops are not data for the console
  if (op.data.op !== 'publish') return null;
  const pub = publishSchema.safeParse(json);
  if (!pub.success) return { dropped: 'publish without a std_msgs/String body' };
  const { topic, msg } = pub.data;
  if (topic === UI_TOPICS.worldHash) {
    const h = hashSchema.safeParse(msg.data.trim());
    return h.success ? { kind: 'worldHash', hash: h.data } : { dropped: 'bad world hash' };
  }
  let body: unknown;
  try {
    body = JSON.parse(msg.data);
  } catch {
    return { dropped: `${topic} is not JSON` };
  }
  if (topic === UI_TOPICS.frame) {
    const f = frameSchema.safeParse(body);
    return f.success ? { kind: 'frame', frame: f.data } : { dropped: 'malformed frame' };
  }
  if (topic === UI_TOPICS.events) {
    const e = uiEventSchema.safeParse(body);
    if (e.success) return { kind: 'event', event: e.data };
    return otherEventSchema.safeParse(body).success ? null : { dropped: 'malformed event' };
  }
  return { dropped: `unexpected topic ${topic}` };
}

/**
 * Connects, subscribes to the three UI topics, reconnects every RECONNECT_MS after a close until
 * `close()` is called.
 */
export function connectRosbridge(
  socket: SocketFactory,
  handlers: RosbridgeHandlers,
  timers: Timers,
  url = ROSBRIDGE_URL,
): RosbridgeClient {
  let closed = false;
  let ws: SocketLike | null = null;
  let retry: unknown = null;

  const open = () => {
    if (closed) return;
    handlers.onLink('connecting');
    let s: SocketLike;
    try {
      s = socket(url);
    } catch {
      handlers.onLink('closed');
      retry = timers.setTimeout(open, RECONNECT_MS);
      return;
    }
    ws = s;
    s.onopen = () => {
      if (closed) return;
      for (const topic of Object.values(UI_TOPICS)) {
        s.send(
          JSON.stringify({ op: 'subscribe', id: `igor-console:${topic}`, topic, type: STRING }),
        );
      }
      handlers.onLink('open');
    };
    s.onmessage = (ev) => {
      if (closed) return;
      const m = parseRosbridge(ev.data);
      if (m === null) return;
      if ('dropped' in m) handlers.onDropped(m.dropped);
      else handlers.onMessage(m);
    };
    s.onerror = () => {};
    s.onclose = () => {
      if (ws !== s) return;
      ws = null;
      if (closed) return;
      handlers.onLink('closed');
      retry = timers.setTimeout(open, RECONNECT_MS);
    };
  };
  open();

  return {
    close() {
      closed = true;
      if (retry !== null) timers.clearTimeout(retry);
      const s = ws;
      ws = null;
      s?.close();
    },
  };
}
