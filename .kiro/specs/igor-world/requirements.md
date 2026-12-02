# igor-world: requirements

Scope: the seeded world model (`apps/igor/src/world`), the move of the IGOR domain from the fixed 20 × 14 grid to generated worlds, the new instanced 3D scene, the PACT-style console, the world hash, and the retirement of Cloud Crypt from the build, site, CI and docs.

Steering that applies: `product.md`, `world-building.md`, `safety-rules.md`, `tech.md`, `structure.md`, `ui-theme.md`. Quality bar: PACT sim3d (`PACT\docs\img\sim3d.png`), read for ideas only; no code is copied.

Deadline: everything implemented, verified and filmed by **Thu Dec 4 2026, 12:00 IST**. Each task in `tasks.md` is marked **[M]** must-have, **[C2]** cut second or **[C1]** cut first.

Terms used below:
- *World*: the plain-data object returned by `buildWorld(mapId, seed)`, in metres.
- *Planning grid*: the 1 m grid derived from a World; cell (x, y) covers metric x..x+1, z..z+1 and its centre is (x + 0.5, y + 0.5).
- *Projection*: the function that turns a World plus a Scenario into the domain's `WarehouseState`.
- *Classic fixture*: today's fixed 20 × 14 warehouse, kept as a test fixture only.

## 1. World model

1.1 THE world module SHALL export `buildWorld(mapId: MapId, seed: number): World` that returns plain, JSON-serialisable data with no functions, class instances, `undefined` values or non-finite numbers.

1.2 THE world module SHALL import nothing outside `apps/igor/src/world` (no `leash`, `zod`, React, three.js, DOM or Node APIs) and SHALL NOT call `Date.now()` or `Math.random()`; randomness SHALL come from a seeded generator inside the module.

1.3 WHEN `buildWorld` is called twice with the same `mapId` and `seed`, THE system SHALL return deep-equal Worlds with equal world hashes.

1.4 THE system SHALL use metres, right-handed, +X east, +Z south, +Y up, with the planning grid origin at metric (0, 0) and planning cells of exactly 1 m.

1.5 THE system SHALL give every World element a stable string id (lowercase ASCII, digits and `-`) and a human name ("Aisle C", "Dock door 3", "Charger 2"), and ids SHALL be unique within a World.

1.6 THE system SHALL generate, for every map: a building shell (outer walls with openings, structural columns on a regular bay grid, roof trusses, skylights or high windows), pallet racking in aisles with 3 to 5 beam levels and pallets or boxes of varying fill, dock doors with trailers or trucks backed in at some of them, staging lanes, a packing area with conveyors and workstations, chargers, an office or break area, floor markings (lane lines, hatched no-go areas, pedestrian walkways with zebra crossings, stop lines), signage, at least two people and one forklift placed in human zones.

1.7 THE system SHALL provide at least three maps with distinct layouts, `cross-dock`, `cold-store` and `fulfilment`, each between 40 and 70 m wide and between 30 and 50 m deep.

1.8 WHERE the seed changes, THE system SHALL vary only decorative data (pallet and box fill, box colours, which dock doors have a trailer, truck livery, people and forklift poses inside their zones); the planning grid, safety zones, named places, chargers and aisle pick cells SHALL depend on `mapId` alone.

1.9 THE system SHALL derive safety zones from layout elements, never at random: the strip inside every dock door SHALL be a `no-go` zone (dock edge), every pedestrian walkway and crossing SHALL be a `human` zone, and every cold-room door, conveyor crossing or blind corner the map declares SHALL be a `slow` zone; each zone SHALL record the id of the element it was derived from.

1.10 THE system SHALL rasterise every solid element (walls, columns, racking, conveyors, workstations, office walls, parked trailers inside the grid) into blocked planning cells, and a cell SHALL be blocked if any solid footprint overlaps its interior by more than 1 cm. Charger pads, floor markings, zones and people are not solid.

1.11 THE system SHALL guarantee for every map and scenario that: every robot start cell, charger cell, aisle pick cell and place cell is in the grid and not blocked; every charger is reachable from every robot start cell over unblocked cells; no two robots start in the same cell; and every zone lies inside the grid. A failing map SHALL fail `validateWorld` with a plain-English message, and the test suite SHALL run `validateWorld` on every map × scenario.

## 2. Scenarios

2.1 THE system SHALL define at least two scenarios per map, each with an id, a human name, a one-line summary, 4 to 6 robots (id `robot-<n>`, start cell, heading, battery, carrying flag), pallet counts per aisle, and a list of example phrases for the scripted mode.

