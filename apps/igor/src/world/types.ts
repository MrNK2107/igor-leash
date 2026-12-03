/*
 * The IGOR world model: plain, JSON-serialisable data in metres.
 *
 * Coordinates: right-handed, +X east, +Z south, +Y up. The planning grid starts at metric (0, 0);
 * planning cell (x, y) covers metric x..x+1 by z = y..y+1 and its centre is (x + 0.5, y + 0.5).
 *
 * Every element has a stable id (lowercase ASCII, digits and `-`) and a human name. Ids are unique
 * across all element collections of one World. A `Place` is a navigable view onto an element and
 * reuses that element's id (or an id of its own when it describes no element, such as
 * `packing-station`), so place ids are unique among places, not across the World.
 */

export const MAP_IDS = ['fulfilment'] as const;
export type MapId = (typeof MAP_IDS)[number];

export type Id = string;
export type Facing = 'N' | 'E' | 'S' | 'W';

/** A planning cell (integers). */
export interface Cell {
  x: number;
  y: number;
}

/** An axis-aligned rectangle on the floor in metres, x0 < x1 and z0 < z1. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Named {
  id: Id;
  name: string;
}

// ---------------------------------------------------------------------------------------------
// Building shell

export type OpeningKind = 'dock' | 'door' | 'fast-door' | 'window';

export interface WallOpening {
  id: Id;
  kind: OpeningKind;
  /** Distance in metres from the wall's start (its west end, or its north end) to the opening. */
  along: number;
  width: number;
  height: number;
  /** Height of the bottom edge above the floor; only openings with sill 0 let anything through. */
  sill: number;
}

export interface Wall extends Named {
  kind: 'wall';
  side: Facing;
  rect: Rect;
  height: number;
  openings: WallOpening[];
}

export interface Column extends Named {
  kind: 'column';
  x: number;
  z: number;
  size: number;
  height: number;
}

export interface Truss {
  id: Id;
  z: number;
  x0: number;
  x1: number;
  y: number;
}

export interface Skylight {
  id: Id;
  rect: Rect;
  y: number;
}

export interface Light {
  id: Id;
  x: number;
  z: number;
  y: number;
}

/** A named floor area (racking block, packing area, dock area, bulk store), for labels and layers. */
export interface Area extends Named {
  kind: 'racking' | 'packing' | 'docks' | 'bulk-store';
  rect: Rect;
}

// ---------------------------------------------------------------------------------------------
// Storage

export type SlotLoad = 'empty' | 'pallet' | 'boxes';

export interface RackSlot {
  bay: number;
  level: number;
  load: SlotLoad;
  /** 0..1, how full the pallet or box stack is (decorative). */
  fill: number;
  /** Palette index for the load colour (decorative). */
  tint: number;
}

/** One run of pallet racking along one side of an aisle ("Rack C-east"). */
export interface RackRun extends Named {
  kind: 'rack';
  aisleId: Id;
  rect: Rect;
  /** The side the pallets are picked from (towards the aisle). */
  facing: Facing;
  bays: number;
  bayWidth: number;
  /** Beam heights in metres, lowest first; level 0 is the floor position. */
  levels: number[];
  slots: RackSlot[];
}

export interface Aisle extends Named {
  kind: 'aisle';
  rect: Rect;
  /** Open cell at the aisle mouth where robots pick pallets up. */
  pickCell: Cell;
  pallets: number;
  rackIds: Id[];
}

/** A block stack of pallets on the floor of the bulk store. */
export interface PalletStack extends Named {
  kind: 'stack';
  rect: Rect;
  /** Pallets stacked on top of each other (decorative). */
  tiers: number;
  tint: number;
}

// ---------------------------------------------------------------------------------------------
// Docks and packing

export interface Trailer {
  id: Id;
  length: number;
  /** Palette index for the trailer livery (decorative). */
  livery: number;
  open: boolean;
  /** Whether the tractor unit is still coupled. */
  tractor: boolean;
}

export interface DockDoor extends Named {
  kind: 'dock';
  number: number;
  wallId: Id;
  /** Direction from the building towards the yard. */
  facing: Facing;
  doorRect: Rect;
  /** Strip inside the door, over the dock leveller: always a no-go zone. */
  apron: Rect;
  trailer: Trailer | null;
}

export interface StagingLane extends Named {
  kind: 'staging';
  dockId: Id;
  rect: Rect;
  pallets: number;
}

export interface Conveyor extends Named {
  kind: 'conveyor';
  rect: Rect;
  height: number;
  dir: Facing;
}

export interface Workstation extends Named {
  kind: 'workstation';
  conveyorId: Id;
  rect: Rect;
  /** Where the packer stands (a human zone). */
  stand: Rect;
}

export interface Charger extends Named {
  kind: 'charger';
  cell: Cell;
  facing: Facing;
}

// ---------------------------------------------------------------------------------------------
// Rooms

