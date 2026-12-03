/*
 * `fulfilment` (default map), 70 x 50 m. Plan view, north at the top, docks on the east wall:
 *
 *   z  0-4   north cross aisle; fire exit + north crossing at x 44-46; chargers 1-6 at x 50-60
 *   z  4-30  racking block: aisles A-H (3 m wide, 22 bays of 1.2 m, 5 beam levels) at x 3-43,
 *            picked from the south end; racking walkway (x 44-46) and west walkway (x 1-3)
 *            packing area x 46-70, z 4-15: conveyor lines 1 and 2 with three workstations each,
 *            packing station at the conveyor heads (slow zones)
 *   z 15-38  dock area: dock doors 1-6 on the east wall with no-go dock edges, staging lanes 1-6
 *   z 31-40  main aisle across the racking front; west crossing at x 1-3
 *   z 40-42  south walkway, office and break-room entrances
 *   z 42-50  bulk store (forklift area) x 1-46, office x 46-56, break room x 56-70
 */

import { rect } from '../geom';
import type { MapSpec } from '../layout';
import type { Point, Rect } from '../types';

const WIDTH = 70;
const DEPTH = 50;

const columns: Point[] = [
  // In the racking, inside the flue of every other back-to-back pair.
  ...[10, 20, 30].flatMap((z) => [8, 18, 28, 38].map((x): Point => [x, z])),
  // On the open floor east of the walkway, centred on a cell.
  ...[13.5, 25.5, 37.5].flatMap((z) => [50.5, 60.5].map((x): Point => [x, z])),
];

const bulkStacks: Rect[] = [];
for (let x = 4; x + 2.4 <= 44; x += 3) {
  bulkStacks.push(rect(x, 42.6, x + 2.4, 43.8), rect(x, 48, x + 2.4, 49.2));
}

const windows = (['N', 'S', 'W'] as const).flatMap((side) => {
  const length = side === 'W' ? DEPTH : WIDTH;
  const out = [];
  for (let along = 4; along + 4 <= length - 2; along += 8) {
    out.push({ side, along, width: 4, sill: 7.5, height: 1.5 });
  }
  return out;
});

