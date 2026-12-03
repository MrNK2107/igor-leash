/* Pallet racking (runs, bays, beam levels, seeded slot fill), aisles and the bulk store. */

import { rect, roundMm } from '../geom';
import type { MapSpec, RackBlockSpec } from '../layout';
import { aisleLetter, aisleName, toId } from '../names';
import type { Rng } from '../rng';
import type { Aisle, Area, PalletStack, RackRun, RackSlot, Rect } from '../types';

export interface RackingParts {
  racks: RackRun[];
  aisles: Aisle[];
  stacks: PalletStack[];
  areas: Area[];
}

/** Number of colours the scene's load palette offers. */
export const LOAD_TINTS = 6;

function slotsFor(bays: number, levels: number, rng: Rng): RackSlot[] {
  const slots: RackSlot[] = [];
  // Some bays are emptier than others, like a real pick face mid-shift.
  for (let bay = 0; bay < bays; bay++) {
    const emptiness = rng.range(0.05, 0.4);
    for (let level = 0; level < levels; level++) {
      const roll = rng.next();
      const load = roll < emptiness ? 'empty' : roll < emptiness + 0.25 ? 'boxes' : 'pallet';
      slots.push({
        bay,
        level,
        load,
        fill: load === 'empty' ? 0 : roundMm(rng.range(0.35, 1)),
        tint: load === 'empty' ? 0 : rng.int(0, LOAD_TINTS - 1),
      });
    }
  }
  return slots;
}

function runOf(
  name: string,
  aisleId: string,
  r: Rect,
  facing: 'E' | 'W',
  block: RackBlockSpec,
  rng: Rng,
): RackRun {
  const id = toId(name);
  return {
    id,
    name,
    kind: 'rack',
    aisleId,
    rect: r,
    facing,
    bays: block.bays,
    bayWidth: block.bayWidth,
    levels: [...block.levels],
    slots: slotsFor(block.bays, block.levels.length, rng.fork(id)),
  };
}

function buildBlock(
  block: RackBlockSpec,
  rng: Rng,
): { racks: RackRun[]; aisles: Aisle[]; area: Area } {
  const racks: RackRun[] = [];
  const aisles: Aisle[] = [];
  const pitch = block.aisleWidth + 2 * block.rackDepth + block.flue;
  const z0 = block.z0;
  const z1 = roundMm(block.z0 + block.bays * block.bayWidth);
  const firstX = block.x0 + block.flue / 2 + block.rackDepth;
  for (let k = 0; k < block.aisles; k++) {
    const letter = aisleLetter(block.firstLetter + k);
    const name = aisleName(letter);
    const id = toId(name);
    const ax0 = roundMm(firstX + k * pitch);
    const ax1 = roundMm(ax0 + block.aisleWidth);
    const west = runOf(
      `Rack ${letter}-west`,
      id,
      rect(roundMm(ax0 - block.rackDepth), z0, ax0, z1),
      'E',
      block,
      rng,
    );
    const east = runOf(
      `Rack ${letter}-east`,
      id,
      rect(ax1, z0, roundMm(ax1 + block.rackDepth), z1),
      'W',
      block,
      rng,
    );
    racks.push(west, east);
    aisles.push({
      id,
      name,
      kind: 'aisle',
      rect: rect(ax0, z0, ax1, z1),
      pickCell: {
        x: Math.floor((ax0 + ax1) / 2),
        y: block.pickEnd === 'S' ? Math.ceil(z1) - 1 : Math.floor(z0),
      },
      pallets: block.pallets[k] ?? 0,
      rackIds: [west.id, east.id],
    });
  }
  const last = racks[racks.length - 1];
  const area: Area = {
    id: toId(block.name),
    name: block.name,
    kind: 'racking',
    rect: rect(block.x0, z0, last ? last.rect.x1 : block.x0 + 1, z1),
  };
  return { racks, aisles, area };
}

export function buildRacking(spec: MapSpec, rng: Rng): RackingParts {
  const parts: RackingParts = { racks: [], aisles: [], stacks: [], areas: [] };
  for (const block of spec.racking) {
    const built = buildBlock(block, rng.fork(`block:${block.name}`));
    parts.racks.push(...built.racks);
    parts.aisles.push(...built.aisles);
    parts.areas.push(built.area);
  }
  for (const bulk of spec.bulk) {
    const stackRng = rng.fork(`bulk:${bulk.name}`);
    parts.areas.push({ id: toId(bulk.name), name: bulk.name, kind: 'bulk-store', rect: bulk.rect });
    for (const r of bulk.stacks) {
      const name = `Bulk stack ${parts.stacks.length + 1}`;
      parts.stacks.push({
        id: toId(name),
        name,
        kind: 'stack',
        rect: r,
        tiers: stackRng.int(1, 3),
        tint: stackRng.int(0, LOAD_TINTS - 1),
      });
    }
  }
  return parts;
}
