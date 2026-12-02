# igor-world: design

## 1. Overview

Today IGOR's world is a hard-coded 20 × 14 grid (`apps/igor/src/domain/world.ts`, `constants.ts`) drawn as boxes and coloured rectangles. This spec adds a seeded world model in metres that three consumers read:

```
                 buildWorld(mapId, seed) ──► World (plain JSON, metres, ids + names)
                         │                    │                         │
   toWarehouseState(world, scenario, seed)   web/scene (instanced)     scripts/export-world.mjs
                         │                    + console panels          (spec igor-ros2: SDF)
                 WarehouseState (1 m grid)
                         │
      Leash verify: rules S1-S8, planner, catalog, scripted phrases (unchanged semantics)
```

The domain keeps its current shape. `WarehouseState` already carries width, height, shelves, zones, chargers, places and robots as data, and every rule reads them from `trace.initial`, so the rules do not change. What changes is where that data comes from (a projection of a generated World instead of `initialWorld`), the robot id list (up to 6), the planner's speed on bigger grids, and the per-map catalog and scripts.

Ideas taken from PACT sim3d (no code copied): a single world builder that returns plain data with stable ids; layout first, then fillers that dress each area; per-area palettes; an FNV hash over a selected payload; one thin instanced-mesh wrapper with a `setup(i, object, colour)` callback; procedural canvas textures; layer toggles, inspector and task board panels; the legend overlay.

## 2. World model (`apps/igor/src/world`, pure)

### 2.1 Files

| File | Purpose |
|---|---|
| `types.ts` | All World and Scenario types (below). |
| `rng.ts` | Seeded PRNG (sfc32 with a splitmix seed expander, written fresh), `fork(label)` for independent streams per filler so adding a filler does not shift other streams. |
| `canonical.ts` | `canonicalJson(value)`: sorted keys, no whitespace, integers only, ASCII check; throws on floats, so the caller must convert. |
| `hash.ts` | `fnv1a64(text)` (two 32-bit halves with `Math.imul`, no BigInt), `hashPayload(world)`, `worldHash(world)`. |
| `geom.ts` | `Rect` helpers in metres, `rectCells(rect)` (cells whose interior overlaps by > 1 cm), `cellKey`. |
| `names.ts` | Aisle letters, dock numbers, kebab-case ids from names. |
| `layout.ts` | `MapSpec` type: declarative plan of one building (dimensions, rack blocks, dock walls, packing area, office, walkways, chargers). |
| `maps/crossDock.ts`, `maps/coldStore.ts`, `maps/fulfilment.ts` | One `MapSpec` each plus its scenarios. |
| `parts/shell.ts` | Walls with openings, columns on the bay grid, trusses, skylights, high windows. |
| `parts/racking.ts` | Rack runs, bays, beam levels, slots with pallet / box fill (seeded). |
| `parts/docks.ts` | Dock doors, levellers, bumpers, trailers and tractor units in the yard (seeded presence and livery). |
| `parts/packing.ts` | Conveyors, workstations, the packing drop cell. |
| `parts/office.ts` | Office / break room walls, desks, lockers. |
| `parts/markings.ts` | Lane lines, hatched areas, walkways, zebra crossings, stop lines, arrows, bay numbers. |
| `parts/signage.ts` | Aisle signs, dock numbers, "Pedestrians only", "Forklift crossing". |
| `parts/people.ts` | People and forklifts placed inside human zones (seeded poses). |
| `zones.ts` | Derives safety zones from elements (dock edge, walkways, crossings, slow doors) plus scenario event zones. |
| `nav.ts` | Rasterises solid footprints into the planning grid, records a label per blocked cell. |
| `places.ts` | Named places (packing station, staging lanes, chargers, dock aprons, zones). |
| `validate.ts` | `validateWorld(world, scenario): string[]` (requirement 1.11). |
| `scenarios.ts` | `scenariosFor(mapId)`, `applyEvents(world, scenario)`. |
| `buildWorld.ts` | Orchestrates: spec → shell → racking → docks → packing → office → markings → zones → nav → places → people → signage. |
| `index.ts` | Public exports: `buildWorld`, `MAP_IDS`, `scenariosFor`, `worldHash`, `validateWorld`, types. |