export const FULFILMENT: MapSpec = {
  id: 'fulfilment',
  name: 'Fulfilment centre',
  width: WIDTH,
  depth: DEPTH,
  yard: rect(70, 0, 96, 50),
  shell: {
    wallThickness: 0.3,
    wallHeight: 12,
    columns,
    columnSize: 0.4,
    trussSpacing: 6,
    trussY: 10.8,
    skylightInset: 4,
    lightSpacing: [6, 6],
    lightY: 9.8,
    doors: [
      { side: 'N', name: 'Fire exit north', along: 44, width: 2, height: 2.2, kind: 'door' },
      { side: 'W', name: 'Fire exit west', along: 35, width: 1.2, height: 2.2, kind: 'door' },
      { side: 'S', name: 'Staff entrance', along: 50, width: 1.5, height: 2.4, kind: 'door' },
    ],
    windows,
  },
  racking: [
    {
      name: 'Racking block',
      x0: 3,
      z0: 4,
      aisles: 8,
      firstLetter: 0,
      rackDepth: 0.95,
      aisleWidth: 3,
      flue: 0.1,
      bays: 22,
      bayWidth: 1.2,
      levels: [0.15, 1.75, 3.35, 4.95, 6.55],
      pickEnd: 'S',
      pallets: [3, 3, 4, 2, 3, 2, 2, 2],
    },
  ],
  bulk: [{ name: 'Bulk store', rect: rect(1, 42, 46, 49.7), stacks: bulkStacks }],
  docks: [
    {
      side: 'E',
      firstNumber: 1,
      starts: [15, 19, 23, 27, 31, 35],
      doorWidth: 3,
      doorHeight: 3.5,
      apronDepth: 3,
      staging: { inward: 5, length: 10, width: 2, pallets: [4, 2, 6, 0, 3, 5] },
      minTrailers: 3,
      trailerLength: 13.6,
    },
  ],
  packing: {
    name: 'Packing area',
    area: rect(46, 4, 69.7, 15),
    conveyors: [
      {
        name: 'Conveyor line 1',
        rect: rect(50, 5.1, 66, 5.9),
        height: 0.9,
        dir: 'E',
        stations: [52, 57, 62].map((x0) => ({ x0, width: 2 })),
        stationSide: 'S',
      },
      {
        name: 'Conveyor line 2',
        rect: rect(50, 10.1, 66, 10.9),
        height: 0.9,
        dir: 'E',
        stations: [52, 57, 62].map((x0) => ({ x0, width: 2 })),
        stationSide: 'S',
      },
    ],
    dropCell: { x: 48, y: 7 },
  },
  chargers: { cells: [50, 52, 54, 56, 58, 60].map((x) => ({ x, y: 1 })), facing: 'N' },
  rooms: [
    {
      kind: 'office',
      name: 'Office',
      rect: rect(46, 42, 56, 49.7),
      height: 3,
      doors: [{ side: 'N', along: 1, width: 1.5 }],
      entrance: { name: 'Office entrance', rect: rect(46, 40, 49, 42) },
      furniture: [
        { kind: 'desk', rect: rect(47.5, 44, 49.1, 44.8), height: 0.75 },
        { kind: 'desk', rect: rect(50.5, 44, 52.1, 44.8), height: 0.75 },
        { kind: 'desk', rect: rect(53.5, 44, 55.1, 44.8), height: 0.75 },
        { kind: 'chair', rect: rect(48, 45, 48.6, 45.6), height: 0.9 },
        { kind: 'chair', rect: rect(51, 45, 51.6, 45.6), height: 0.9 },
        { kind: 'chair', rect: rect(54, 45, 54.6, 45.6), height: 0.9 },
        { kind: 'cabinet', rect: rect(46.4, 47.5, 47.2, 49.3), height: 1.8 },
        { kind: 'table', rect: rect(50, 47, 53, 48.4), height: 0.75 },
      ],
    },
    {
      kind: 'break',
      name: 'Break room',
      rect: rect(56, 42, 69.7, 49.7),
      height: 3,
      doors: [{ side: 'N', along: 6, width: 1.5 }],
      entrance: { name: 'Break room entrance', rect: rect(61, 40, 64, 42) },
      furniture: [
        { kind: 'table', rect: rect(58, 44.5, 60.4, 45.7), height: 0.75 },
        { kind: 'table', rect: rect(58, 47, 60.4, 48.2), height: 0.75 },
        { kind: 'sofa', rect: rect(63, 47.6, 66, 48.6), height: 0.8 },
        { kind: 'fridge', rect: rect(68.6, 42.6, 69.4, 43.4), height: 1.9 },
        { kind: 'locker', rect: rect(66, 42.4, 68.4, 42.9), height: 1.9 },
      ],
    },
  ],
  walkways: [
    { name: 'Racking walkway', rect: rect(44, 4, 46, 31) },
    { name: 'West walkway', rect: rect(1, 4, 3, 31) },
    { name: 'South walkway', rect: rect(1, 40, 46, 42) },
  ],
  crossings: [
    { name: 'North crossing', rect: rect(44, 0.3, 46, 4), facing: 'N' },
    { name: 'West crossing', rect: rect(1, 31, 3, 40), facing: 'S' },
    { name: 'Packing crossing', rect: rect(46, 16, 50, 18), facing: 'E' },
  ],
  slow: [
    {
      name: 'Conveyor 1 head',
      label: 'conveyor head at conveyor line 1',
      rect: rect(47, 4, 50, 7),
      from: 'Conveyor line 1',
      reason: 'Conveyor transfer: people load cartons here.',
    },
    {
      name: 'Conveyor 2 head',
      label: 'conveyor head at conveyor line 2',
      rect: rect(47, 9, 50, 12),
      from: 'Conveyor line 2',
      reason: 'Conveyor transfer: people load cartons here.',
    },
  ],
  lanes: [
    {
      name: 'Main aisle',
      rect: rect(3, 31, 44, 40),
      centreLine: true,
      arrows: [
        { facing: 'E', offset: 2.5, spacing: 8 },
        { facing: 'W', offset: 6.5, spacing: 8 },
      ],
    },
    {
      name: 'North aisle',
      rect: rect(3, 0.3, 44, 4),
      centreLine: false,
      arrows: [{ facing: 'E', offset: 1.9, spacing: 10 }],
    },
  ],
  landmarks: [
    {
      name: 'Main aisle west',
      rect: rect(3, 33, 7, 38),
      summary: 'west end of the main aisle, in front of aisle A',
    },
    {
      name: 'Marshalling area',
      rect: rect(48, 30, 54, 35),
      summary: 'open floor between the main aisle and the staging lanes',
    },
    {
      name: 'North aisle',
      rect: rect(20, 1, 26, 4),
      summary: 'cross aisle along the north wall, behind the racking',
    },
  ],
  people: {
    people: [
      { name: 'Picker 1', role: 'picker', zone: 'Racking walkway' },
      { name: 'Picker 2', role: 'picker', zone: 'West walkway' },
      { name: 'Packer 1', role: 'packer', zone: 'Packer stand 1' },
      { name: 'Packer 2', role: 'packer', zone: 'Packer stand 3' },
      { name: 'Packer 3', role: 'packer', zone: 'Packer stand 5' },
      { name: 'Shift supervisor', role: 'supervisor', zone: 'Break room entrance' },
    ],
    forklifts: [{ name: 'Forklift 1', zone: 'Bulk store' }],
  },
};
