import { createRng, type Plan, type Violation } from 'leash';
import { igorDomain } from '../domain/domain';
import { robotLabel } from '../domain/describe';
import { sweptCells, zonesAt } from '../domain/geometry';
import type { Cell, Tick, WarehouseState, ZoneKind } from '../domain/types';

/** Where to draw the red ring after a rejection, and the text tag next to it. */
export interface Focus {
  cell: Cell;
  tag: string;
  /** Zone name to emphasise, when the violation is about a zone. */
  zone?: string;
}

const RULE_ZONE_KIND: Readonly<Record<string, ZoneKind>> = {
  S1: 'no-go',
  S5: 'slow',
  S6: 'human',
};

/**
 * Presentation only: finds a cell to point at for a violation the verifier already produced.
 * It never decides anything; a null result just means "no ring". Everything is re-derived from
 * the same pure domain functions, and any failure yields null.
 */
export function locateFocus(
  world: WarehouseState,
  plan: Plan,
  violation: Violation,
  seed: number,
): Focus | null {
  try {
    if (violation.step === undefined) return null;
    const compiled = igorDomain.compile(plan, world, { rng: createRng(seed), grants: new Set() });
    if (!compiled.ok) return null;
    const actions: readonly Tick[] = compiled.value;
    let state = world;
    for (let i = 0; i < violation.step; i++) {
      const a = actions[i];
      if (a === undefined) return null;
      state = igorDomain.apply(state, a);
    }
    const tick = actions[violation.step];
    if (tick === undefined) return null;
    const move =
      tick.moves.find((m) => m.robot === violation.subject) ??
      (violation.subject === undefined ? tick.moves[0] : undefined);
    if (move === undefined) return null;
    const from = state.robots.find((r) => r.id === move.robot)?.cell;
    if (from === undefined) return null;

    const kind = RULE_ZONE_KIND[violation.rule];
    const path = [...sweptCells(from, move.to), from];
    if (kind !== undefined) {
      for (const cell of path) {
        const zone = zonesAt(world, cell).find((z) => z.kind === kind);
        if (zone !== undefined) {
          return { cell, zone: zone.name, tag: `${violation.rule}: ${zone.label}` };
        }
      }
    }
    return { cell: move.to, tag: `${violation.rule}: ${robotLabel(move.robot)}` };
  } catch {
    return null;
  }
}