Purity is enforced by the existing purity test (`apps/igor/test/purity.test.ts`), extended to `src/world` with a stricter import rule (only relative imports inside `src/world`), and by an ESLint `no-restricted-imports` block.

### 2.2 Types (sketch)

```ts
export type MapId = 'cross-dock' | 'cold-store' | 'fulfilment';
export type Id = string;                       // /^[a-z0-9]+(-[a-z0-9]+)*$/
export interface Cell { x: number; y: number }  // planning cell, integer
export interface Rect { x0: number; z0: number; x1: number; z1: number } // metres, x0<x1, z0<z1
export type Facing = 'N' | 'E' | 'S' | 'W';

export interface Named { id: Id; name: string }

export interface Wall extends Named { kind: 'wall'; rect: Rect; height: number;
  openings: { id: Id; along: number; width: number; height: number; kind: 'dock' | 'door' | 'fast-door' }[] }
export interface Column extends Named { kind: 'column'; x: number; z: number; size: number; height: number }
export interface Truss { id: Id; z: number; x0: number; x1: number; y: number }
export interface Skylight { id: Id; rect: Rect }

export interface RackRun extends Named {         // "Rack C-east"
  kind: 'rack'; aisleId: Id; rect: Rect; facing: Facing;
  bays: number; bayWidth: number; levels: number[]; // beam heights in m
  slots: { bay: number; level: number; load: 'empty' | 'pallet' | 'boxes'; fill: number; tint: number }[];
}
export interface Aisle extends Named {           // "Aisle C", id "aisle-c"
  kind: 'aisle'; rect: Rect; pickCell: Cell; pallets: number; rackIds: Id[] }
export interface DockDoor extends Named {        // "Dock door 3", id "dock-door-3"
  kind: 'dock'; wallId: Id; facing: Facing; doorRect: Rect; apron: Rect;
  trailer: null | { id: Id; length: number; livery: number; open: boolean } }
export interface StagingLane extends Named { kind: 'staging'; rect: Rect; pallets: number }
export interface Conveyor extends Named { kind: 'conveyor'; rect: Rect; height: number; dir: Facing }
export interface Workstation extends Named { kind: 'workstation'; rect: Rect }
export interface Charger extends Named { kind: 'charger'; cell: Cell; facing: Facing }
export interface Room extends Named { kind: 'office' | 'break' | 'cold-room'; rect: Rect; doorIds: Id[] }
export type Marking =
  | { id: Id; kind: 'line'; from: [number, number]; to: [number, number]; width: number; color: 'yellow' | 'white' }
  | { id: Id; kind: 'hatch'; rect: Rect; color: 'red' | 'yellow' }
  | { id: Id; kind: 'walkway'; rect: Rect }
  | { id: Id; kind: 'crossing'; rect: Rect; facing: Facing }
  | { id: Id; kind: 'stop'; from: [number, number]; to: [number, number] }
  | { id: Id; kind: 'arrow'; x: number; z: number; facing: Facing };
export interface Sign extends Named { kind: 'sign'; x: number; z: number; y: number; facing: Facing; text: string; style: 'aisle' | 'dock' | 'warning' | 'info' }
export interface Person extends Named { kind: 'person'; x: number; z: number; heading: number; zoneId: Id; role: 'picker' | 'supervisor' | 'driver' }
export interface Forklift extends Named { kind: 'forklift'; x: number; z: number; heading: number; zoneId: Id }

export type ZoneKind = 'no-go' | 'human' | 'slow';
export interface SafetyZone extends Named {
  kind: ZoneKind; label: string;               // "dock edge north", used in messages
  cells: Cell[]; rects: Rect[]; derivedFrom: Id; reason: string }
export interface Place extends Named { summary: string; cells: Cell[] }

export interface NavGrid { width: number; height: number;
  blocked: number[];                           // sorted cell keys y*width+x
  labels: Record<string, string> }             // cell key -> obstacle name ("Rack C-east")

export interface World {
  version: 1; mapId: MapId; seed: number; name: string;
  size: { width: number; depth: number };      // metres = grid width/height
  yard: Rect;                                  // outside area for trucks (outside the grid)
  walls: Wall[]; columns: Column[]; trusses: Truss[]; skylights: Skylight[];
  racks: RackRun[]; aisles: Aisle[]; docks: DockDoor[]; staging: StagingLane[];
  conveyors: Conveyor[]; workstations: Workstation[]; packingCell: Cell;
  chargers: Charger[]; rooms: Room[]; markings: Marking[]; signs: Sign[];
  people: Person[]; forklifts: Forklift[];
  zones: SafetyZone[]; places: Place[]; nav: NavGrid;
  lights: { id: Id; x: number; z: number; y: number }[];
}

export interface RobotStart { id: `robot-${number}`; cell: Cell; heading: Facing; battery: number; carrying: boolean }
export type ScenarioEvent =
  | { kind: 'blocked-aisle'; aisleId: Id; cells: Cell[]; label: string }
  | { kind: 'low-battery'; robot: string; battery: number }
  | { kind: 'person-in-aisle'; aisleId: Id; cells: Cell[]; personName: string }
  | { kind: 'dock-loading'; dockId: Id };
export interface Scenario { id: Id; mapId: MapId; name: string; summary: string;
  robots: RobotStart[]; pallets: Record<Id, number>; events: ScenarioEvent[]; phrases: string[] }
```