2.2 THE system SHALL support scenario events applied to the initial state only: `blocked-aisle` (a dropped pallet blocks named cells), `low-battery` (a robot starts at a given battery), `person-in-aisle` (an extra `human` zone over named cells) and `dock-loading` (an extra `no-go` zone in front of a named dock door).

2.3 THE system SHALL read `?map=<id>&scenario=<id>&seed=<n>` from the URL, validate them with zod at the boundary, and fall back to the default map (`fulfilment`), its first scenario and seed 1 for any missing or invalid value, showing the fallback reason once in the console.

## 3. World hash

3.1 THE system SHALL compute `worldHash(world)` as a 64-bit FNV-1a hash, hex encoded (16 characters), over a canonical JSON payload: object keys sorted, no whitespace, every number converted to an integer number of millimetres, strings restricted to printable ASCII.

3.2 THE hash payload SHALL include the map id, grid size, blocked cells, zones (kind and cells), chargers, aisle pick cells, places and every solid element's id and footprint; it SHALL exclude purely decorative data, so that two seeds of one map have equal hashes when 1.8 holds.

3.3 THE system SHALL pin the hash of every map in a golden test, and a change to a pinned hash SHALL require editing the golden in the same commit.

3.4 THE canonical JSON format SHALL be simple enough to reproduce in Python with `json.dumps(payload, sort_keys=True, separators=(",", ":"))`; a test SHALL compare the TypeScript canonical string with a checked-in expected string for a small fixture.

## 4. Domain on the generated world

4.1 THE system SHALL add a projection `toWarehouseState(world, scenario, seed): WarehouseState` in `apps/igor/src/domain`, mapping blocked cells to `shelves`, zones to `zones`, chargers, aisle pick cells, the packing drop cell and places to their existing fields, and scenario robots to `robots`.

4.2 THE rules S1 to S8 SHALL keep exactly the semantics in `safety-rules.md` and `igor-sim-and-rules/requirements.md` §9 to §16; the constants `GLOBAL_MAX_SPEED` (2), `SLOW_ZONE_SPEED` (1), `BATTERY_RESERVE` (2) and `MAX_PLAN_TICKS` (120) SHALL NOT change without the owner's approval recorded in `LOG.md`.

4.3 THE system SHALL treat every blocked cell as a shelf cell for S4 and the planner; S4's check SHALL stay unchanged, and its message SHALL name the obstacle when the state carries a label for that cell ("Robot 3 would run into Rack C-east at (31, 12).").

4.4 THE system SHALL allow 1 to 6 robots (`robot-1` to `robot-6`); the `Move` and `Tick` schemas and the `clear_aisle` robot count limit SHALL follow the number of robots in the state.

4.5 WHEN the planner plans 4 to 6 robots on a grid of up to 70 × 50 cells, THE planner SHALL return within 200 ms per plan at p95 on the development machine, measured by `npm run bench:planner` over a fixed set of seeded requests on every map; and the deterministic expansion count of each benchmark request SHALL be pinned in a test so regressions are caught without timing.

4.6 THE planner SHALL remain deterministic: same World, scenario, seed and plan give identical ticks.

4.7 THE catalog SHALL list, per map, the robots, aisles, zones and places by kebab-case name with summaries that carry facts (battery, pallets, zone kind, nearby landmark) and never coordinates; every catalog line SHALL pass the proxy's prompt guard (`deploy/proxy/src/guard.ts`: printable ASCII, lines of at most 200 characters).

4.8 THE scripted mode SHALL provide, per map, at least: one approved `clear_aisle`, one approved route with `avoid`, one approved `charge`, one plan rejected by S1 (dock edge), one rejected by S6 (walkway) and one rejected by S7 (low-battery scenario); a test SHALL pin the verdict and rule ids of every phrase for every map × scenario it belongs to.

4.9 THE MCP server SHALL start from the default map and scenario, selectable with env `IGOR_MAP` and `IGOR_SCENARIO` validated by zod; `docs/mcp-tools.md` SHALL be regenerated.

4.10 THE existing rule property tests SHALL keep passing on the classic fixture, and every rule's `assertRuleHolds` SHALL additionally run on every generated map with the same oracle, the same `numRuns` and the same non-vacuity ratio; `npm run mutate` SHALL kill every IGOR mutant on both.

## 5. Scene

5.1 THE scene SHALL render every World element from the World object only (no hand-placed scenery in React files).

5.2 THE scene SHALL use instanced meshes for repeated parts (rack uprights, beams, pallets, boxes, columns, trusses, floor marks, light fittings) and procedural canvas textures (concrete floor, hatching, corrugated cladding, signage); it SHALL load no external image, model or font asset.

