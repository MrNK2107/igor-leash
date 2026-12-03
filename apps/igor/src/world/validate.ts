/*
 * `validateWorld(world, scenario)`: the guarantees of requirement 1.11 for one map x scenario, as
 * plain-English problems (empty when the world is sound). Pass the World from `buildWorld`; the
 * scenario's events are applied here. Reachability is checked over cells that are neither blocked
 * nor inside a no-go or human zone, which is stricter than "over unblocked cells".
 */

import { cellKey, inGrid } from './geom';
import { distancesFrom, isBlocked } from './nav';
import { applyEvents } from './scenarios';
import type { Cell, Scenario, World } from './types';

const at = (c: Cell): string => `(${c.x}, ${c.y})`;

export function validateWorld(world: World, scenario: Scenario): string[] {
  const problems: string[] = [];
  let w;
  try {
    w = applyEvents(world, scenario);
  } catch (err) {
    return [
      `Scenario ${scenario.id} cannot be applied: ${err instanceof Error ? err.message : String(err)}`,
    ];
  }
  const { nav } = w;
  const { width, height } = nav;

  if (width !== w.size.width || height !== w.size.depth) {
    problems.push(
      `The planning grid is ${width} x ${height} but the building is ${w.size.width} x ${w.size.depth} m.`,
    );
  }

  const mustBeFree = (what: string, c: Cell) => {
    if (!inGrid(c, width, height)) problems.push(`${what} at ${at(c)} is outside the grid.`);
    else if (isBlocked(nav, c))
      problems.push(
        `${what} at ${at(c)} is on a blocked cell (${nav.labels[String(cellKey(c, width))] ?? 'obstacle'}).`,
      );
  };

  if (w.robots.length < 1 || w.robots.length > 6) {
    problems.push(`Scenario ${scenario.id} has ${w.robots.length} robots; it needs 1 to 6.`);
  }
  for (const r of w.robots) {
    mustBeFree(`Start of ${r.id}`, r.cell);
    if (!Number.isInteger(r.battery) || r.battery < 0 || r.battery > 100) {
      problems.push(`${r.id} has battery ${r.battery}; it must be a whole percent from 0 to 100.`);
    }
  }
  for (const c of w.chargers) mustBeFree(c.name, c.cell);
  for (const a of w.aisles) mustBeFree(`Pick cell of ${a.name}`, a.pickCell);
  mustBeFree('Packing station', w.packingCell);
  for (const p of w.places) {
    if (p.cells.length === 0) problems.push(`Place ${p.name} has no cells.`);
    for (const c of p.cells) mustBeFree(`Place ${p.name}`, c);
  }

  const starts = new Map<number, string>();
  for (const r of w.robots) {
    const k = cellKey(r.cell, width);
    const other = starts.get(k);
    if (other !== undefined) problems.push(`${r.id} and ${other} both start at ${at(r.cell)}.`);
    starts.set(k, r.id);
  }

  const forbidden = new Set<number>();
  for (const z of w.zones) {
    if (z.cells.length === 0) problems.push(`Zone ${z.name} has no cells.`);
    for (const c of z.cells) {
      if (!inGrid(c, width, height))
        problems.push(`Zone ${z.name} reaches outside the grid at ${at(c)}.`);
      else if (z.kind !== 'slow') forbidden.add(cellKey(c, width));
    }
  }
  for (const r of w.robots) {
    if (inGrid(r.cell, width, height) && forbidden.has(cellKey(r.cell, width))) {
      problems.push(`${r.id} starts inside a no-go or human zone at ${at(r.cell)}.`);
    }
  }

  for (const r of w.robots) {
    if (!inGrid(r.cell, width, height) || isBlocked(nav, r.cell)) continue;
    const dist = distancesFrom(nav, r.cell, forbidden);
    for (const c of w.chargers) {
      if (inGrid(c.cell, width, height) && dist[cellKey(c.cell, width)] === -1) {
        problems.push(
          `${r.id} cannot reach ${c.name} without entering a blocked cell or a no-go or human zone.`,
        );
      }
    }
  }
  return problems;
}