`applyEvents(world, scenario)` returns a new World with the event's extra blocked cells (labelled), zones and robot batteries; the projection and the scene both use its result, so what the verifier sees and what is drawn are the same data.

### 2.3 Maps

All three are built from `MapSpec` data plus fillers. Sizes keep the planner inside its budget (max 70 × 50 = 3 500 cells).

| Map | Size (m) | Layout | Zones (derived) |
|---|---|---|---|
| `cross-dock` | 60 × 40 | 8 dock doors on the north wall, 8 on the south wall, staging lanes 1-8 between them, a short rack block (aisles A-C) to the west, chargers along the west wall, office in the NE corner | no-go: dock edge strips (2 m) inside each open door; human: east-west pedestrian walkway from the office door with two crossings; slow: forklift turning area by the staging lanes |
| `cold-store` | 48 × 36 | insulated cold room (aisles A-D) in the north half behind a wall with two fast doors, ambient racking (aisles E-F) and dock doors 1-4 on the south wall, packing bench, chargers outside the cold room | no-go: dock edge; human: picker walkway along the cold-room wall; slow: 3 × 3 m in front of each fast door |
| `fulfilment` (default) | 70 × 50 | racking block of 8 aisles (A-H, 22 bays deep) in the west 60%, packing area with two conveyor lines and 6 workstations in the east, dock doors 1-6 on the east wall, break room and office in the SE, chargers in a row of 6 north of the packing area | no-go: dock edge; human: walkway between racking and packing with three crossings, break-room entrance; slow: conveyor crossing |

Robots start 1 to 4 m from their first tasks so that the demo plans fit inside S8's 120 ticks (see risk R2).

### 2.4 Scenarios (initial set)

| Map | Scenario | Robots | Events | Demo purpose |
|---|---|---|---|---|
| fulfilment | `night-pick` | 6 | none | approved clear_aisle, avoid reroute, charge |
| fulfilment | `blocked-aisle` | 6 | dropped pallet in aisle D; robot 5 at 18 % | planner reroute; S7 rejection |
| cross-dock | `inbound-wave` | 5 | dock door 3 loading (no-go apron) | S1 rejection at dock door 3 |
| cross-dock | `shift-change` | 5 | person in staging lane 4 | S6 rejection |
| cold-store | `freezer-run` | 4 | none | slow zone at fast door (S5 holds, planner already moves 1 cell per tick) |
| cold-store | `low-battery` | 4 | robot 2 at 12 % | S7 rejection |

### 2.5 Hash