5.3 THE scene SHALL keep the draw-call count at or below 200 and the triangle count at or below 400 000 on `fulfilment`, both reported in a dev overlay and pinned by a test that counts meshes in the built scene graph.

5.4 THE lighting SHALL read as a night-shift warehouse: rows of high-bay light fittings (emissive), one shadow-casting directional light, a hemisphere fill and light fog; the floor and racks SHALL be readable at the default camera.

5.5 THE robots SHALL be recognisable AMRs (chassis, bumper, lidar puck, status light whose colour follows the robot status, a pallet on top when carrying) and SHALL move smoothly between ticks with interpolated position and heading.

5.6 WHEN the user clicks a robot, rack, aisle, dock door, charger, zone, person or forklift, THE scene SHALL select it and the INSPECTOR panel SHALL show its name, kind, id and key facts.

5.7 THE camera SHALL start at a three-quarter overhead view framing the whole building, support orbit, pan and zoom within limits, and keep the 2D top-down toggle.

5.8 WHEN a plan is rejected, THE scene SHALL keep every robot where it was and show the red ring and tag at the first violation's cell and tick, as today.

## 6. Console

6.1 THE console SHALL follow the PACT layout in `world-building.md`: top bar with map and scenario selectors, Play/Pause/Step, speed, mode badge and ROS status pill; left column with LAYERS and SCOPE; stage with the legend bottom-left and the command dock at the bottom; right column with VERDICT, TELEMETRY, INSPECTOR, FLEET, TASK board and HISTORY.

6.2 THE LAYERS panel SHALL toggle at least racking, floor markings, safety zones, routes, labels, people and vehicles, and navigation grid; layer state SHALL persist in `localStorage` (validated with zod on read).

6.3 THE FLEET panel SHALL list every robot with its colour, name, current task and a battery bar with the percentage as text; clicking a row SHALL select the robot.

6.4 THE TASK board SHALL list the tasks of the current plan (pick at an aisle, deliver to packing, go to a place, charge) with robot, status (queued, active, done) following the playback tick, and the open pallets per aisle.

6.5 WHEN the user changes the map or scenario, THE system SHALL rebuild the World and state, clear the plan, trace and selection, update the URL and keep the history with a "Map changed" marker.

6.6 THE console SHALL meet `ui-theme.md`: tokens, mono numbers, visible focus ring, text labels for every colour state, `aria-live` verdict, no horizontal overflow under 900 px, and no serious axe-core violations on the main view.

6.7 A screenshot of IGOR at 1600 × 900 SHALL be saved under `docs/` next to a copy of `PACT\docs\img\sim3d.png`, as a side-by-side image `docs/igor-vs-pact.png`, for each of the three maps.

## 7. Retire Cloud Crypt

7.1 THE repository SHALL no longer contain `apps/cloud-crypt`, `scripts/shoot-cloud-crypt.mjs`, `docs/cloud-crypt-*.png` or the `cloud-crypt` MCP server entry in `.kiro/settings/mcp.json`; the two `cloud-crypt-*` specs SHALL move to `.kiro/specs/archive/`.

7.2 THE site build (`scripts/build-site.mjs`, `scripts/lib/site-parts.mjs`) SHALL build `/` and `/igor/` only; the landing page SHALL describe the Frankenstein story (LLM, Leash, ROS 2 + Gazebo, browser console) with one demo card; `_headers` SHALL drop the `/cloud-crypt/` entries.

7.3 THE scripts `check-csp.mjs`, `smoke-deploy.mjs`, `gen-mcp-docs.mjs` and `mutate-rules.mjs`, the ESLint config, the custom agents in `.kiro/agents/` and the proxy tests SHALL no longer reference Cloud Crypt, and `npm ci` from a clean clone SHALL succeed with the updated lockfile.

7.4 README.md, ABOUT.md and DESIGN.md SHALL describe one app (IGOR) on the Leash skeleton plus ROS 2, with test counts that pass `npm run docs:numbers:check`.

7.5 THE CI workflow SHALL run green end to end after the retirement.

## 8. Non-functional

8.1 WHEN any task is finished, THE repository SHALL pass `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run test:prop`.

8.2 THE IGOR web bundle SHALL stay within 1.5 MB gzipped for JavaScript, and `buildWorld('fulfilment', 1)` SHALL run in under 50 ms in Node.

8.3 THE implementation SHALL respect the machine's ~1.5 GB of free RAM: one heavy process at a time (no parallel `vite build` and Chrome screenshots), Vitest with a single worker for the scene tests.
