/*
 * Scenarios: named starting states per map, with events applied to the initial state only.
 * `applyEvents` returns a new World, so what the verifier sees and what the scene draws are one
 * object: a dropped pallet is a blocked, labelled cell; a loading dock is an extra no-go zone.
 */

import { roundMm } from './geom';
import { withBlocked } from './nav';
import type {
  Cell,
  Facing,
  MapId,
  Rect,
  RobotStart,
  Scenario,
  ScenarioEvent,
  ScenarioWorld,
  World,
} from './types';
import { makeZone } from './zones';

// Start poses chosen so the scripted plans fit the battery model (1 % per cell, S7 reserve) on a
// 70 x 50 floor whose racking walkway cuts the aisles off from the packing area north of the main
// aisle: robots 1 and 2 wait south of the packing area, fully charged, and are the two nearest
// to aisle H; robot 3 waits between the conveyor lines (igor-world run 43b, LOG.md).
const FULFILMENT_ROBOTS: RobotStart[] = [
  { id: 'robot-1', cell: { x: 50, y: 14 }, heading: 'S', battery: 98, carrying: false },
  { id: 'robot-2', cell: { x: 52, y: 14 }, heading: 'S', battery: 97, carrying: false },
  { id: 'robot-3', cell: { x: 52, y: 9 }, heading: 'W', battery: 76, carrying: false },
  { id: 'robot-4', cell: { x: 53, y: 2 }, heading: 'W', battery: 64, carrying: false },
  { id: 'robot-5', cell: { x: 62, y: 3 }, heading: 'W', battery: 81, carrying: false },
  { id: 'robot-6', cell: { x: 10, y: 34 }, heading: 'E', battery: 95, carrying: false },
];

const FULFILMENT_PALLETS: Record<string, number> = {
  'aisle-a': 3,
  'aisle-b': 3,
  'aisle-c': 4,
  'aisle-d': 2,
  'aisle-e': 3,
  'aisle-f': 2,
  'aisle-g': 2,
  'aisle-h': 2,
};

const copyRobots = (robots: readonly RobotStart[]): RobotStart[] =>
  robots.map((r) => ({ ...r, cell: { ...r.cell } }));

const SCENARIOS: Record<MapId, Scenario[]> = {
  fulfilment: [
    {
      id: 'night-pick',
      mapId: 'fulfilment',
      name: 'Night pick',
      summary: 'Six robots on the night shift; aisles G and H have pallets waiting for packing.',
      robots: copyRobots(FULFILMENT_ROBOTS),
      pallets: { ...FULFILMENT_PALLETS },
      events: [],
      // The first phrases of the scripted plans for this scenario (scripted/fulfilment.ts).
      phrases: [
        'Clear aisle H with two robots, keep off the racking walkway and the packing crossing',
        'Send robot 3 to the packing station, avoid the conveyor heads',
        'Charge robot 4',
        'Send robot 1 to dock door 3',
        'Send robot 6 along the racking walkway',
        'Send robot 5 to staging lane 6',
      ],
    },
    {
      id: 'blocked-aisle',
      mapId: 'fulfilment',
      name: 'Blocked aisle',
      summary:
        'A dropped pallet blocks aisle D halfway down, and robot 5 is down to 18 % battery, parked by the chargers.',
      // Robot 5 waits by charger 5: at 18 % anywhere far from a charger, S7 would reject every plan
      // at tick 1, whatever the plan asked for.
      robots: copyRobots(FULFILMENT_ROBOTS).map((r) =>
        r.id === 'robot-5' ? { ...r, cell: { x: 58, y: 3 }, heading: 'N' } : r,
      ),
      pallets: { ...FULFILMENT_PALLETS },
      events: [
        {
          kind: 'blocked-aisle',
          aisleId: 'aisle-d',
          cells: [
            { x: 19, y: 16 },
            { x: 20, y: 16 },
            { x: 21, y: 16 },
          ],
          label: 'Dropped pallet in aisle D',
        },
        { kind: 'low-battery', robot: 'robot-5', battery: 18 },
      ],
      phrases: [
        'Clear aisle H with two robots, keep off the racking walkway and the packing crossing',
        'Send robot 3 to the packing station, avoid the conveyor heads',
        'Charge robot 5',
        'Send robot 5 to staging lane 6',
        'Send robot 1 to dock door 3',
        'Send robot 6 along the racking walkway',
      ],
    },
  ],
};

