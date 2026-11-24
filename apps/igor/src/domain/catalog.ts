import type { Catalog } from 'leash';
import { ROBOT_IDS } from './types';
import type { WarehouseState } from './types';

/** Verb names, as the LLM and the scripted plans spell them. */
export const VERBS = ['move_robots', 'clear_aisle', 'charge', 'avoid'] as const;
export type Verb = (typeof VERBS)[number];

/** The most robots a `clear_aisle` request may ask for. */
export const MAX_CLEAR_ROBOTS = ROBOT_IDS.length;

/**
 * What the LLM may name: four verbs and the robots, aisles, zones and places of this
 * warehouse. Summaries carry facts the model needs to choose well (battery, pallets, zone kind),
 * never coordinates.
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
          robots: { kind: 'int', min: 1, max: MAX_CLEAR_ROBOTS },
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
        summary: `warehouse robot, battery ${r.battery}%${r.carrying ? ', carrying a pallet' : ''}`,
      })),
      aisle: state.aisles.map((a) => ({
        name: a.name,
        summary: `shelf aisle holding ${a.pallets} pallet${a.pallets === 1 ? '' : 's'}`,
      })),
      zone: state.zones.map((z) => ({
        name: z.name,
        summary: `the ${z.label}: ${kindText(z.kind)}`,
      })),
      place: state.places.map((p) => ({ name: p.name, summary: p.summary })),
    },
  };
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
