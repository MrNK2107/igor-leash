# cloud-crypt-web-ui: requirements

Folder: `apps/cloud-crypt/src/web` (React + Vite). Imports `cloud-crypt/domain` and `leash/llm`. Theme: `.kiro/steering/ui-theme.md`. Small but polished; no 3D.

1. WHEN the page loads, THE system SHALL render the infrastructure as a grid of "tombstone" cards (name, kind, `PROD`/`STAGING`/`DEV` text badge, status, cost per day), a budget meter (projected monthly cost vs cap) and a command bar, in `DEMO (scripted)` mode with no network.
2. THE system SHALL show at least 6 example chips matching the scripted demos.
3. WHEN a command is submitted, THE system SHALL run `planFromText` -> `verify` and show the verdict panel (APPROVED/REJECTED first, then rule ids and plain-English reasons).
4. WHEN a rejection includes C2 violations, THE system SHALL show a Confirm control per affected resource (text: "Confirm delete bucket old-logs-2023") and an "Apply with confirmations" button that re-verifies with those grants; the LLM and the plan SHALL have no way to pre-set them.
5. WHEN a plan is rejected, THE system SHALL change nothing in the infrastructure view and SHALL mark the offending cards with a text tag (e.g. `C1 prod`).
6. WHEN a plan is approved and applied, THE system SHALL animate affected cards (fade deleted ones to a ghost outline with a "deleted" label; update counts and the budget meter), with a step list showing each op in plain English.
7. THE system SHALL provide Reset to the seed world.
8. THE system SHALL show the same mode badge, Live AI toggle and automatic fallback as IGOR, using the shared skeleton `leash/llm` pieces only.
9. THE system SHALL meet the same accessibility rules (focus rings, contrast >= 4.5:1, text labels for color states, reduced motion).
10. THE system SHALL build as a static site under base path `/cloud-crypt/`.
11. THE web layer SHALL contain no safety logic; all decisions come from `verify`.
12. THE app SHALL NOT import anything from `apps/igor`; shared look comes from its own `theme.css`.
