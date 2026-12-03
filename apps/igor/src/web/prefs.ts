import { z } from 'zod';
import { DEFAULT_LAYERS, LAYER_IDS, type Layers } from './layers';

/**
 * The only thing kept in localStorage: view preferences, the LAYERS switches and the voice
 * opt-in. Everything read back is validated; layers and voice are optional so older saved prefs
 * keep their view and speed.
 */
export const PREFS_KEY = 'leash.igor.prefs.v1';

export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
export type ViewMode = 'perspective' | 'top';

const layersSchema = z
  .object(Object.fromEntries(LAYER_IDS.map((id) => [id, z.boolean().optional()])))
  .transform((v): Layers => {
    const out: Layers = { ...DEFAULT_LAYERS };
    for (const id of LAYER_IDS) {
      const b = v[id];
      if (typeof b === 'boolean') out[id] = b;
    }
    return out;
  });

const prefsSchema = z.object({
  view: z.enum(['perspective', 'top']),
  speed: z.union([z.literal(0.5), z.literal(1), z.literal(2), z.literal(4)]),
  layers: layersSchema.optional(),
  voice: z.boolean().optional(),
});

export interface Prefs {
  view: ViewMode;
  speed: Speed;
  layers: Layers;
  /** Push-to-talk opted in from the SCOPE panel (off by default, igor-amr requirement 13.1). */
  voice: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  view: 'perspective',
  speed: 1,
  layers: { ...DEFAULT_LAYERS },
  voice: false,
};

/** The slice of `Storage` we use. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Never throws: missing, corrupt or out-of-range data gives the defaults. */
export function loadPrefs(storage: StorageLike | undefined): Prefs {
  if (storage === undefined) return DEFAULT_PREFS;
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (raw === null) return DEFAULT_PREFS;
    const parsed = prefsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_PREFS;
    return {
      view: parsed.data.view,
      speed: parsed.data.speed,
      layers: parsed.data.layers ?? { ...DEFAULT_LAYERS },
      voice: parsed.data.voice ?? false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(storage: StorageLike | undefined, prefs: Prefs): void {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // storage full or blocked: preferences just are not remembered
  }
}

/** localStorage if the browser allows it. */
export function browserStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
