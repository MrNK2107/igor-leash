import type { ScenarioWorld } from '../../world';

/**
 * Scene labels (PACT style small mono tags): which ones exist, where they sit, and which ones are
 * shown when they would overlap on screen. Pure, no DOM.
 */

export type LabelKind = 'robot' | 'reject' | 'aisle' | 'dock' | 'area' | 'human' | 'slow' | 'lane';

export interface LabelSpec {
  id: string;
  text: string;
  kind: LabelKind;
  /** Anchor in scene metres. */
  x: number;
  y: number;
  z: number;
  /** Higher wins a collision. Robots and the rejection tag are never hidden. */
  priority: number;
}

export const MAX_LABELS = 60;

const PRIORITY: Readonly<Record<LabelKind, number>> = {
  reject: 100,
  robot: 90,
  aisle: 40,
  dock: 40,
  area: 30,
  human: 20,
  slow: 15,
  lane: 10,
};

const centre = (r: { x0: number; z0: number; x1: number; z1: number }) => ({
  x: (r.x0 + r.x1) / 2,
  z: (r.z0 + r.z1) / 2,
});

/**
 * The static labels of a World: aisles at their mouths, dock doors, areas and rooms, chargers,
 * the larger pedestrian zones and slow zones, staging lanes. Full names, never truncated.
 */
export function worldLabels(w: ScenarioWorld): LabelSpec[] {
  const out: LabelSpec[] = [];
  const add = (id: string, text: string, kind: LabelKind, x: number, y: number, z: number) =>
    out.push({ id, text, kind, x, y, z, priority: PRIORITY[kind] });
  for (const a of w.aisles)
    add(`label-${a.id}`, a.name, 'aisle', (a.rect.x0 + a.rect.x1) / 2, 0.2, a.rect.z1 + 0.9);
  for (const d of w.docks) {
    const c = centre(d.apron);
    add(`label-${d.id}`, d.name, 'dock', c.x - 0.6, 0.2, c.z);
  }
  for (const a of w.areas) {
    if (a.kind === 'racking' || a.kind === 'docks') continue;
    const c = centre(a.rect);
    add(`label-${a.id}`, a.name, 'area', c.x, 0.3, c.z);
  }
  for (const r of w.rooms) {
    const c = centre(r.rect);
    add(`label-${r.id}`, r.name, 'area', c.x, 0.3, c.z);
  }
  if (w.chargers.length > 0) {
    const xs = w.chargers.map((c) => c.cell.x + 0.5);
    const zs = w.chargers.map((c) => c.cell.y + 0.5);
    const n = w.chargers.length;
    add(
      'label-chargers',
      n === 1 ? (w.chargers[0]?.name ?? 'Charger') : `Chargers 1-${n}`,
      'area',
      xs.reduce((s, v) => s + v, 0) / n,
      0.3,
      Math.max(...zs) + 0.9,
    );
  }
  for (const z of w.zones) {
    if (z.kind === 'no-go') continue;
    const area = z.rects.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
    if (z.kind === 'human' && (area < 20 || z.derivedFrom === 'bulk-store')) continue;
    const r = z.rects[0];
    if (r === undefined) continue;
    const c = centre(r);
    add(`label-${z.id}`, z.name, z.kind === 'human' ? 'human' : 'slow', c.x, 0.1, c.z);
  }
  for (const s of w.staging) {
    const c = centre(s.rect);
    add(`label-${s.id}`, s.name, 'lane', c.x, 0.1, c.z);
  }
  return out.slice(0, MAX_LABELS);
}

/** Estimated on-screen size of a label in CSS pixels (11 px mono, 6 px padding each side). */
export function labelSize(text: string): { w: number; h: number } {
  return { w: Math.ceil(text.length * 6.7 + 14), h: 18 };
}

/**
 * Greedy declutter: walk labels from the highest priority down and keep each one whose screen
 * box (centred on x, y) does not overlap a kept one. `boxes` holds x, y, w, h per label;
 * `onScreen[i]` 0 means the anchor is off screen or behind the camera. Writes 1/0 into `shown`.
 * `order` is the label indices sorted by priority (highest first), computed once. The first
 * `pinned` entries of `order` (robots, the rejection tag) are always shown when on screen.
 */
