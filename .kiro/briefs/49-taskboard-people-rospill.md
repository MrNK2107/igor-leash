# Brief 49: task board, people and forklifts, ROS pill, signage, layout fixes (igor-world 18, 19, 20 + igor-ros2 12)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `ui-theme.md`) and `.kiro/specs/igor-world/{requirements,design,tasks}.md`, `.kiro/specs/igor-ros2/{design,tasks}.md`. Runs 44 and 46 built the PACT-grade scene and console (commit 16a5834; screenshots in `docs/img/igor-console.png` and `igor-fulfilment*.png`).

Implement, ticking each when its "Done when" check passes:
1. **igor-world 18** task board (`tasks.ts`, `TaskBoard.tsx`).
2. **igor-world 19** people and vehicles: pickers in hi-vis vests and hard hats, a supervisor, forklifts, posed from the World inside human zones. Instanced, inside the mesh budget. `cross-dock` does not exist (cut); check on `fulfilment` only and amend that "Done when" line to say so.
3. **igor-ros2 12** ROS pill in the top bar (`ROS · local only` in the deployed build) and the SCOPE line. The CSP must not change.
4. **igor-world 20** [C1] signage and detail, only as far as the mesh budget (≤ 200) and time allow: column guards, roller-door states, aisle header boards, `?debug=1` overlay with `renderer.info`.

Layout fixes from the run 46 review (do these too):
- At 1600 × 900 the right column scrolls and HISTORY is below the fold. Make VERDICT, TELEMETRY and HISTORY visible without scrolling at 1600 × 900 (collapse INSPECTOR until something is selected, or tighten spacing); keep everything reachable on smaller screens.
- In the close-up a scene label ("Racking walkway") slides under the 3D/2D toggle: keep labels out of the stage's overlay controls.
- The task board must fit the console without crowding the stage (a tab with HISTORY or a compact panel is fine).

Rules:
- Do not edit `ros/`, `deploy/`, `scripts/ros*.mjs`, the Makefile, `apps/igor/src/world/safetyFields.ts` or `packages/leash/src`. Kiro run 48 is working on the ROS side at the same time.
- Screenshots only with free RAM ≥ 2.5 GB (`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`); if lower, wait a few minutes (Gazebo from run 48 may be running) and re-check. Look at every shot, compare with PACT (`C:\Users\nanda\Desktop\projects\PACT\docs\img\sim3d.png`), fix and re-shoot. Refresh `docs/img/igor-console.png`, `igor-fulfilment.png`, `igor-fulfilment-playback.png`.
- Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1` beyond single files.
- Checks: `npm run typecheck`, `npm run lint`, `npx vitest run apps/igor --maxWorkers=1`, `npm run build -w apps/igor`, `npm run build:site && npm run check:csp`, axe-core no serious violations.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 49 (Sonnet 5.5): task board, people and forklifts, ROS pill, signage (igor-world 18-20, igor-ros2 12)".
- Finish with a short report.
