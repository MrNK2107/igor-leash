import { randomBytes } from 'node:crypto';
import { createBridge } from './bridge';
import { loadConfig } from './config';
import { createHttpServer, listenLocal } from './http';
import { createLogger } from './log';
import { connectRosbridge } from './ros';

/**
 * Wiring: config from env (refuses without LEASH_GATE_KEY), rosbridge client, bridge core and
 * the 127.0.0.1 HTTP API. Run with `npm run start -w deploy/leash-bridge`.
 */
export async function main(env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const config = loadConfig(env);
  if (!config.ok) {
    process.stderr.write(`leash-bridge: ${config.error}\n`);
    return 1;
  }
  const c = config.value;
  const log = createLogger(c.key, (line) => process.stderr.write(`${line}\n`));
  const session = randomBytes(8).toString('hex');
  const port = connectRosbridge(c.rosbridgeUrl, log);
  const bridge = createBridge({
    config: c,
    port,
    session,
    log,
    timers: {
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    },
  });
  const server = createHttpServer({ bridge, key: c.key, log });
  const bound = await listenLocal(server, c.port);
  log(
    `listening on http://127.0.0.1:${bound} for ${c.mapId}/${c.scenarioId} (session ${session}), rosbridge ${c.rosbridgeUrl}`,
  );
  await new Promise<void>((resolve) => {
    const stop = () => resolve();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  bridge.close();
  server.close();
  return 0;
}