```ts
const mm = (m: number) => Math.round(m * 1000);
export function hashPayload(w: World) {
  return {
    v: 1, map: w.mapId, w: w.nav.width, h: w.nav.height, blocked: w.nav.blocked,
    zones: w.zones.map((z) => [z.id, z.kind, z.cells.map((c) => [c.x, c.y])]),
    chargers: w.chargers.map((c) => [c.id, c.cell.x, c.cell.y]),
    aisles: w.aisles.map((a) => [a.id, a.pickCell.x, a.pickCell.y]),
    packing: [w.packingCell.x, w.packingCell.y],
    places: w.places.map((p) => [p.id, p.cells.map((c) => [c.x, c.y])]),
    solids: [...w.walls, ...w.racks, ...w.conveyors, ...w.workstations, ...w.rooms]
      .map((e) => [e.id, mm(e.rect.x0), mm(e.rect.z0), mm(e.rect.x1), mm(e.rect.z1)]),
    columns: w.columns.map((c) => [c.id, mm(c.x), mm(c.z), mm(c.size)]),
  };
}
export const worldHash = (w: World) => fnv1a64(canonicalJson(hashPayload(w)));
```

The scenario is not part of the world hash. The igor-ros2 spec signs `worldHash` plus the scenario id; scenario events that change cells are applied to the World before hashing (`worldHash(applyEvents(world, scenario))`), so a blocked aisle changes the hash and the Gazebo world must match it.

## 3. Domain changes (`apps/igor/src/domain`)

| File | Change |
|---|---|
| `fromWorld.ts` (new) | `toWarehouseState(world, scenario, seed)`: `shelves` = nav blocked cells, `obstacleLabels` = nav labels, zones, chargers (cells, in id order), aisles (`name` = aisle id, `end` = pick cell, pallets from scenario), `packingStation`, places, robots. |
| `types.ts` | `ROBOT_IDS` = `robot-1`..`robot-6`; `tickSchema.moves.max(6)`; optional `obstacleLabels: z.record(z.string(), z.string())` in `stateSchema`; add `mapId` and `scenarioId` strings (informational, for messages and the ROS side). |
| `world.ts` | Removed. Its content moves to `apps/igor/test/fixtures/classic.ts` (`classicState(seed)`), unchanged, for the existing property tests and goldens. |
| `constants.ts` | `GRID_WIDTH` / `GRID_HEIGHT` removed (the grid comes from the state). Rule constants unchanged. `PLANNER_HORIZON` becomes `MAX_PLAN_TICKS` (120) so long legs on big maps can be found; the search is bounded by requirement 4.5. |
| `astar.ts` | Performance work (§3.1); same inputs, outputs and tie-break order semantics. |
| `catalog.ts` | `MAX_CLEAR_ROBOTS` = `state.robots.length`; summaries name landmarks ("aisle C, 6 pallets, next to the packing area"). |
| `describe.ts` | `describeCell` also names docks, aisles and staging lanes from places. |
| `rules/s4.ts` | Message only: uses `obstacleLabels` when present. Check unchanged. Mutation tests re-run. |
| `domain.ts`, `index.ts` | Export `toWarehouseState`; `igorDomain` unchanged. |
| `../scripted/scripts.ts` | `scriptsFor(mapId)` returning that map's scripts; the classic scripts move to the test fixture. |
| `../mcp-factory.ts` | Initial state from `IGOR_MAP` / `IGOR_SCENARIO` (zod-validated), default `fulfilment` / `night-pick`. |

No change to `packages/leash`. If one becomes necessary, it gets a `Finding:` in `LOG.md` first (tag `leash-v1` rule).

### 3.1 Planner performance (≤ 200 ms for 4-6 robots on 70 × 50)

Today's `findPath` uses a Manhattan heuristic, an array of node objects, a `Set<number>` closed list keyed by `(t, cell, moved)` and a fixed 60-tick horizon. On a 3 500-cell grid with long rack aisles, Manhattan underestimates badly (aisles force long detours), so A* expands most of the space-time volume (up to 120 × 3 500 × 2 states per leg). Changes, each kept deterministic:

1. **True-distance heuristic.** For each leg, a reverse BFS distance field from the goal over unblocked cells (respecting `avoid` cells), cached per `(grid, goal, forbidden-set id)` in a `Map` that lives for one `compile` call. The heuristic is exact for a robot alone, so with few reservations A* walks nearly straight to the goal. Cost: one BFS of ≤ 3 500 cells per distinct goal (< 1 ms). An unreachable goal (`-1`) returns `undefined` immediately, without a search.
2. **Typed-array storage.** Nodes in struct-of-arrays `Int32Array`/`Float64Array` buffers that grow by doubling; closed list as a `Uint8Array` bitset of `horizon × cells × 2` bits (≤ 105 KB), reused across legs within a `compile`.
3. **Leg horizon.** `min(MAX_PLAN_TICKS - startTime, distance × 2 + 16)`: a leg that would need more than twice its free-space length plus 16 waiting ticks fails as "no route", which S8 would reject anyway.
4. **Reservation lookups.** `vertex` and `edge` maps become per-tick `Int32Array` occupancy rows built once per robot reservation, so `blockedAt` is an array read.
5. **Tie-break unchanged.** The heap order stays `(f, h, rng tie, insertion index)` and the rng is consumed once per push, so a fixed seed still gives one answer. The `astar.prop.test.ts` invariants (no vertex or swap conflict, path validity, determinism) run on every map.

Measurement: `apps/igor/test/planner.bench.ts` run by `npm run bench:planner` (not part of `npm test`) plans 20 fixed requests per map (all robots to far places, clear_aisle with 3 robots, charge all) and prints p50/p95/max. A normal Vitest test pins each request's expansion count, so a heuristic regression fails CI without depending on timing.

Rule cost on big grids: S6 and S7 each build one distance field per check (3 500 cells), S1/S4 are per swept cell; a 120-tick, 6-robot trace checks in well under 50 ms. Measured in the same bench.

## 4. Scene (`apps/igor/src/web/scene`)

| File | Content |
|---|---|
| `Instances.tsx` | Own thin wrapper over `<instancedMesh>`: count, geometry, material, `setup(i, o, colour)`, optional `onPick(i)`; fills matrices once in `useLayoutEffect`. |
| `materials.ts` | Shared materials: concrete floor (texture), rack orange/blue steel, galvanised beam, pallet wood, cardboard, corrugated wall, dock door, trailer, rubber, robot shell, emissive light. |
| `textures.ts` | Canvas textures: speckled concrete with saw-cut joints every 6 m, hatch stripes, zebra, corrugated ribs, sign plates with text. Deterministic from a seed. |
| `WorldScene.tsx` | Root: lights, fog, floor, then the parts below, each behind its layer flag. |
| `parts/Shell.tsx` | Walls (with door cut-outs as separate segments), columns with base plates and yellow guards, trusses, skylights, high windows. |
| `parts/Racking.tsx` | Uprights, beams, deck, pallets, box stacks: instanced, one mesh per part type for the whole map. |
| `parts/Docks.tsx` | Door frames, roller doors (open/closed), levellers, bumpers, trailers and tractor units in the yard, yard asphalt. |
| `parts/Packing.tsx` | Conveyor frames, rollers (instanced cylinders), workstations with monitors. |
| `parts/Rooms.tsx` | Office and break room: low walls, windows, desks, lockers. |
| `parts/Markings.tsx` | Instanced flat quads for lines, stop lines, arrows; textured quads for hatch and zebra. |
| `parts/Signage.tsx` | Sign plates with canvas text. |
| `parts/People.tsx` | Simple figures (legs, torso with hi-vis vest, head, hard hat) instanced; forklift as a grouped mesh. |
| `parts/Chargers.tsx` | Pads with contacts and a glowing status strip. |
| `Zones.tsx` | Rewritten: translucent overlays from `world.zones`, hatched edge, mono label. |
| `Robots.tsx` | Rewritten: AMR model, status light colour by status, pallet when carrying, smooth motion (§4.1). |
| `Trails.tsx`, `Rejection.tsx` | Kept; read cells through `cellToMetric`. |
| `NavGrid.tsx` | Optional layer: blocked cells and grid lines. |
| `Labels.tsx` | Small mono tags (aisles, docks, chargers, zones, robots) via drei `Html` with a cap of 60 visible labels. |
| `Legend.tsx` | Overlay bottom-left (planned route, active route, ghost trail, no-go, human, slow, robot status colours). |
| `layout.ts` | Replaced by `cellToMetric`, camera framing from `world.size`. |
| `pick.ts` | Maps instance ids back to World element ids for the inspector. |

