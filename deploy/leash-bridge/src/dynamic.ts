import { z } from 'zod';
import type { WarehouseState, Zone } from '../../../apps/igor/src/domain';

/**
 * Dynamic person zones (igor-amr 14.1, design 14 [S-a]). `igor_perception` turns a "person"
 * detection of a full robot's camera into a temporary human zone and publishes the live list on
 * `/igor/dynamic_zones`, mirrored read-only as `/igor/ui/dynamic_zones`. The bridge adds them to
 * its fleet state right before every `verify`, so Leash's S6 rejects plans through them.
 *
 * A dynamic zone only ever ADDS: its kind is always `human` (whatever the message says), it never
 * removes, shrinks or renames a static zone, and a malformed message changes nothing.
 */

export const MAX_DYNAMIC_ZONES = 8;
export const MAX_ZONE_CELLS = 400;

export const dynamicZonesSchema = z.object({
  t: z.number(),
  zones: z
    .array(
      z.object({
        id: z.string().regex(/^dyn-person-\d{1,6}$/),
        label: z.string().min(1).max(64),
        cells: z.array(z.tuple([z.number().int(), z.number().int()])).max(MAX_ZONE_CELLS),
        x: z.number().optional(),
        y: z.number().optional(),
        seenBy: z.string().max(64).optional(),
        detectedMs: z.number().optional(),
        expiresMs: z.number(),
      }),
    )
    .max(MAX_DYNAMIC_ZONES),
});
export type DynamicZones = z.infer<typeof dynamicZonesSchema>;
export type DynamicZone = DynamicZones['zones'][number];

/** The live zones of the latest message: expired ones (by the sim clock) and off-grid cells go. */
export function liveZones(
  doc: DynamicZones | undefined,
  simMs: number,
  width: number,
  height: number,
): DynamicZone[] {
  if (doc === undefined) return [];
  return doc.zones
    .filter((z) => z.expiresMs > simMs)
    .map((z) => ({
      ...z,
      cells: z.cells.filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height),
    }))
    .filter((z) => z.cells.length > 0);
}

/** The state with the live person zones added as `human` zones (static zones are untouched). */
export function withDynamicZones(
  state: WarehouseState,
  zones: readonly DynamicZone[],
): WarehouseState {
  const taken = new Set(state.zones.map((z) => z.name));
  const added: Zone[] = zones
    .filter((z) => !taken.has(z.id))
    .map((z) => ({
      name: z.id,
      label: z.label,
      kind: 'human',
      cells: z.cells.map(([x, y]) => ({ x, y })),
    }));
  return added.length === 0 ? state : { ...state, zones: [...state.zones, ...added] };
}
