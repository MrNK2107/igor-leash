# Brief 46: PACT ops console, three-tick verdict card, push-to-talk (igor-world 13 + igor-amr 14, 22)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `ui-theme.md`), `.kiro/specs/igor-world/{requirements,design,tasks}.md` and `.kiro/specs/igor-amr/{requirements,design,tasks}.md`. Run 44 built the 3D scene, URDF robots and safety fields.

Implement, ticking each when its "Done when" check passes:
1. **igor-world 13** console layout (PACT): top bar, layers, scope, legend, inspector with picking, fleet panel, URL state.
2. **igor-amr 14** three-tick verdict card.
3. **igor-amr 22** voice push-to-talk in the top bar.

The bar is PACT's console (`C:\Users\nanda\Desktop\projects\PACT\sim3d\src` and `PACT\docs\img\sim3d.png`): dense dark ops console, sans + mono numerals, 11 px uppercase panel headings, stat tiles, restrained palette. The Frankenstein theme lives in nouns and palette only, never in novelty fonts or Halloween decoration. A judge who opens the URL must understand within 10 seconds: pick a phrase or speak, see the plan rejected or approved, see why.

Rules:
- Do not edit `ros/`, `scripts/export-world.mjs`, `apps/igor/src/world/safetyFields.ts` or `packages/leash/src`. Another Kiro run may be working in `ros/`.
- Screenshots (`node scripts/shoot-igor.mjs <dir>`) only with free RAM ≥ 2.5 GB; look at each one, compare with PACT, fix and re-shoot. Final shot: `docs/img/igor-console.png` (1600 × 900).
- Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1` beyond single files.
- Checks: `npm run typecheck`, `npm run lint`, `npx vitest run apps/igor --maxWorkers=1`, `npm run build -w apps/igor`, axe-core no serious violations.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 46 (Opus 5.5): PACT console, verdict ticks, push-to-talk (igor-world 13, igor-amr 14, 22)".
- Finish with a short report.

Orchestrator additions (2026-12-03 22:45):
- **Browser E-STOP button (igor-amr 18 browser part, deferred from run 47):** in ROS live mode only, a red E-STOP button in the top bar. API on the local leash-bridge: `POST http://127.0.0.1:8787/estop` with optional `{"reason"}` → `200 {"status":"engaged","reason":...}`; `POST /reset` with `{"target":"fleet","reason":...}` → `202` (`400` without a reason, so the UI must ask for a reason); `GET /state` shows the latched e-stop. CORS allows only localhost 5173 and 4173. Zod on every response; a component test with a mocked fetch.
- The SCOPE panel text still says "Grid simulation of four warehouse robots"; there are six robots and the world is the 70 × 50 m `fulfilment` warehouse. Rewrite it honestly.

Orchestrator review of run 44's screenshots (2026-12-03 23:35, `docs/img/igor-fulfilment*.png`) — fix these as part of this run:
- **Robots must read as robots.** In the playback close-up a carrying robot looks like a white box: the pallet load hides the URDF body. Keep the body, lidar puck, mast and tower light visible (load smaller/lower or the body taller/brighter), and give robots a clear fleet colour accent. At the default camera they are tiny: add an always-visible, decluttered robot marker or label (R1-R6) and consider a slightly closer default framing on the working area.
- **Safety fields must be visible on video:** brighter protective (red) and warning (amber) outlines with a soft fill, clearly longer on a moving robot than on a waiting one.
- Aisle labels must not sit on top of a robot (robots and their labels win collisions).
- Empty dark ground fills the corners of the default view; tighten framing or give the site context (yard lighting, fence, parking) so the stage feels full, without hurting the mesh budget.
- Run 44 saw a robot's "stopped" label during an approved plan because the browser lidar saw the other robot in front of it. Make that state explain itself in the inspector ("stopped by the safety field: robot-2 at 0.8 m"), so a judge never reads it as a bug.
- Refresh `docs/img/igor-fulfilment.png`, `igor-fulfilment-playback.png` and add `igor-console.png`.