Draw-call budget: one instanced mesh per part type (about 45), plus robots (6 groups × ~6 meshes), labels (DOM), lights (no per-fitting lights; fittings are emissive instances, with four non-shadow point lights for local warmth). Target ≤ 200 draw calls and ≤ 400 k triangles on `fulfilment`; `renderer.info` is shown in a dev overlay (`?debug=1`) and a jsdom-free test counts meshes in the built scene graph.

### 4.1 Robot motion

`motion.ts` already interpolates cells. It gains heading: the yaw at tick t is the direction of travel from cell(t) to cell(t+1) (or the previous yaw when waiting); between ticks the yaw is eased along the shortest arc over the first 30 % of the tick, then the robot translates. With `prefers-reduced-motion` robots jump per tick.

## 5. Console (`apps/igor/src/web/ui`)

New or changed panels: `TopBar.tsx` (wordmark, map and scenario selects, playback controls moved from `Playback.tsx`, speed, mode badge, ROS pill slot filled by igor-ros2), `LayersPanel.tsx`, `ScopePanel.tsx` (rewritten text: "Grid planner, 1 m cells; robots move one cell per tick; battery 1 % per metre..."), `InspectorPanel.tsx`, `FleetPanel.tsx`, `TaskBoard.tsx`, existing `VerdictPanel`, `Telemetry`, `History`, `CommandBar`, `Chips` (chips come from the scenario's phrases).

Store additions (`store.ts`, zustand):

```ts
interface WorldSlice {
  mapId: MapId; scenarioId: string; seed: number;
  world: World;                  // after applyEvents
  layers: Record<LayerId, boolean>;
  selection: { kind: ElementKind; id: string } | null;
  setMap(id: MapId): void; setScenario(id: string): void; select(sel: Selection | null): void;
}
type LayerId = 'racking' | 'markings' | 'zones' | 'routes' | 'labels' | 'people' | 'nav';
```

`tasks.ts` (web, pure): derives the task list from the compiled ticks (legs end where a move's `goal` is reached) and the playback tick. `url.ts`: zod schema for `map`, `scenario`, `seed`, `debug`. Layout CSS follows `ui-theme.md` (52 px top bar, 240 px left column, ~360 px right column, stage in between).

## 6. Retiring Cloud Crypt

Delete `apps/cloud-crypt`, `scripts/shoot-cloud-crypt.mjs`, `docs/cloud-crypt-*.png`; move `.kiro/specs/cloud-crypt-*` to `.kiro/specs/archive/`. Edit: `scripts/build-site.mjs` (one app, no cloud-crypt shot), `scripts/lib/site-parts.mjs` (landing with one card and the Frankenstein story, `_headers` without `/cloud-crypt/`), `scripts/lib/site-parts.test.ts`, `scripts/check-csp.mjs`, `scripts/smoke-deploy.mjs` (+ test), `scripts/gen-mcp-docs.mjs` and `docs/mcp-tools.md`, `scripts/mutate-rules.mjs` (IGOR mutants only; `docs/mutation-report.md` regenerated), `eslint.config.js`, `.kiro/settings/mcp.json`, `.kiro/agents/*.json`, `deploy/proxy/src/*.test.ts` and `deploy/proxy/test/contract.test.ts` (IGOR cases only), `package-lock.json` (`npm install` once), README/ABOUT/DESIGN (one app + ROS 2, counts updated so `docs:numbers:check` passes). `docs/rule-audit.md` and `docs/kiro-mcp-session.md` keep their history with a one-line note at the top that the C rules were retired on 2026-12-02.

## 7. Test strategy

| Area | Tests |
|---|---|
| World | `world.test.ts`: determinism (same args deep-equal), JSON round-trip, id uniqueness and format, sizes in range, required content counts per map (racks ≥ 6, docks ≥ 4, chargers ≥ 4, people ≥ 2, forklift ≥ 1, markings ≥ 40), `validateWorld` empty for every map × scenario, seeds 1..20 keep the planning projection and hash equal (1.8). |
| World purity | purity test: `src/world` imports only relative files; no `Date`, `Math.random`, DOM or Node globals. |
| Hash | golden hashes per map; canonical JSON fixture string; float rejection; hash changes when one blocked cell changes (property test). |
| Zones | each zone's `derivedFrom` points at an existing element; every dock apron is covered by a no-go zone; every walkway marking is covered by a human zone. |
| Domain | classic fixture: every existing test unchanged. Generated maps: `s1`..`s8.prop.test.ts` gain a second `describe` that runs the same `assertRuleHolds` with the same oracle over `fc.constantFrom(...maps × scenarios)` states (arbitraries in `test/arbitraries.ts` parameterised by a base state instead of `initialWorld(1)`); reference simulator cross-check on generated states; A* property tests on every map; `npm run mutate` on both. |
| Planner perf | pinned expansion counts (in `npm test`), `npm run bench:planner` (manual, numbers logged in `LOG.md`). |
| Scripted | `scripts.test.ts`: every phrase of every map × scenario → pinned verdict and rule ids; catalog lines pass the proxy guard. |
| Web | store tests (map switch clears plan, URL fallback), tasks derivation tests, panel component tests (layers toggle, fleet row click selects, inspector shows facts), axe-core on the main view, mesh-count test for the scene budget. |
| Visual | `scripts/shoot-igor.mjs` extended: one 1600 × 900 shot per map, plus `docs/igor-vs-pact.png` side-by-side (composited in headless Chrome from the two PNGs). Checked by eye by the orchestrator. |

## 8. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | 40 hours left; world + scene + console + ROS is a lot | Must-have path first (tasks marked [M]); scene parts land map by map; C1 items cut at the Dec 3 18:00 IST checkpoint. |
| R2 | S8's 120-tick limit rejects honest plans on a 70 × 50 floor (a clear_aisle round trip can exceed 120 cells) | Rule unchanged (rejecting is safe). Scenarios start robots near their tasks and the demo uses ≤ 2 pallets per clear_aisle. Raising the limit per map is an owner decision, not an agent one; noted as open question Q1. |
| R3 | Planner too slow on big maps | §3.1 heuristic and storage changes; pinned expansion counts; bench before the scene work starts. |
| R4 | Porting property tests loses strength | Classic fixture keeps every existing test byte-for-byte; generated maps add runs, never replace them; mutation run on both. |
| R5 | Scene too heavy for judges' laptops or SwiftShader screenshots | Instancing, draw-call budget test, shadow map 2048 on one light, no per-fitting lights, 2D toggle. |
| R6 | Catalog of a big map exceeds the proxy's prompt guard | Test runs every map's prompt through `guard.ts`; summaries kept short; only places worth naming are in the catalog. |
| R7 | Removing Cloud Crypt breaks CI in places not listed | `git grep -i "cloud.crypt"` must return only LOG.md, archived specs and the dated notes; fresh-clone CI rehearsal. |
| R8 | Low RAM: Vite build + Chrome + Vitest at once | One heavy process at a time; Vitest scene tests with `--pool=forks --poolOptions.forks.singleFork`. |
| R9 | World hash differs between TS and Python | Integer-only canonical JSON, ASCII check, fixture string test on both sides (igor-ros2). |

## 9. Open questions (owner)

- Q1: keep S8 at 120 ticks on all maps (default in this spec), or allow a per-map limit?
- Q2: merge `proposal/strict-s2-s3-s6` before or after this work? This spec assumes today's `main` semantics; the branch would need its tests ported the same way.
