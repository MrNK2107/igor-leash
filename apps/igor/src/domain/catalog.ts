import type { Catalog } from 'leash';
import { nearestLandmark } from './describe';
import { bfsDistance, gridOf } from './geometry';
import type { Cell, WarehouseState } from './types';

/** Verb names, as the LLM and the scripted plans spell them. */
export const VERBS = ['move_robots', 'clear_aisle', 'charge', 'avoid'] as const;
export type Verb = (typeof VERBS)[number];

/** The most robots a `clear_aisle` request may ask for: every robot in the state (at least 1). */
export function maxClearRobots(state: Pick<WarehouseState, 'robots'>): number {
  return Math.max(1, state.robots.length);
}

/**
 * What the LLM may name: four verbs and the robots, aisles, zones and places of this
 * warehouse. Summaries carry facts the model needs to choose well (battery, pallets, zone kind,
 * a nearby landmark), never coordinates.
 */
export function catalog(state: WarehouseState): Catalog {
  return {
    verbs: {
      move_robots: {
        description: 'Send the listed robots to a named place.',
        args: {
          robots: { kind: 'ref', entity: 'robot', many: true },
          to: { kind: 'ref', entity: 'place' },
        },
      },
      clear_aisle: {
        description:
          'Send some robots to take every pallet out of an aisle and deliver it to the packing station.',
        args: {
          aisle: { kind: 'ref', entity: 'aisle' },
          robots: { kind: 'int', min: 1, max: maxClearRobots(state) },
        },
      },
      charge: {
        description: 'Send the listed robots to a charger and let them charge.',
        args: { robots: { kind: 'ref', entity: 'robot', many: true } },
      },
      avoid: {
        description: 'Keep every robot out of the listed zones for the whole plan.',
        args: { zones: { kind: 'ref', entity: 'zone', many: true } },
      },
    },
    entities: {
      robot: state.robots.map((r) => ({
        name: r.id,
        summary: `warehouse robot, battery ${r.battery}%${r.carrying ? ', carrying a pallet' : ''}${near(state, r.cell, ROBOT_NEAR, 'near')}`,
      })),
      aisle: state.aisles.map((a) => ({
        name: a.name,
        summary: `shelf aisle holding ${a.pallets} pallet${a.pallets === 1 ? '' : 's'}, ${packingDrive(state, a.end)}${near(state, a.end, AISLE_NEAR, 'next to')}`,
      })),
      zone: state.zones.map((z) => ({
        name: z.name,
        summary: `the ${z.label}: ${kindText(z.kind)}`,
      })),
      place: state.places.map((p) => ({ name: p.name, summary: p.summary })),
    },
  };
}

/** How far (cells, Manhattan) a landmark may be to count as "near" a robot or an aisle end. */
const ROBOT_NEAR = 4;
const AISLE_NEAR = 6;

/** ", near the packing station", or "" when no landmark is close enough. Never coordinates. */
function near(state: WarehouseState, c: Cell, maxDistance: number, word: string): string {
  const l = nearestLandmark(state, c, maxDistance);
  return l === undefined ? '' : `, ${word} ${l}`;
}

/** "a 23-cell drive from the packing station" (shortest shelf-free path, zones ignored). */
function packingDrive(state: WarehouseState, c: Cell): string {
  const d = bfsDistance(gridOf(state), c, [state.packingStation]);
  return Number.isFinite(d)
    ? `a ${d}-cell drive from the packing station`
    : 'with no way through to the packing station';
}

function kindText(kind: 'no-go' | 'human' | 'slow'): string {
  switch (kind) {
    case 'no-go':
      return 'no-go zone, robots must never enter';
    case 'human':
      return 'human zone, people walk here';
    case 'slow':
      return 'slow zone, robots may move one cell per tick';
  }
}