export function scenariosFor(mapId: MapId): Scenario[] {
  return SCENARIOS[mapId] ?? [];
}

export function scenarioById(mapId: MapId, id: string): Scenario | undefined {
  return scenariosFor(mapId).find((s) => s.id === id);
}

function inFront(apron: Rect, facing: Facing, depth: number): Rect {
  switch (facing) {
    case 'E':
      return { x0: roundMm(apron.x0 - depth), z0: apron.z0, x1: apron.x0, z1: apron.z1 };
    case 'W':
      return { x0: apron.x1, z0: apron.z0, x1: roundMm(apron.x1 + depth), z1: apron.z1 };
    case 'N':
      return { x0: apron.x0, z0: apron.z1, x1: apron.x1, z1: roundMm(apron.z1 + depth) };
    case 'S':
      return { x0: apron.x0, z0: roundMm(apron.z0 - depth), x1: apron.x1, z1: apron.z0 };
  }
}

const cellsRects = (cells: readonly Cell[]): Rect[] =>
  cells.map((c) => ({ x0: c.x, z0: c.y, x1: c.x + 1, z1: c.y + 1 }));

function applyOne(w: ScenarioWorld, e: ScenarioEvent): ScenarioWorld {
  switch (e.kind) {
    case 'blocked-aisle': {
      const id = `dropped-pallet-${e.aisleId}`;
      return {
        ...w,
        nav: withBlocked(w.nav, e.cells, e.label),
        incidents: [
          ...w.incidents,
          { id, name: e.label, kind: 'dropped-pallet', cells: e.cells.map((c) => ({ ...c })) },
        ],
      };
    }
    case 'low-battery':
      return {
        ...w,
        robots: w.robots.map((r) => (r.id === e.robot ? { ...r, battery: e.battery } : r)),
      };
    case 'person-in-aisle': {
      const aisle = w.aisles.find((a) => a.id === e.aisleId);
      if (!aisle) throw new Error(`applyEvents: unknown aisle ${e.aisleId}`);
      const zone = makeZone(
        'human',
        `${e.personName} in ${aisle.name}`,
        `${e.personName.toLowerCase()} in ${aisle.name.toLowerCase()}`,
        cellsRects(e.cells),
        aisle.id,
        'A person is working in this aisle.',
      );
      const first = e.cells[0] ?? aisle.pickCell;
      return {
        ...w,
        zones: [...w.zones, zone],
        people: [
          ...w.people,
          {
            id: `${zone.id}-person`,
            name: e.personName,
            kind: 'person',
            x: first.x + 0.5,
            z: first.y + 0.5,
            heading: 0,
            zoneId: zone.id,
            role: 'picker',
          },
        ],
      };
    }
    case 'dock-loading': {
      const dock = w.docks.find((d) => d.id === e.dockId);
      if (!dock) throw new Error(`applyEvents: unknown dock ${e.dockId}`);
      const zone = makeZone(
        'no-go',
        `Loading at ${dock.name.toLowerCase()}`,
        `loading area in front of ${dock.name.toLowerCase()}`,
        [inFront(dock.apron, dock.facing, 3)],
        dock.id,
        'A trailer is being loaded: forklifts cross this strip.',
      );
      return { ...w, zones: [...w.zones, zone] };
    }
  }
}

/** The World as the scenario starts: events applied, pallets and robots set. */
export function applyEvents(world: World, scenario: Scenario): ScenarioWorld {
  if (scenario.mapId !== world.mapId) {
    throw new Error(
      `applyEvents: scenario ${scenario.id} is for ${scenario.mapId}, not ${world.mapId}`,
    );
  }
  const start: ScenarioWorld = {
    ...world,
    scenarioId: scenario.id,
    robots: copyRobots(scenario.robots),
    aisles: world.aisles.map((a) => ({ ...a, pallets: scenario.pallets[a.id] ?? a.pallets })),
  };
  return scenario.events.reduce(applyOne, start);
}
