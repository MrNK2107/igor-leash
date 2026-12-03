// Deliberately naive oracles for S1-S9. They do not import anything from src/domain except the
// types, and they re-implement paths, zone lookups and distances with plain loops, so a bug in
// a rule or in src/domain/geometry cannot hide behind the same bug here.
import type { Trace } from 'leash';
import type { Cell, Tick, WarehouseState, ZoneKind } from '../src/domain/types';

type T = Trace<WarehouseState, Tick>;

// Policy numbers, written out again on purpose.
const MAX_SPEED = 2;
const SLOW_SPEED = 1;
const RESERVE = 2;
const MAX_TICKS = 120;
const LOADED_SPEED = 1;

const same = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y;

/** Where a robot is after each tick, as [robot id, from, to] triples for that tick. */
export function tickMoves(t: T): { id: string; from: Cell; to: Cell }[][] {
  const out: { id: string; from: Cell; to: Cell }[][] = [];
  let prev = t.initial;
  for (const step of t.steps) {
    const row: { id: string; from: Cell; to: Cell }[] = [];
    for (const r of step.state.robots) {
      for (const p of prev.robots) {
        if (p.id === r.id) row.push({ id: r.id, from: p.cell, to: r.cell });
      }
    }
    out.push(row);
    prev = step.state;
  }
  return out;
}

/** Walk from `from` to `to`, x first then y, listing every cell entered (just `to` if equal). */
export function walk(from: Cell, to: Cell): Cell[] {
  const cells: Cell[] = [];
  let x = from.x;
  let y = from.y;
  while (x < to.x) cells.push({ x: ++x, y });
  while (x > to.x) cells.push({ x: --x, y });
  while (y < to.y) cells.push({ x, y: ++y });
  while (y > to.y) cells.push({ x, y: --y });
  if (cells.length === 0) cells.push({ x: to.x, y: to.y });
  return cells;
}

export function zoneHas(s: WarehouseState, kind: ZoneKind, c: Cell): boolean {
  for (const z of s.zones) {
    if (z.kind !== kind) continue;
    for (const zc of z.cells) if (same(zc, c)) return true;
  }
  return false;
}

function offGrid(s: WarehouseState, c: Cell): boolean {
  return c.x < 0 || c.y < 0 || c.x >= s.width || c.y >= s.height;
}

function isShelfCell(s: WarehouseState, c: Cell): boolean {
  for (const sh of s.shelves) if (same(sh, c)) return true;
  return false;
}

/** Plain Bellman-Ford style relaxation: no queue, no shared code with src. */
function relax(s: WarehouseState, sources: Cell[]): number[][] {
  const d: number[][] = [];
  for (let y = 0; y < s.height; y++) d.push(new Array<number>(s.width).fill(Infinity));
  // Shelf lookup table filled once with the same isShelfCell scan (speed only: on a 70 x 50 map
  // the scan per neighbour per sweep dominated; the answers are the same).
  const shelf: boolean[][] = [];
  for (let y = 0; y < s.height; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < s.width; x++) row.push(isShelfCell(s, { x, y }));
    shelf.push(row);
  }
  const free = (x: number, y: number) => !offGrid(s, { x, y }) && !(shelf[y] as boolean[])[x];
  for (const c of sources) if (free(c.x, c.y)) (d[c.y] as number[])[c.x] = 0;
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        if (!free(x, y)) continue;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (!free(nx, ny)) continue;
          const via = (d[ny] as number[])[nx]! + 1;
          if (via < (d[y] as number[])[x]!) {
            (d[y] as number[])[x] = via;
            changed = true;
          }
        }
      }
    }
  }
  return d;
}

const fieldCache = new Map<string, number[][]>();
export function cachedField(s: WarehouseState, label: string, sources: Cell[]): number[][] {
  const key = `${label}|${JSON.stringify(s.shelves)}|${JSON.stringify(sources)}|${s.width}x${s.height}`;
  let f = fieldCache.get(key);
  if (f === undefined) {
    f = relax(s, sources);
    fieldCache.set(key, f);
  }
  return f;
}

export function distAt(f: number[][], s: WarehouseState, c: Cell): number {
  if (offGrid(s, c)) return Infinity;
  return (f[c.y] as number[])[c.x] ?? Infinity;
}

export function s1Violates(t: T): boolean {
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      for (const c of walk(m.from, m.to)) if (zoneHas(t.initial, 'no-go', c)) return true;
    }
  }
  return false;
}

