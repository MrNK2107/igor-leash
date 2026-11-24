import type { Trace, Violation } from 'leash';
import { sameCell, sweptCells } from '../geometry';
import type { Cell, Tick, WarehouseState } from '../types';

export type IgorTrace = Trace<WarehouseState, Tick>;

/** One robot's move during one tick, read off two consecutive states. */
export interface RobotStep {
  id: string;
  from: Cell;
  to: Cell;
}

/** Robots of `next` paired with where they were in `prev` (matched by id). */
export function robotSteps(prev: WarehouseState, next: WarehouseState): RobotStep[] {
  const out: RobotStep[] = [];
  for (const r of next.robots) {
    const before = prev.robots.find((p) => p.id === r.id);
    if (before !== undefined) out.push({ id: r.id, from: before.cell, to: r.cell });
  }
  return out;
}

/**
 * Cells a robot enters during the tick: the swept path (x first, then y) ending on `to`; just
 * `to` for a robot that stays. The cell it starts on is not included.
 */
export function enteredCells(rs: RobotStep): Cell[] {
  return sameCell(rs.from, rs.to) ? [rs.to] : sweptCells(rs.from, rs.to);
}

/** Calls `f` for every tick of the trace with the states before and after it. */
export function eachTick(
  trace: IgorTrace,
  f: (prev: WarehouseState, next: WarehouseState, step: number, robots: RobotStep[]) => void,
): void {
  let prev = trace.initial;
  trace.steps.forEach((s, i) => {
    f(prev, s.state, i, robotSteps(prev, s.state));
    prev = s.state;
  });
}

/** Collects violations, keeping only the first one per key (a robot sitting in a zone for 30 ticks is one finding). */
export class FirstOnly {
  private readonly seen = new Set<string>();
  readonly out: Violation[] = [];
  add(key: string, v: Violation): void {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.push(v);
  }
}
