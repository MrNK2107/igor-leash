# cloud-crypt-web-ui: tasks

- [x] 1. Vite + React shell under `apps/cloud-crypt`, `theme.css`, base path `/cloud-crypt/`.
  Done when: `npm run build -w apps/cloud-crypt` succeeds; preview serves the shell.
- [x] 2. `store.ts`, `pipeline.ts` with scripted adapter and tests for all scripted demos including grant flow.
  Done when: tests assert verdicts and that rejected plans leave state deep-equal.
- [x] 3. `Crypt`/`Tombstone`/`BudgetMeter` render seed world.
  Done when: component test finds every resource name, env badge text, and the budget text.
- [x] 4. `CommandBar`, `Chips`, `VerdictPanel` (shared look with IGOR via own CSS).
  Done when: component tests: Enter submits; REJECTED text shown first.
- [x] 5. `ConfirmList` and `applyWithGrants`.
  Done when: "delete the old buckets" -> rejected C2 -> tick confirmations -> Apply -> buckets show `deleted`; unticking blocks apply.
- [x] 6. Apply animation, op list in plain English, Reset.
  Done when: manual run of all scripted chips; reduced-motion check.
- [x] 7. Mode badge, Live AI toggle, fallback wiring.
  Done when: fake-fetch tests cover live ok and live failure -> scripted with reason.
- [x] 8. A11y pass (axe-core dev dependency) and polish.
  Done when: no serious axe violations; screenshot saved to `docs/`.
- [x] 9. **Nov 27 go/no-go:** approve flow and reject flow both work in the browser.
  Done when: `LOG.md` has a dated go/no-go line.

## Added 2026-12-01 (night run)
- [x] 10. Move to the ops-console UI standard (`ui-theme.md` rewritten), focus moves to the verdict, 1 Tab from the verdict to the first confirmation.
  Done when: keyboard-only flow asserted in `scripts/shoot-cloud-crypt.mjs`; screenshots reviewed. (commits b8824a6, 395a093)
