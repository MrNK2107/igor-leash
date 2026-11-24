import type { Rule, Violation } from 'leash';
import { MAX_PLAN_TICKS } from '../constants';
import { describeCell, robotLabel } from '../describe';
import { manhattan, sameCell } from '../geometry';
import type { Cell, Tick, WarehouseState } from '../types';
import type { IgorTrace } from './util';

/**
 * S8: finite, bounded plan duration. At most 120 ticks, and no robot may be left mid-path: the
 * last move of a robot that declares a `goal` must have brought it to that goal by the end.
 */
export const s8: Rule<WarehouseState, Tick> = {
  id: 'S8',
  description: 'A plan may take at most 120 ticks and must not stop while a robot is mid-path.',
  check(trace: IgorTrace) {
    const out: Violation[] = [];
    const ticks = trace.steps.length;
    if (ticks > MAX_PLAN_TICKS) {
      out.push({
        rule: 'S8',
        step: MAX_PLAN_TICKS,
        message: `The plan would take ${ticks} ticks, more than the limit of ${MAX_PLAN_TICKS}.`,
      });
    }
    const last = trace.steps[ticks - 1]?.state ?? trace.initial;
    const goals = new Map<string, Cell>();
    for (const s of trace.steps) {
      for (const m of s.action.moves) {
        if (m.goal !== undefined) goals.set(m.robot, m.goal);
      }
    }
    for (const r of last.robots) {
      const goal = goals.get(r.id);
      if (goal === undefined || sameCell(goal, r.cell)) continue;
      out.push({
        rule: 'S8',
        step: Math.max(0, ticks - 1),
        subject: r.id,
        message: `${robotLabel(r.id)} would still be ${manhattan(goal, r.cell)} cells short of its goal, ${describeCell(last, goal)}, when the plan ends at tick ${ticks}.`,
      });
    }
    return out;
  },
};
