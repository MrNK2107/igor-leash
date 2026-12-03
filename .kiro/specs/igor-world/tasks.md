# igor-world: tasks

Priority: **[M]** must-have for the video and submission; **[C2]** cut second; **[C1]** cut first. Owner (2026-12-02): world building is the priority, so tasks 18-19 are must-have. Cut decisions are made at the checkpoints (task 9 and task 15), not mid-task.
Every task ends green: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run test:prop` (changes in `apps/igor/src/domain` or `packages/leash`). The "Done when" line names the extra check for that task.
Time plan (IST): tasks 1-9 by Dec 3 06:00, tasks 10-15 by Dec 3 18:00, task 16-17 by Dec 3 22:00. The igor-ros2 spec runs in parallel from Dec 3 morning.

- [x] 1. **[M]** Retire Cloud Crypt from code, build and CI: delete `apps/cloud-crypt` and `scripts/shoot-cloud-crypt.mjs`; update `scripts/build-site.mjs`, `scripts/lib/site-parts.mjs` (+ test, one landing card, `_headers` without `/cloud-crypt/`), `check-csp.mjs`, `smoke-deploy.mjs` (+ test), `gen-mcp-docs.mjs`, `mutate-rules.mjs`, `eslint.config.js`, `.kiro/settings/mcp.json`, `.kiro/agents/*.json`, proxy tests and contract test; run `npm install` once to update the lockfile; regenerate `docs/mcp-tools.md` and `docs/mutation-report.md`.
  Done when: `git grep -il "cloud.crypt" -- . ":!LOG.md" ":!.kiro/specs/archive" ":!docs/rule-audit.md" ":!docs/kiro-mcp-session.md"` prints only README.md, ABOUT.md, DESIGN.md (fixed in task 2), and `npm run build:site && npm run check:csp && npm run mutate` pass.

- [x] 2. **[M]** Retire Cloud Crypt from the docs: move `.kiro/specs/cloud-crypt-*` to `.kiro/specs/archive/`; delete `docs/cloud-crypt-*.png`; rewrite README.md, ABOUT.md and DESIGN.md §1-§4 for one app (IGOR) on Leash plus ROS 2 (Frankenstein); one-line retirement notes at the top of `docs/rule-audit.md` and `docs/kiro-mcp-session.md`; update test counts.
  Done when: the `git grep` from task 1 prints nothing, and `npm test -- --reporter=json --outputFile=tmp-vitest.json && npm run docs:numbers:check -- tmp-vitest.json` passes (delete `tmp-vitest.json` afterwards).

- [x] 3. **[M]** World foundations in `apps/igor/src/world`: `types.ts`, `rng.ts`, `canonical.ts`, `hash.ts`, `geom.ts` (`rectCells` with the 1 cm rule), `names.ts`, `validate.ts`, `index.ts`; extend the purity test and ESLint so `src/world` imports only its own files.
  Done when: `npx vitest run apps/igor/test/world-core.test.ts` passes, covering rng determinism and fork independence, canonical JSON sorted keys and float rejection, the fixed canonical fixture string, FNV-1a 64 known vectors (`""` → `cbf29ce484222325`, `"a"` → `af63dc4c8601ec8c`), `rectCells` edges; and the purity test fails on a deliberately added `import 'zod'` in a scratch file (then removed).

- [x] 4. **[M]** `fulfilment` map: `layout.ts` (`MapSpec`), `maps/fulfilment.ts`, `parts/shell.ts`, `parts/racking.ts`, `parts/docks.ts`, `parts/packing.ts`, `parts/office.ts`, `parts/markings.ts`, `zones.ts`, `nav.ts`, `places.ts`, `buildWorld.ts`, scenarios `night-pick` and `blocked-aisle` in `scenarios.ts` with `applyEvents`.
  Done when: `npx vitest run apps/igor/test/world.test.ts` passes: determinism, JSON round-trip, id format and uniqueness, size 70 × 50, content counts (racks ≥ 16, aisles 8, docks 6, chargers 6, people ≥ 2, forklift 1, markings ≥ 40), every zone's `derivedFrom` exists, every dock apron covered by no-go, every walkway covered by human, `validateWorld` empty for both scenarios, seeds 1..20 give the same hash, golden hash pinned; and `node -e` timing of `buildWorld('fulfilment', 1)` under 50 ms is recorded in `LOG.md`.

- [x] 5. **[M]** Domain on generated worlds, behaviour-preserving: move `domain/world.ts` to `apps/igor/test/fixtures/classic.ts` (`classicState`) and point every existing test at it; `ROBOT_IDS` to 6, `tickSchema` max 6, `MAX_CLEAR_ROBOTS` from the state; optional `obstacleLabels`, `mapId`, `scenarioId` in `stateSchema`; `fromWorld.ts` with `toWarehouseState`; S4 message uses the obstacle label (check unchanged); remove `GRID_WIDTH/HEIGHT`.
  Done when: every pre-existing test passes unchanged except for import paths (`git diff --stat apps/igor/test` shows only import-line edits plus new files), `npm run test:prop` and `npm run mutate` pass, and a new `fromWorld.test.ts` checks the projection of `fulfilment/night-pick` (6 robots, blocked cells = nav blocked, zones and chargers carried over, `verify` of an empty plan approved).

- [x] 6. **[M]** Planner performance (design §3.1): distance-field heuristic with early unreachable exit, typed-array node storage and closed bitset, per-leg horizon, array-backed reservations; `PLANNER_HORIZON` → `MAX_PLAN_TICKS`; `apps/igor/test/planner.bench.ts` and `npm run bench:planner`; pinned expansion counts in `planner-expansions.test.ts`.
  Done when: `npm run bench:planner` prints p95 ≤ 200 ms and max ≤ 400 ms per plan on `fulfilment` with 6 robots (numbers copied into `LOG.md`), `astar.prop.test.ts` and all goldens pass unchanged on the classic fixture, and `planner-expansions.test.ts` passes.

- [x] 7. **[M]** Port rule property tests to generated maps with equal strength: parameterise `test/arbitraries.ts` and `test/oracles.ts` by a base state (no `initialWorld` import), keep the classic `describe` blocks byte-identical, add a `describe('generated maps')` per rule with the same oracle, `numRuns` and `minViolatingRatio`; reference-apply cross-check and A* properties on `fulfilment`; extend `mutate-rules.mjs` to require each mutant to fail on the generated-map suites too.
  Done when: `npm run test:prop` passes and lists S1-S8 under both "classic" and "generated maps", and `npm run mutate` reports every IGOR mutant killed by both suites (report in `docs/mutation-report.md`).

- [x] 8. **[M]** Catalog, scripts and MCP for `fulfilment`: landmark summaries in `catalog.ts`, `describeCell` names docks, aisles and lanes; `scriptsFor(mapId)` with the six required phrase kinds (requirement 4.8) for `night-pick` and `blocked-aisle`; MCP initial state from `IGOR_MAP` / `IGOR_SCENARIO` (zod), default `fulfilment/night-pick`; regenerate `docs/mcp-tools.md`.
  Done when: `npx vitest run apps/igor/test/scripts.test.ts apps/igor/test/mcp.test.ts apps/igor/test/catalog-guard.test.ts` passes (pinned verdict and rule ids per phrase; every catalog line passes `deploy/proxy/src/guard.ts`), and `npm run docs:mcp:check` passes.

- [x] 9. **[M] Checkpoint A (target Dec 3 06:00 IST).** The browser still runs on the old scene, now fed by `toWarehouseState(buildWorld('fulfilment', 1), night-pick)` through the store (`world` slice, `url.ts` with zod for `map`, `scenario`, `seed`).
  Done when: `npm run build -w apps/igor` succeeds, `node scripts/shoot-igor.mjs tmp-shots` produces an idle and a rejected shot where the S1 chip is rejected with a dock-edge message (checked by eye, then `tmp-shots` deleted), and a dated `LOG.md` line records the result and any cut decision.

- [x] 10. **[M]** Scene foundations: `Instances.tsx`, `materials.ts`, `textures.ts`, `WorldScene.tsx` (lights, fog, concrete floor, camera framing from `world.size`), `parts/Shell.tsx`, `parts/Racking.tsx`, rewritten `Zones.tsx`, `cellToMetric` replacing `layout.ts`; old `Floor.tsx` and `Shelves.tsx` removed.
  Done when: a screenshot of `fulfilment` at 1600 × 900 (`node scripts/shoot-igor.mjs docs`) shows walls, columns, trusses, eight racked aisles with loaded pallets and the zone overlays, and `scene-budget.test.ts` (scene graph mesh count ≤ 200) passes.

- [x] 11. **[M]** Robots and motion: AMR model (chassis, bumper, lidar puck, status light, pallet when carrying) in `Robots.tsx`; heading interpolation in `motion.ts` with reduced-motion fallback; trails and rejection ring use `cellToMetric`.
  Done when: `motion.test.ts` passes (yaw follows the direction of travel, shortest arc, waiting keeps yaw, reduced motion jumps), and a mid-playback screenshot of the approved clear_aisle chip shows robots turned along their route and one carrying a pallet.

- [x] 12. **[M]** Remaining parts: `parts/Docks.tsx` (doors, levellers, trailers, tractor units, yard), `parts/Packing.tsx`, `parts/Rooms.tsx`, `parts/Markings.tsx`, `parts/Chargers.tsx`, `Labels.tsx`, `NavGrid.tsx`.
  Done when: the `fulfilment` screenshot shows trailers backed into at least three doors, conveyors with workstations, the break room, yellow lane lines, hatched dock edges, a walkway with zebra crossings and readable labels; `scene-budget.test.ts` still passes.

- [x] 13. **[M]** Console layout (PACT): `TopBar.tsx` (map and scenario selects, Play/Pause/Step, speed, mode badge, ROS pill slot), `LayersPanel.tsx` (persisted, zod on read), `ScopePanel.tsx`, `Legend.tsx`, `InspectorPanel.tsx` with scene picking (`pick.ts`), `FleetPanel.tsx`; map/scenario change resets plan, trace and selection and writes the URL.
  Done when: `npx vitest run apps/igor/src/web` passes with new tests (layer toggle hides a part, fleet row click selects and the inspector shows battery, map change clears the trace and adds a "Map changed" history marker, invalid `?map=` falls back with one visible reason), axe-core reports no serious violations, and a 1600 × 900 screenshot shows the full PACT layout.

- [ ] 14. **[M]** Maps `cross-dock` and `cold-store` with their scenarios (`inbound-wave`, `shift-change`, `freezer-run`, `low-battery`), scripts for each, golden hashes, generated-map property suites include them.
  Done when: `npx vitest run apps/igor/test/world.test.ts apps/igor/test/scripts.test.ts` passes for all three maps × their scenarios, `npm run test:prop` passes, `npm run bench:planner` p95 ≤ 200 ms on every map (logged), and a screenshot per map is saved as `docs/igor-<map>.png`.

- [ ] 15. **[M] Checkpoint B (target Dec 3 18:00 IST).** Full browser path on all three maps in scripted mode: approved clear_aisle plays, S1 / S6 / S7 rejections show plain English and nothing moves, map switching works.
  Done when: `npm run build:site && npm run check:csp` pass, `npx vite preview --outDir dist/site --port 4173` (background) plus `npm run smoke:deploy -- http://localhost:4173` passes (its domain checks now run one approved and one rejected scripted plan per map), and a dated `LOG.md` entry lists what was cut.

- [x] 16. **[M]** Side-by-side screenshots against PACT: extend `scripts/shoot-igor.mjs` with `--compare` that copies `PACT\docs\img\sim3d.png` to `docs/pact-sim3d.png` and writes `docs/igor-vs-pact-<map>.png` (IGOR left, PACT right, 3200 × 900) for each map.
  Done when: `docs/igor-vs-pact-fulfilment.png` exists (`cross-dock` and `cold-store` were cut, so `fulfilment` is the only map), is linked from README's design row, and the orchestrator has looked at it (dated `LOG.md` line with the verdict).

- [x] 17. **[M]** Docs and numbers: README (maps, scenarios, screenshots, how the world feeds Leash and Gazebo), ABOUT.md (Frankenstein story), DESIGN.md (world model section), test counts.
  Done when: `npm test -- --reporter=json --outputFile=tmp-vitest.json && npm run docs:numbers:check -- tmp-vitest.json` passes (temp file deleted) and every relative link in README.md and ABOUT.md resolves (`Test-Path` loop, logged).

- [x] 18. **[M]** Task board: `tasks.ts` (legs from move goals, status by playback tick, open pallets per aisle) and `TaskBoard.tsx`.
  Done when: `tasks.test.ts` passes (clear_aisle with 2 robots yields 2 × pick/deliver/return tasks whose status flips at the right ticks) and the panel is visible in the 1600 × 900 screenshot. Shown as the TASKS tab next to HISTORY; `deriveTasks` reads the approved plan's ticks, which the playback now carries.

- [x] 19. **[M]** People and vehicles: `parts/People.tsx` (pickers with hi-vis vests and hard hats, a supervisor, a forklift with mast and forks), poses from the World.
  Done when: the `fulfilment` screenshots show at least two people and one forklift inside human zones (`cross-dock` was cut, so `fulfilment` is the only map checked), and the people layer toggle hides them (component test).

- [x] 20. **[C1]** Signage and detail: `parts/Signage.tsx` (aisle headers, dock numbers, "Pedestrians only"), skylights, column guards, roller-door states, dev overlay with `renderer.info` under `?debug=1`.
  Done when: the screenshots show aisle header signs readable at the default camera and `?debug=1` shows draw calls ≤ 200 on `fulfilment` (195 idle, 197 with two robots carrying; the count includes the shadow pass).

- [ ] 21. **[C1]** Seed variety polish: per-seed truck livery, pallet fill and box colours; `?seed=` selector in the SCOPE panel.
  Done when: screenshots of seeds 1 and 2 differ in decor while `world.test.ts` still proves equal hashes.