export interface RoomDoor {
  id: Id;
  side: Facing;
  along: number;
  width: number;
}

export interface Furniture {
  id: Id;
  kind: 'desk' | 'chair' | 'table' | 'locker' | 'sofa' | 'fridge' | 'cabinet';
  rect: Rect;
  height: number;
}

export interface Room extends Named {
  kind: 'office' | 'break' | 'cold-room';
  rect: Rect;
  height: number;
  doors: RoomDoor[];
  furniture: Furniture[];
}

// ---------------------------------------------------------------------------------------------
// Floor markings and signs

export type Point = [number, number];

export type Marking =
  | {
      id: Id;
      kind: 'line';
      from: Point;
      to: Point;
      width: number;
      color: 'yellow' | 'white';
      dashed: boolean;
    }
  | { id: Id; kind: 'hatch'; rect: Rect; color: 'red' | 'yellow' }
  | { id: Id; kind: 'walkway'; name: string; rect: Rect }
  | { id: Id; kind: 'crossing'; name: string; rect: Rect; facing: Facing }
  | { id: Id; kind: 'stop'; from: Point; to: Point }
  | { id: Id; kind: 'arrow'; x: number; z: number; facing: Facing };

export interface Sign extends Named {
  kind: 'sign';
  x: number;
  z: number;
  y: number;
  facing: Facing;
  text: string;
  style: 'aisle' | 'dock' | 'warning' | 'info';
}

// ---------------------------------------------------------------------------------------------
// People and vehicles (decorative poses, always inside a human zone)

export interface Person extends Named {
  kind: 'person';
  x: number;
  z: number;
  /** Radians, 0 = facing north (-Z), clockwise seen from above. */
  heading: number;
  zoneId: Id;
  role: 'picker' | 'packer' | 'supervisor' | 'driver';
}

export interface Forklift extends Named {
  kind: 'forklift';
  x: number;
  z: number;
  heading: number;
  zoneId: Id;
}

// ---------------------------------------------------------------------------------------------
// Safety, navigation and places

export type ZoneKind = 'no-go' | 'human' | 'slow';

export interface SafetyZone extends Named {
  kind: ZoneKind;
  /** Words used in messages: "dock edge at dock door 3". */
  label: string;
  cells: Cell[];
  rects: Rect[];
  /** Id of the element this zone was derived from. */
  derivedFrom: Id;
  reason: string;
}

export interface Place extends Named {
  summary: string;
  cells: Cell[];
}

export interface NavGrid {
  width: number;
  height: number;
  /** Sorted cell keys `y * width + x` of every blocked cell. */
  blocked: number[];
  /** Cell key -> obstacle name ("Rack C-east"). */
  labels: Record<string, string>;
}

/** A scenario incident drawn in the scene (a dropped pallet). */
export interface Incident extends Named {
  kind: 'dropped-pallet';
  cells: Cell[];
}

export interface World {
  version: 1;
  mapId: MapId;
  seed: number;
  name: string;
  /** Metres, equal to the planning grid width and height. */
  size: { width: number; depth: number };
  /** Outside area for trucks (outside the planning grid). */
  yard: Rect;
  walls: Wall[];
  columns: Column[];
  trusses: Truss[];
  skylights: Skylight[];
  lights: Light[];
  areas: Area[];
  racks: RackRun[];
  aisles: Aisle[];
  stacks: PalletStack[];
  docks: DockDoor[];
  staging: StagingLane[];
  conveyors: Conveyor[];
  workstations: Workstation[];
  packingCell: Cell;
  chargers: Charger[];
  rooms: Room[];
  markings: Marking[];
  signs: Sign[];
  people: Person[];
  forklifts: Forklift[];
  zones: SafetyZone[];
  places: Place[];
  incidents: Incident[];
  nav: NavGrid;
}

// ---------------------------------------------------------------------------------------------
// Scenarios

export type RobotId = `robot-${number}`;

export interface RobotStart {
  id: RobotId;
  cell: Cell;
  heading: Facing;
  /** Percent, integer 0..100. */
  battery: number;
  carrying: boolean;
}

export type ScenarioEvent =
  | { kind: 'blocked-aisle'; aisleId: Id; cells: Cell[]; label: string }
  | { kind: 'low-battery'; robot: RobotId; battery: number }
  | { kind: 'person-in-aisle'; aisleId: Id; cells: Cell[]; personName: string }
  | { kind: 'dock-loading'; dockId: Id };

export interface Scenario {
  id: Id;
  mapId: MapId;
  name: string;
  summary: string;
  robots: RobotStart[];
  /** Pallets waiting per aisle id. */
  pallets: Record<Id, number>;
  events: ScenarioEvent[];
  /** Example phrases for the scripted mode. */
  phrases: string[];
}

/** A World with a scenario's events applied: what the verifier sees and what is drawn. */
export interface ScenarioWorld extends World {
  scenarioId: Id;
  robots: RobotStart[];
}