export function declutter(
  boxes: Float32Array,
  onScreen: Uint8Array,
  order: Int32Array,
  shown: Uint8Array,
  pinned = 0,
  gap = 2,
): void {
  shown.fill(0);
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi] ?? 0;
    if (onScreen[i] !== 1) continue;
    if (oi < pinned) {
      // pinned tags are always shown; one that lands on another pinned tag slides right
      for (let tries = 0; tries < 4; tries++) {
        let hit = -1;
        for (let oj = 0; oj < oi && hit < 0; oj++) {
          const j = order[oj] ?? 0;
          if (shown[j] !== 1) continue;
          if (
            Math.abs((boxes[i * 4] ?? 0) - (boxes[j * 4] ?? 0)) <
              ((boxes[i * 4 + 2] ?? 0) + (boxes[j * 4 + 2] ?? 0)) / 2 + gap &&
            Math.abs((boxes[i * 4 + 1] ?? 0) - (boxes[j * 4 + 1] ?? 0)) <
              ((boxes[i * 4 + 3] ?? 0) + (boxes[j * 4 + 3] ?? 0)) / 2 + gap
          ) {
            hit = j;
          }
        }
        if (hit < 0) break;
        boxes[i * 4] =
          (boxes[hit * 4] ?? 0) + ((boxes[hit * 4 + 2] ?? 0) + (boxes[i * 4 + 2] ?? 0)) / 2 + gap;
      }
      shown[i] = 1;
      continue;
    }
    const x = boxes[i * 4] ?? 0;
    const y = boxes[i * 4 + 1] ?? 0;
    const w = (boxes[i * 4 + 2] ?? 0) / 2 + gap;
    const h = (boxes[i * 4 + 3] ?? 0) / 2 + gap;
    let free = true;
    for (let oj = 0; oj < oi && free; oj++) {
      const j = order[oj] ?? 0;
      if (shown[j] !== 1) continue;
      const dx = Math.abs(x - (boxes[j * 4] ?? 0));
      const dy = Math.abs(y - (boxes[j * 4 + 1] ?? 0));
      if (dx < w + (boxes[j * 4 + 2] ?? 0) / 2 && dy < h + (boxes[j * 4 + 3] ?? 0) / 2)
        free = false;
    }
    shown[i] = free ? 1 : 0;
  }
}

/** Indices sorted by priority, highest first (ties keep their order). */
export function priorityOrder(specs: readonly { priority: number }[]): Int32Array {
  const idx = specs.map((_, i) => i);
  idx.sort((a, b) => (specs[b]?.priority ?? 0) - (specs[a]?.priority ?? 0) || a - b);
  return Int32Array.from(idx);
}

/**
 * Robots win collisions with static labels: hide every static label (indices below `statics`)
 * whose box overlaps a robot body box (`bodies`: x, y, w, h per robot, screen pixels).
 */
export function hideOverBodies(
  boxes: Float32Array,
  shown: Uint8Array,
  statics: number,
  bodies: Float32Array,
  robots: number,
): void {
  for (let i = 0; i < statics; i++) {
    if (shown[i] !== 1) continue;
    const x = boxes[i * 4] ?? 0;
    const y = boxes[i * 4 + 1] ?? 0;
    const w = (boxes[i * 4 + 2] ?? 0) / 2;
    const h = (boxes[i * 4 + 3] ?? 0) / 2;
    for (let r = 0; r < robots; r++) {
      const dx = Math.abs(x - (bodies[r * 4] ?? 0));
      const dy = Math.abs(y - (bodies[r * 4 + 1] ?? 0));
      if (dx < w + (bodies[r * 4 + 2] ?? 0) / 2 && dy < h + (bodies[r * 4 + 3] ?? 0) / 2) {
        shown[i] = 0;
        break;
      }
    }
  }
}

/**
 * Static labels stay clear of the stage's own overlay controls (the 3D/2D toggle, the notice, the
 * legend): hide every static label (indices below `statics`) whose box, grown by `margin` pixels,
 * overlaps a keep-out rectangle (`rects`: x, y, w, h top-left, screen pixels, `count` of them).
 */
export function hideOverRects(
  boxes: Float32Array,
  shown: Uint8Array,
  statics: number,
  rects: Float32Array,
  count: number,
  margin = 4,
): void {
  for (let i = 0; i < statics; i++) {
    if (shown[i] !== 1) continue;
    const cx = boxes[i * 4] ?? 0;
    const cy = boxes[i * 4 + 1] ?? 0;
    const hw = (boxes[i * 4 + 2] ?? 0) / 2 + margin;
    const hh = (boxes[i * 4 + 3] ?? 0) / 2 + margin;
    for (let r = 0; r < count; r++) {
      const x = rects[r * 4] ?? 0;
      const y = rects[r * 4 + 1] ?? 0;
      const w = rects[r * 4 + 2] ?? 0;
      const h = rects[r * 4 + 3] ?? 0;
      if (cx + hw > x && cx - hw < x + w && cy + hh > y && cy - hh < y + h) {
        shown[i] = 0;
        break;
      }
    }
  }
}
