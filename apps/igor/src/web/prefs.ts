import { z } from 'zod';

/** The only thing kept in localStorage: view preferences. Everything read back is validated. */
export const PREFS_KEY = 'leash.igor.prefs.v1';

export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
export type ViewMode = 'perspective' | 'top';

const prefsSchema = z.object({
  view: z.enum(['perspective', 'top']),
  speed: z.union([z.literal(0.5), z.literal(1), z.literal(2), z.literal(4)]),
});
export type Prefs = z.infer<typeof prefsSchema>;

export const DEFAULT_PREFS: Prefs = { view: 'perspective', speed: 1 };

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
    return parsed.success ? parsed.data : DEFAULT_PREFS;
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
