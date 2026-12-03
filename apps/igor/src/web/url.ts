import { z } from 'zod';
import { MAP_IDS, scenarioById, scenariosFor, type MapId } from '../world';

/** What the browser starts on when the URL does not say (igor-world requirement 5). */
export const DEFAULT_MAP: MapId = 'fulfilment';
export const DEFAULT_SCENARIO = 'night-pick';
export const DEFAULT_SEED = 1;
const MAX_SEED = 1_000_000;

export interface WorldChoice {
  mapId: MapId;
  scenarioId: string;
  seed: number;
}

export interface UrlChoice extends WorldChoice {
  /** One plain sentence when a URL value was ignored, else null. */
  reason: string | null;
  debug: boolean;
  /** `?ros=1`: talk to the local leash-bridge (ROS live mode, igor-amr task 18). */
  ros: boolean;
  /** `?mode=recording`: open the Gazebo recording (igor-amr task 23). */
  mode: 'scripted' | 'recording';
}

const mapSchema = z.enum(MAP_IDS);
const scenarioSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const seedSchema = z.coerce.number().int().min(0).max(MAX_SEED);

function defaultScenario(mapId: MapId): string {
  return mapId === DEFAULT_MAP ? DEFAULT_SCENARIO : (scenariosFor(mapId)[0]?.id ?? '');
}

/**
 * Reads `?map=<id>&scenario=<id>&seed=<n>&debug=1` with zod. Anything missing gets the default;
 * anything invalid falls back to the default too, and the first problem is reported once as a
 * plain sentence (`reason`), so a bad link never breaks the page.
 */
export function parseWorldUrl(search: string): UrlChoice {
  const q = new URLSearchParams(search);
  const reasons: string[] = [];

  const rawMap = q.get('map');
  let mapId = DEFAULT_MAP;
  if (rawMap !== null) {
    const m = mapSchema.safeParse(rawMap);
    if (m.success) mapId = m.data;
    else reasons.push(`Unknown map in the link, showing ${DEFAULT_MAP} instead.`);
  }

  const rawScenario = q.get('scenario');
  let scenarioId = defaultScenario(mapId);
  if (rawScenario !== null) {
    const s = scenarioSchema.safeParse(rawScenario);
    if (s.success && scenarioById(mapId, s.data) !== undefined) scenarioId = s.data;
    else reasons.push(`Unknown scenario for ${mapId} in the link, showing ${scenarioId} instead.`);
  }

  const rawSeed = q.get('seed');
  let seed = DEFAULT_SEED;
  if (rawSeed !== null) {
    const n = seedSchema.safeParse(rawSeed.trim() === '' ? undefined : rawSeed);
    if (n.success) seed = n.data;
    else
      reasons.push(
        `The seed in the link must be a whole number from 0 to ${MAX_SEED}, using ${DEFAULT_SEED}.`,
      );
  }

  return {
    mapId,
    scenarioId,
    seed,
    reason: reasons[0] ?? null,
    debug: q.get('debug') === '1',
    ros: q.get('ros') === '1',
    mode: q.get('mode') === 'recording' ? 'recording' : 'scripted',
  };
}

/** The query string with `mode=recording` set or removed; every other parameter is kept. */
export function modeSearch(search: string, mode: 'scripted' | 'recording'): string {
  const q = new URLSearchParams(search);
  if (mode === 'recording') q.set('mode', 'recording');
  else q.delete('mode');
  const s = q.toString();
  return s === '' ? '' : `?${s}`;
}

/**
 * The query string for a world choice: `map`, `scenario` and `seed` are written (in that order),
 * every other parameter of `search` is kept. Used with `history.replaceState`, so a shared link
 * opens the same map, scenario and seed.
 */
export function worldSearch(search: string, choice: WorldChoice): string {
  const q = new URLSearchParams(search);
  for (const k of ['map', 'scenario', 'seed']) q.delete(k);
  const out = new URLSearchParams();
  out.set('map', choice.mapId);
  out.set('scenario', choice.scenarioId);
  out.set('seed', String(choice.seed));
  for (const [k, v] of q) out.append(k, v);
  return `?${out.toString()}`;
}
