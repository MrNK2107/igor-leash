# igor-web-ui: tasks

- [ ] 1. Vite + React app shell under `apps/igor`, `theme.css` tokens, base path `/igor/`.
  Done when: `npm run build -w apps/igor` succeeds and `vite preview` serves the shell at `/igor/`.
- [ ] 2. `store.ts` and `pipeline.ts` with scripted adapter (no 3D yet), plus tests.
  Done when: test submits each scripted chip phrase and asserts verdict status and rule ids; rejected leaves state deep-equal.
- [ ] 3. `CommandBar`, `Chips`, `VerdictPanel` (APPROVED/REJECTED first, rule ids, plain English, text labels).
  Done when: component tests (testing-library) check texts and keyboard submit with Enter.
- [ ] 4. Minimal scene: floor, shelves (instanced), zones with labels, robots as boxes, fixed camera.
  Done when: manual check: whole floor visible, zone labels readable; screenshot saved to `docs/`.
- [ ] 5. Playback: replay trace animation, play/pause/step/speed, telemetry panel.
  Done when: approved headline command moves robots to aisle 4 and the telemetry matches the trace at final tick.
- [ ] 6. Rejection UX: robots frozen, offending cell ring and tag.
  Done when: the dock command shows REJECTED + S1 text and no robot moves (store test + manual).
- [ ] 7. **Checkpoint Nov 22 gate:** run the full demo path once end to end in the browser, scripted mode.
  Done when: `LOG.md` has a dated line recording the run and result.
- [ ] 8. Theme pass: fog, lantern point lights (capped), ghost trails, glow chips.
  Done when: 30+ fps check with 4 robots recorded in LOG.md.
- [ ] 9. Mode badge, Live AI toggle, `/health` check, automatic fallback on error.
  Done when: tests with fake fetch cover live ok, live 429 -> scripted with reason shown.
- [ ] 10. 2D top-down toggle, command history, a11y pass (focus rings, contrast, labels, reduced motion).
  Done when: axe-core run (dev dependency) reports no serious violations on the main view.
- [ ] 11. Mic button behind feature detection (stretch).
  Done when: hidden in unsupported browsers; fills but does not submit in supported ones.
