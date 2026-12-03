# Brief 44: the PACT-grade 3D warehouse with URDF robots and live safety fields (igor-world 10, 11, 12 + igor-amr 12, 13)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `ui-theme.md`), `.kiro/specs/igor-world/{requirements,design,tasks}.md` and `.kiro/specs/igor-amr/{requirements,design,tasks}.md`. Tasks igor-world 3-9 are done: the browser store is fed by the generated `fulfilment` world.

This is the single most important visual run of the project: judges open the live URL and this scene is what they see. The bar is `C:\Users\nanda\Desktop\projects\PACT\docs\img\sim3d.png` and the PACT `sim3d` app (`C:\Users\nanda\Desktop\projects\PACT\sim3d\src`): read its scene code for lighting, materials, instancing and camera choices, and match that quality. Not a grid of boxes.

Implement, in this order, ticking each task when its "Done when" check passes:
1. **igor-world 10** scene foundations.
2. **igor-world 12** remaining parts (docks with trailers, packing, rooms, markings, chargers, labels, nav grid).
3. **igor-amr 12** URDF robots in the browser (this replaces the hand-built AMR of igor-world 11; still do igor-world 11's `motion.ts` heading interpolation, reduced-motion fallback, trails and rejection ring, and its `motion.test.ts`). `urdf-loader` is approved and may be installed.
4. **igor-amr 13** safety fields and browser lidar, reading the shared field file `apps/igor/src/world/safetyFields.ts` (never a copy of its numbers).

Rules:
- Do not edit `ros/`, `scripts/export-world.mjs`, `apps/igor/src/world/safetyFields.ts` or `packages/leash/src`. Another Kiro run may be working in `ros/`.
- Keep the scene budget test (≤ 200 meshes in the scene graph: use instancing) and 60 fps intent: no per-frame allocations in `useFrame`.
- Screenshots: `node scripts/shoot-igor.mjs <dir>` only when free RAM ≥ 2.5 GB (`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`) and nothing else heavy runs from you. Look at every screenshot you take, compare with PACT's `sim3d.png`, fix what looks amateur (flat lighting, z-fighting, floating objects, unreadable labels, wrong scale), and re-shoot. Final shots go to `docs/img/` (`igor-fulfilment.png`, `igor-fulfilment-playback.png`).
- Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1` beyond single files; one build at a time.
- Checks before finishing: `npm run typecheck`, `npm run lint`, `npx vitest run apps/igor --maxWorkers=1`, `npm run build -w apps/igor`.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 44 (Opus 5.5): PACT-grade scene, URDF robots in the browser, safety fields (igor-world 10-12, igor-amr 12-13)" with test counts, mesh count, bundle size and your honest comparison against PACT.
- Finish with a short report.

Orchestrator notes (2026-12-03 19:58, from the Checkpoint A screenshots):
- Today the zone labels pile on top of each other at the north end (HUMAN / SLOW / NO-GO boxes overlapping) and aisle headers truncate to "Aisle ‹". Labels must be legible at the default camera: fewer, smaller, placed by priority, hidden or decluttered when they collide, full names. The zone overlays should read as floor paint and hatching, not floating boxes.
- The floor is a dark empty plane today. The default camera should frame the whole 70 × 50 m building with real height (walls, racks, trusses) so the first screenshot looks like a warehouse, not a diagram.
- Run 45 is working in `ros/` at the same time (gate, Z3, Gazebo checks). Free RAM at launch ~7.5 GB.
