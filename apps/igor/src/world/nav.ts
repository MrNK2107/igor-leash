/*
 * The planning grid: every solid footprint is rasterised into blocked 1 m cells (a cell is blocked
 * when a footprint overlaps its interior by more than 1 cm), and each blocked cell keeps the name
 * of the first solid that claimed it, for plain-English messages ("Rack C-east").
 */

import { cellKey, inGrid, rectCells } from './geom';
import type { Cell, NavGrid, Rect } from './types';

export interface Solid {
  name: string;
  rects: Rect[];
}

export function buildNav(width: number, height: number, solids: readonly Solid[]): NavGrid {
  const labels: Record<string, string> = {};
  const blocked = new Set<number>();
  for (const s of solids) {
    for (const r of s.rects) {
      for (const c of rectCells(r)) {
        if (!inGrid(c, width, height)) continue;
        const k = cellKey(c, width);
        if (blocked.has(k)) continue;
        blocked.add(k);
        labels[String(k)] = s.name;
      }
    }
  }
  return { width, height, blocked: [...blocked].sort((a, b) => a - b), labels };
}

/** A new grid with extra blocked cells (cells already blocked keep their label). */
export function withBlocked(nav: NavGrid, cells: readonly Cell[], label: string): NavGrid {
  const blocked = new Set(nav.blocked);
  const labels = { ...nav.labels };
  for (const c of cells) {
    if (!inGrid(c, nav.width, nav.height)) continue;
    const k = cellKey(c, nav.width);
    if (blocked.has(k)) continue;
    blocked.add(k);
    labels[String(k)] = label;
  }
  return { ...nav, blocked: [...blocked].sort((a, b) => a - b), labels };
}

export function isBlocked(nav: NavGrid, c: Cell): boolean {
  return !inGrid(c, nav.width, nav.height) || nav.blocked.includes(cellKey(c, nav.width));
}

/**
 * Breadth-first distances (4-connected) from `from` over cells that are neither blocked nor in
 * `forbidden`; -1 where unreachable.
 */
export function distancesFrom(
  nav: NavGrid,
  from: Cell,
  forbidden: ReadonlySet<number> = new Set(),
): Int32Array {
  const { width, height } = nav;
  const dist = new Int32Array(width * height).fill(-1);
  const closed = new Uint8Array(width * height);
  for (const k of nav.blocked) closed[k] = 1;
  for (const k of forbidden) if (k >= 0 && k < closed.length) closed[k] = 1;
  if (!inGrid(from, width, height)) return dist;
  const start = cellKey(from, width);
  if (closed[start] === 1) return dist;
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  dist[start] = 0;
  while (head < tail) {
    const k = queue[head++] as number;
    const x = k % width;
    const y = (k - x) / width;
    const d = (dist[k] as number) + 1;
    const next = [
      x > 0 ? k - 1 : -1,
      x < width - 1 ? k + 1 : -1,
      y > 0 ? k - width : -1,
      y < height - 1 ? k + width : -1,
    ];
    for (const n of next) {
      if (n < 0 || closed[n] === 1 || dist[n] !== -1) continue;
      dist[n] = d;
      queue[tail++] = n;
    }
  }
  return dist;
}
