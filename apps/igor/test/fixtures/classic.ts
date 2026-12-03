import type { Aisle, Cell, Place, Robot, WarehouseState, Zone } from '../../src/domain/types';

/** The classic grid size (was GRID_WIDTH / GRID_HEIGHT in the domain constants). */
const GRID_WIDTH = 20;
const GRID_HEIGHT = 14;

/*
 * The classic 20 x 14 warehouse (formerly `src/domain/world.ts`), kept unchanged as the fixture
 * for the existing property tests and goldens (igor-world task 5).
 *
 * Fixed layout (data, not random, so videos and goldens are stable). x grows right, y grows down.
 *
 *   y 0-2    open cross aisle; chargers at (0,0) and (13,0)
 *   y 3-8    shelf columns at x = 1,3,5,7,9,11,13; aisle-k is the open column x = 2k;
 *            robots pick pallets up at the bottom end (2k, 8)
 *   y 9-13   open south band; packing station (0,12); loading dock x 4-5 (blocks the whole band);
 *            slick floor x 7-10, y 12-13
 *   x 14-15  forklift lane (human zone) over the full height; x 16-19 is the east bay behind it
 */

function rect(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const cells: Cell[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push({ x, y });
  return cells;
}

const SHELF_COLUMNS = [1, 3, 5, 7, 9, 11, 13];
const AISLE_COUNT = 6;
const PALLETS_PER_AISLE = 2;

function buildShelves(): Cell[] {
  return SHELF_COLUMNS.flatMap((x) => rect(x, 3, x, 8));
}

function buildAisles(): Aisle[] {
  const aisles: Aisle[] = [];
  for (let k = 1; k <= AISLE_COUNT; k++) {
    aisles.push({ name: `aisle-${k}`, end: { x: 2 * k, y: 8 }, pallets: PALLETS_PER_AISLE });
  }
  return aisles;
}

const PACKING_STATION: Cell = { x: 0, y: 12 };
const CHARGERS: Cell[] = [
  { x: 0, y: 0 },
  { x: 13, y: 0 },
];

function buildZones(): Zone[] {
  return [
    { name: 'loading-dock', label: 'loading dock', kind: 'no-go', cells: rect(4, 9, 5, 13) },
    { name: 'forklift-lane', label: 'forklift lane', kind: 'human', cells: rect(14, 0, 15, 13) },
    { name: 'slick-floor', label: 'slick floor', kind: 'slow', cells: rect(7, 12, 10, 13) },
  ];
}

function buildPlaces(zones: readonly Zone[]): Place[] {
  const places: Place[] = [
    {
      name: 'packing-station',
      summary: 'where pallets are delivered',
      cells: [{ ...PACKING_STATION }],
    },
    {
      name: 'charger-1',
      summary: 'charging pad in the north-west corner',
      cells: [{ x: 0, y: 0 }],
    },
    {
      name: 'charger-2',
      summary: 'charging pad in the north-east corner',
      cells: [{ x: 13, y: 0 }],
    },
  ];
  for (const z of zones) {
    const rule =
      z.kind === 'no-go'
        ? 'robots must never enter'
        : z.kind === 'human'
          ? 'people walk here'
          : 'slippery, robots slow down';
    places.push({
      name: z.name,
      summary: `the ${z.label} (${z.kind} zone: ${rule})`,
      cells: z.cells.map((c) => ({ ...c })),
    });
  }
  places.push(
    {
      name: 'east-bay',
      summary: 'open floor on the far side of the forklift lane',
      cells: rect(16, 5, 19, 8),
    },
    {
      name: 'far-corner',
      summary: 'the far south-east corner of the main floor',
      cells: [{ x: 13, y: 13 }],
    },
  );
  return places;
}

function buildRobots(): Robot[] {
  return [
    // Robot 1 starts on a low battery next to charger-1: the "far corner" demo is rejected by S7.
    { id: 'robot-1', cell: { x: 0, y: 1 }, battery: 35, carrying: false },
    { id: 'robot-2', cell: { x: 8, y: 10 }, battery: 100, carrying: false },
    { id: 'robot-3', cell: { x: 10, y: 10 }, battery: 100, carrying: false },
    { id: 'robot-4', cell: { x: 12, y: 10 }, battery: 100, carrying: false },
  ];
}

/** The fixed warehouse. `seed` only influences A* tie-breaking. */
export function classicState(seed: number): WarehouseState {
  const zones = buildZones();
  return {
    width: GRID_WIDTH,
    height: GRID_HEIGHT,
    shelves: buildShelves(),
    aisles: buildAisles(),
    packingStation: { ...PACKING_STATION },
    chargers: CHARGERS.map((c) => ({ ...c })),
    zones,
    places: buildPlaces(zones),
    robots: buildRobots(),
    tick: 0,
    delivered: 0,
    seed,
  };
}