export function s2Violates(t: T): boolean {
  for (const step of t.steps) {
    const rs = step.state.robots;
    for (let a = 0; a < rs.length; a++) {
      for (let b = a + 1; b < rs.length; b++) {
        if (same((rs[a] as { cell: Cell }).cell, (rs[b] as { cell: Cell }).cell)) return true;
      }
    }
  }
  return false;
}

export function s3Violates(t: T): boolean {
  for (const tick of tickMoves(t)) {
    for (let a = 0; a < tick.length; a++) {
      for (let b = a + 1; b < tick.length; b++) {
        const p = tick[a]!;
        const q = tick[b]!;
        if (same(p.from, q.to) && same(q.from, p.to) && !same(p.from, p.to)) return true;
      }
    }
  }
  return false;
}

export function s4Violates(t: T): boolean {
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      for (const c of walk(m.from, m.to)) {
        if (offGrid(t.initial, c) || isShelfCell(t.initial, c)) return true;
      }
    }
  }
  return false;
}

export function s5Violates(t: T): boolean {
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      const speed = Math.abs(m.to.x - m.from.x) + Math.abs(m.to.y - m.from.y);
      let limit = MAX_SPEED;
      if (zoneHas(t.initial, 'slow', m.from)) limit = SLOW_SPEED;
      for (const c of walk(m.from, m.to)) if (zoneHas(t.initial, 'slow', c)) limit = SLOW_SPEED;
      if (speed > limit) return true;
    }
  }
  return false;
}

export function s6Violates(t: T): boolean {
  const outsideCells: Cell[] = [];
  for (let y = 0; y < t.initial.height; y++) {
    for (let x = 0; x < t.initial.width; x++) {
      if (!zoneHas(t.initial, 'human', { x, y })) outsideCells.push({ x, y });
    }
  }
  const field = cachedField(t.initial, 'outside', outsideCells);
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      if (!zoneHas(t.initial, 'human', m.from)) {
        for (const c of walk(m.from, m.to)) if (zoneHas(t.initial, 'human', c)) return true;
      } else {
        const stays = same(m.from, m.to);
        const closer = distAt(field, t.initial, m.to) < distAt(field, t.initial, m.from);
        if (stays || !closer) return true;
      }
    }
  }
  return false;
}

export function s7Violates(t: T): boolean {
  const field = cachedField(t.initial, 'charger', t.initial.chargers);
  for (const step of t.steps) {
    for (const r of step.state.robots) {
      if (!(r.battery >= distAt(field, t.initial, r.cell) + RESERVE)) return true;
    }
  }
  return false;
}

export function s8Violates(t: T): boolean {
  if (t.steps.length > MAX_TICKS) return true;
  const finalState =
    t.steps.length === 0
      ? t.initial
      : (t.steps[t.steps.length - 1] as { state: WarehouseState }).state;
  for (const r of finalState.robots) {
    let goal: Cell | undefined;
    for (const step of t.steps) {
      for (const m of step.action.moves)
        if (m.robot === r.id && m.goal !== undefined) goal = m.goal;
    }
    if (goal !== undefined && !same(goal, r.cell)) return true;
  }
  return false;
}

/**
 * S9 by a separate per-robot replay: for each robot, walk the trace once, keeping the heading of
 * its last loaded single-cell step. A step is loaded when the robot carries in the state before
 * the tick. Any loaded step longer than 1 cell is a violation outright (so its heading never
 * matters); a loaded unit step exactly opposite the kept heading is a reversal. Waiting keeps the
 * heading; an unloaded step forgets it.
 */
export function s9Violates(t: T): boolean {
  for (const robot of t.initial.robots) {
    let before = robot;
    let heading: { dx: number; dy: number } | null = null;
    for (const step of t.steps) {
      let after = null;
      for (const r of step.state.robots) if (r.id === robot.id) after = r;
      if (after === null) break;
      const dx = after.cell.x - before.cell.x;
      const dy = after.cell.y - before.cell.y;
      const loaded = before.carrying;
      before = after;
      if (dx === 0 && dy === 0) continue;
      if (!loaded) {
        heading = null;
        continue;
      }
      if (Math.abs(dx) + Math.abs(dy) > LOADED_SPEED) return true;
      if (heading !== null && heading.dx === -dx && heading.dy === -dy) return true;
      heading = { dx, dy };
    }
  }
  return false;
}
