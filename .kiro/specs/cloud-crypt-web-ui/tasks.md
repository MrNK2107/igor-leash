# cloud-crypt-web-ui: tasks

- [ ] 1. Vite + React shell under `apps/cloud-crypt`, `theme.css`, base path `/cloud-crypt/`.
  Done when: `npm run build -w apps/cloud-crypt` succeeds; preview serves the shell.
- [ ] 2. `store.ts`, `pipeline.ts` with scripted adapter and tests for all scripted demos including grant flow.
  Done when: tests assert verdicts and that rejected plans leave state deep-equal.
- [ ] 3. `Crypt`/`Tombstone`/`BudgetMeter` render seed world.
  Done when: component test finds every resource name, env badge text, and the budget text.
- [ ] 4. `CommandBar`, `Chips`, `VerdictPanel` (shared look with IGOR via own CSS).
  Done when: component tests: Enter submits; REJECTED text shown first.
- [ ] 5. `ConfirmList` and `applyWithGrants`.
  Done when: "delete the old buckets" -> rejected C2 -> tick confirmations -> Apply -> buckets show `deleted`; unticking blocks apply.
- [ ] 6. Apply animation, op list in plain English, Reset.
  Done when: manual run of all scripted chips; reduced-motion check.
- [ ] 7. Mode badge, Live AI toggle, fallback wiring.
  Done when: fake-fetch tests cover live ok and live failure -> scripted with reason.
- [ ] 8. A11y pass (axe-core dev dependency) and polish.
  Done when: no serious axe violations; screenshot saved to `docs/`.
- [ ] 9. **Nov 27 go/no-go:** approve flow and reject flow both work in the browser.
  Done when: `LOG.md` has a dated go/no-go line.
