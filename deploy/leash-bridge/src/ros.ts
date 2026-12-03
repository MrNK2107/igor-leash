import { Ros, Topic } from 'roslib';

/**
 * What the bridge needs from rosbridge: publish on a topic and subscribe to one. The roslib
 * implementation below is the real one; tests use a fake with the same interface.
 */
export interface RosPort {
  publish(topic: string, type: string, msg: unknown): void;
  subscribe(topic: string, type: string, onMessage: (msg: unknown) => void): void;
  onConnection(listener: (connected: boolean) => void): void;
  close(): void;
}

/** rosbridge v2 through roslib (pinned 2.1.0; Node uses its `ws` transport). */
const RETRY_MS = 2000;

export function connectRosbridge(url: string, log: (line: string) => void): RosPort {
  const ros = new Ros({});
  const topics = new Map<string, Topic>();
  const listeners: ((connected: boolean) => void)[] = [];
  let connected = false;
  let warned = false;
  let closed = false;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const attempt = () => {
    pending = undefined;
    if (closed || connected) return;
    void ros.connect(url).catch(() => retry());
  };
  const retry = () => {
    if (!closed && pending === undefined && !connected) pending = setTimeout(attempt, RETRY_MS);
  };
  const topic = (name: string, type: string): Topic => {
    let t = topics.get(name);
    if (t === undefined) {
      t = new Topic({ ros, name, messageType: type, queue_size: 10 });
      topics.set(name, t);
    }
    return t;
  };
  ros.on('connection', () => {
    connected = true;
    warned = false;
    log(`rosbridge connected: ${url}`);
    for (const l of listeners) l(true);
  });
  ros.on('close', () => {
    if (connected) log('rosbridge connection closed; retrying every 2 s');
    connected = false;
    for (const l of listeners) l(false);
    retry();
  });
  ros.on('error', () => {
    if (!warned) log(`rosbridge not reachable on ${url}; retrying every 2 s`);
    warned = true;
    retry();
  });
  // roslib does not reconnect by itself; its topics re-subscribe and re-advertise on reconnect.
  attempt();
  return {
    publish(name, type, msg) {
      topic(name, type).publish(msg);
    },
    subscribe(name, type, onMessage) {
      topic(name, type).subscribe(onMessage);
    },
    onConnection(listener) {
      listeners.push(listener);
      if (connected) listener(true);
    },
    close() {
      closed = true;
      if (pending !== undefined) clearTimeout(pending);
      for (const t of topics.values()) {
        t.unsubscribe();
        t.unadvertise();
      }
      ros.close();
    },
  };
}
