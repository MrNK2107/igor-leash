/*
 * `MapSpec`: the declarative plan of one building. A map file writes down where things are; the
 * fillers in `parts/` turn that plan into elements, and `zones.ts` / `nav.ts` derive safety zones
 * and the planning grid from those elements. Nothing in a MapSpec depends on the seed.
 */

import type { Cell, Facing, Furniture, MapId, Point, Rect, Room } from './types';

export interface WallDoorSpec {
  side: Facing;
  name: string;
  along: number;
  width: number;
  height: number;
  kind: 'door' | 'fast-door';
}

export interface WindowSpec {
  side: Facing;
  along: number;
  width: number;
  sill: number;
  height: number;
}

export interface ShellSpec {
  wallThickness: number;
  wallHeight: number;
  /** Column centres in metres. */
  columns: Point[];
  columnSize: number;
  /** Trusses run east-west every `trussSpacing` metres of depth. */
  trussSpacing: number;
  trussY: number;
  /** Skylight strips between every other pair of trusses. */
  skylightInset: number;
  lightSpacing: [number, number];
  lightY: number;
  doors: WallDoorSpec[];
  windows: WindowSpec[];
}

/** A block of parallel rack aisles whose runs go north-south. */
export interface RackBlockSpec {
  name: string;
  /** West edge of the first rack run and north end of every run, in metres. */
  x0: number;
  z0: number;
  aisles: number;
  /** Index of the first aisle letter (0 = "A"). */
  firstLetter: number;
  rackDepth: number;
  aisleWidth: number;
  /** Gap between back-to-back runs. */
  flue: number;
  bays: number;
  bayWidth: number;
  levels: number[];
  /** The aisle end where robots pick pallets up. */
  pickEnd: 'N' | 'S';
  /** Default pallets per aisle (scenarios override). */
  pallets: number[];
}

export interface BulkStoreSpec {
  name: string;
  rect: Rect;
  stacks: Rect[];
}

export interface DockBankSpec {
  side: Facing;
  firstNumber: number;
  /** Door start positions along the wall, in metres. */
  starts: number[];
  doorWidth: number;
  doorHeight: number;
  /** Depth of the no-go strip inside each door, measured from the wall's outer face. */
  apronDepth: number;
  /** Staging lane in front of each door: inward start, length and width. */
  staging: { inward: number; length: number; width: number; pallets: number[] };
  /** How many doors have a trailer backed in, at least. */
  minTrailers: number;
  trailerLength: number;
}

export interface ConveyorSpec {
  name: string;
  rect: Rect;
  height: number;
  dir: Facing;
  /** Workstations along the conveyor's `stationSide`: start x and width in metres. */
  stations: { x0: number; width: number }[];
  stationSide: 'N' | 'S';
}

export interface PackingSpec {
  name: string;
  area: Rect;
  conveyors: ConveyorSpec[];
  /** Where robots drop pallets for packing. */
  dropCell: Cell;
}

export interface RoomSpec {
  kind: Room['kind'];
  name: string;
  rect: Rect;
  height: number;
  doors: { side: Facing; along: number; width: number }[];
  /** Human zone in front of the room's door. */
  entrance: { name: string; rect: Rect } | null;
  furniture: Omit<Furniture, 'id'>[];
}

export interface WalkwaySpec {
  name: string;
  rect: Rect;
}

export interface CrossingSpec {
  name: string;
  rect: Rect;
  /** Direction pedestrians walk. */
  facing: Facing;
}

export interface SlowSpec {
  name: string;
  label: string;
  rect: Rect;
  /** Name of the element this slow zone belongs to ("Conveyor line 1"). */
  from: string;
  reason: string;
}

/** A robot traffic lane: edge lines plus direction arrows. */
export interface LaneSpec {
  name: string;
  rect: Rect;
  centreLine: boolean;
  /** Arrow rows: facing and the z (or x) offset of the row inside the lane. */
  arrows: { facing: Facing; offset: number; spacing: number }[];
}

export interface LandmarkSpec {
  name: string;
  rect: Rect;
  summary: string;
}

export interface PeopleSpec {
  people: { name: string; role: 'picker' | 'packer' | 'supervisor' | 'driver'; zone: string }[];
  /** Name of the human-zone source element each forklift works in. */
  forklifts: { name: string; zone: string }[];
}

export interface MapSpec {
  id: MapId;
  name: string;
  width: number;
  depth: number;
  yard: Rect;
  shell: ShellSpec;
  racking: RackBlockSpec[];
  bulk: BulkStoreSpec[];
  docks: DockBankSpec[];
  packing: PackingSpec;
  chargers: { cells: Cell[]; facing: Facing };
  rooms: RoomSpec[];
  walkways: WalkwaySpec[];
  crossings: CrossingSpec[];
  slow: SlowSpec[];
  lanes: LaneSpec[];
  landmarks: LandmarkSpec[];
  people: PeopleSpec;
}
