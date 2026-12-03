import type { Rect, ScenarioWorld } from '../world';

/**
 * Scene picking and the INSPECTOR's facts, pure (no three.js, no DOM). The scene turns a click
 * into a floor point (metres) and nearby robots; `pickAt` names the element under it.
 */

export type SelectKind =
  | 'robot'
  | 'charger'
  | 'dock'
  | 'staging'
  | 'conveyor'
  | 'workstation'
  | 'person'
  | 'forklift'
  | 'stack'
  | 'rack'
  | 'aisle'
  | 'room'
  | 'zone'
  | 'area';

export interface Selection {
  kind: SelectKind;
  id: string;
}

const inside = (r: Rect, x: number, z: number, pad = 0) =>
  x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

/**
 * The element at floor point (x, z): small and specific things first (a charger before the zone
 * around it, a workstation before the packing area), zones and areas last. Robots are picked by
 * the scene in screen space before this runs.
 */
/** The element under the point, or null. */
export function pickAt(w: ScenarioWorld, x: number, z: number): Selection | null {
  return pickFloor(w, x, z);
}

/**
 * Where a camera ray (origin o, direction d, scene metres) first meets something solid: the
 * racks, rooms, conveyors, workstations and pallet stacks as boxes standing on the floor, else
 * the floor itself (y = 0). Returns the floor point (x, z) under that hit, or null when the ray
 * never comes down to the floor.
 */
export function rayToFloor(
  w: ScenarioWorld,
  o: readonly [number, number, number],
  d: readonly [number, number, number],
): { x: number; z: number } | null {
  let best = Infinity;
  const boxes: { r: Rect; h: number }[] = [
    ...w.racks.map((r) => ({ r: r.rect, h: (r.levels[r.levels.length - 1] ?? 4) + 1.2 })),
    ...w.rooms.map((r) => ({ r: r.rect, h: r.height })),
    ...w.conveyors.map((c) => ({ r: c.rect, h: c.height + 0.2 })),
    ...w.workstations.map((s) => ({ r: s.rect, h: 1 })),
    ...w.stacks.map((s) => ({ r: s.rect, h: 0.3 + s.tiers * 1.2 })),
  ];
  for (const { r, h } of boxes) {
    const t = rayBox3(o, d, r, h);
    if (t < best) best = t;
  }
  if (d[1] < -1e-9) best = Math.min(best, -o[1] / d[1]);
  if (!Number.isFinite(best)) return null;
  return { x: o[0] + d[0] * best, z: o[2] + d[2] * best };
}

/** Slab test of a ray against the box rect x [0, h]; Infinity when it misses. */
function rayBox3(
  o: readonly [number, number, number],
  d: readonly [number, number, number],
  r: Rect,
  h: number,
): number {
  let t0 = 0;
  let t1 = Infinity;
  const lo = [r.x0, 0, r.z0];
  const hi = [r.x1, h, r.z1];
  for (let k = 0; k < 3; k++) {
    const ok = o[k] ?? 0;
    const dk = d[k] ?? 0;
    const a = lo[k] ?? 0;
    const b = hi[k] ?? 0;
    if (Math.abs(dk) < 1e-12) {
      if (ok < a || ok > b) return Infinity;
      continue;
    }
    const ta = (a - ok) / dk;
    const tb = (b - ok) / dk;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t1 < t0) return Infinity;
  }
  return t0;
}

function pickFloor(w: ScenarioWorld, x: number, z: number): Selection | null {
  for (const c of w.chargers) {
    if (Math.abs(c.cell.x + 0.5 - x) <= 0.6 && Math.abs(c.cell.y + 0.5 - z) <= 0.6)
      return { kind: 'charger', id: c.id };
  }
  for (const p of w.people) {
    if (Math.hypot(p.x - x, p.z - z) <= 0.6) return { kind: 'person', id: p.id };
  }
  for (const f of w.forklifts) {
    if (Math.hypot(f.x - x, f.z - z) <= 1.4) return { kind: 'forklift', id: f.id };
  }
  for (const d of w.docks) {
    if (inside(d.apron, x, z) || inside(d.doorRect, x, z, 0.3)) return { kind: 'dock', id: d.id };
  }
  for (const s of w.staging) if (inside(s.rect, x, z)) return { kind: 'staging', id: s.id };
  for (const s of w.workstations)
    if (inside(s.rect, x, z)) return { kind: 'workstation', id: s.id };
  for (const c of w.conveyors) if (inside(c.rect, x, z)) return { kind: 'conveyor', id: c.id };
  for (const s of w.stacks) if (inside(s.rect, x, z)) return { kind: 'stack', id: s.id };
  for (const r of w.racks) if (inside(r.rect, x, z)) return { kind: 'rack', id: r.id };
  for (const a of w.aisles) if (inside(a.rect, x, z)) return { kind: 'aisle', id: a.id };
  for (const r of w.rooms) if (inside(r.rect, x, z)) return { kind: 'room', id: r.id };
  // the smallest zone under the point: a crossing before the walkway it joins
  let best: { id: string; area: number } | null = null;
  for (const zn of w.zones) {
    for (const r of zn.rects) {
      if (!inside(r, x, z)) continue;
      const area = (r.x1 - r.x0) * (r.z1 - r.z0);
      if (best === null || area < best.area) best = { id: zn.id, area };
    }
  }
  if (best !== null) return { kind: 'zone', id: best.id };
  for (const a of w.areas) if (inside(a.rect, x, z)) return { kind: 'area', id: a.id };
  return null;
}

/** The floor rectangles that outline a selection in the scene (empty for robots and people). */
export function selectionRects(w: ScenarioWorld, sel: Selection): Rect[] {
  const one = (r: Rect | undefined) => (r === undefined ? [] : [r]);
  switch (sel.kind) {
    case 'charger': {
      const c = w.chargers.find((e) => e.id === sel.id);
      return c === undefined
        ? []
        : [{ x0: c.cell.x, z0: c.cell.y, x1: c.cell.x + 1, z1: c.cell.y + 1 }];
    }
    case 'dock':
      return one(w.docks.find((e) => e.id === sel.id)?.apron);
    case 'staging':
      return one(w.staging.find((e) => e.id === sel.id)?.rect);
    case 'workstation':
      return one(w.workstations.find((e) => e.id === sel.id)?.rect);
    case 'conveyor':
      return one(w.conveyors.find((e) => e.id === sel.id)?.rect);
    case 'stack':
      return one(w.stacks.find((e) => e.id === sel.id)?.rect);
    case 'rack':
      return one(w.racks.find((e) => e.id === sel.id)?.rect);
    case 'aisle':
      return one(w.aisles.find((e) => e.id === sel.id)?.rect);
    case 'room':
      return one(w.rooms.find((e) => e.id === sel.id)?.rect);
    case 'zone':
      return w.zones.find((e) => e.id === sel.id)?.rects ?? [];
    case 'area':
      return one(w.areas.find((e) => e.id === sel.id)?.rect);
    case 'robot':
    case 'person':
    case 'forklift':
      return [];
  }
}
