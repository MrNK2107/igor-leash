import { z } from 'zod';
import { MAP_IDS, scenarioById, type MapId } from '../../../apps/igor/src/world';
import { err, ok, type Result } from 'leash';
import { Secret } from './secret';

/** Minimum key length: 32 characters, e.g. `openssl rand -hex 32` (64 hex characters). */
export const MIN_KEY_CHARS = 32;

export interface BridgeConfig {
  key: Secret;
  rosbridgeUrl: string;
  port: number;
  mapId: MapId;
  scenarioId: string;
  seed: number;
}

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const envSchema = z.object({
  ROSBRIDGE_URL: z.preprocess(
    blank,
    z
      .string()
      .regex(/^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{2,5}(\/.*)?$/, {
        message: 'must be a ws:// URL on this machine (127.0.0.1 or localhost)',
      })
      .default('ws://127.0.0.1:9090'),
  ),
  BRIDGE_PORT: z.preprocess(blank, z.coerce.number().int().min(1024).max(65535).default(8787)),
  IGOR_MAP: z.preprocess(blank, z.enum(MAP_IDS).default('fulfilment')),
  IGOR_SCENARIO: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .default('night-pick'),
  ),
  IGOR_SEED: z.preprocess(
    blank,
    z.coerce
      .number()
      .int()
      .min(0)
      .max(2 ** 31)
      .default(1),
  ),
});

/**
 * Reads the bridge configuration from the environment (validated with zod). Refuses without a
 * usable `LEASH_GATE_KEY`; no message ever contains the key's value.
 */
export function loadConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<BridgeConfig, string> {
  const raw = env['LEASH_GATE_KEY'] ?? '';
  if (raw.length === 0) {
    return err('LEASH_GATE_KEY is not set; the leash-bridge refuses to start without it.');
  }
  if (raw.length < MIN_KEY_CHARS) {
    return err(
      `LEASH_GATE_KEY is shorter than ${MIN_KEY_CHARS} characters; the leash-bridge refuses to start.`,
    );
  }
  if (!/^[\x21-\x7e]+$/.test(raw)) {
    return err(
      'LEASH_GATE_KEY must be printable ASCII without spaces; the leash-bridge refuses to start.',
    );
  }
  const parsed = envSchema.safeParse({
    ROSBRIDGE_URL: env['ROSBRIDGE_URL'],
    BRIDGE_PORT: env['BRIDGE_PORT'],
    IGOR_MAP: env['IGOR_MAP'],
    IGOR_SCENARIO: env['IGOR_SCENARIO'],
    IGOR_SEED: env['IGOR_SEED'],
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(`${String(issue?.path[0] ?? 'env')} is invalid: ${issue?.message ?? 'bad value'}.`);
  }
  const c = parsed.data;
  if (scenarioById(c.IGOR_MAP, c.IGOR_SCENARIO) === undefined) {
    return err(`IGOR_SCENARIO "${c.IGOR_SCENARIO}" is not a scenario of map ${c.IGOR_MAP}.`);
  }
  return ok({
    key: new Secret(raw),
    rosbridgeUrl: c.ROSBRIDGE_URL,
    port: c.BRIDGE_PORT,
    mapId: c.IGOR_MAP,
    scenarioId: c.IGOR_SCENARIO,
    seed: c.IGOR_SEED,
  });
}
