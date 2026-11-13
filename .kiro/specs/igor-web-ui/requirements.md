# igor-web-ui: requirements

Folder: `apps/igor/src/web` (React, Vite, @react-three/fiber, drei, zustand). Imports `igor/domain` and `leash/llm`. Theme: `.kiro/steering/ui-theme.md`.

1. WHEN the page loads, THE system SHALL render the warehouse 3D scene and a command bar, in `DEMO (scripted)` mode, with no network call and no key needed.
2. THE system SHALL show at least 6 example chips; WHEN a chip is clicked, THE system SHALL fill and submit the command.
3. WHEN a command is submitted, THE system SHALL run `planFromText` -> `verify` and show the verdict panel with `APPROVED` or `REJECTED` first, then rule ids and plain-English reasons.
4. WHEN the verdict is rejected, THE system SHALL leave every robot where it is and SHALL highlight the offending cell/zone with a text label.
5. WHEN the verdict is approved, THE system SHALL animate `execute`d ticks at 4 ticks/s with play/pause/step/speed controls and ghost trails fading over ~4 s.
6. THE system SHALL draw zones as translucent overlays with text labels (`NO-GO`, `HUMAN`, `SLOW`), shelves as instanced meshes, and a capped number of point lights.
7. THE system SHALL show a telemetry panel (monospace): tick, per-robot cell, battery, carrying.
8. THE system SHALL show a mode badge (`LIVE AI` / `DEMO (scripted)` + reason) and a "Live AI" toggle, enabled only if the proxy `/health` says live; failure of live mode SHALL fall back automatically.
9. THE system SHALL keep the whole floor visible with limited orbit and SHALL offer a 2D top-down toggle.
10. THE system SHALL be keyboard operable with visible focus, contrast >= 4.5:1, labels for all color-coded state, and respect `prefers-reduced-motion`.
11. WHERE the browser supports Web Speech, THE system SHALL show a mic button that fills the command bar (never auto-submits).
12. THE system SHALL keep a log of the last 20 commands with verdicts (in memory; `localStorage` data, if used, SHALL be zod-validated on read).
13. THE system SHALL build as a static site under base path `/igor/` and hold 30+ fps on a mid laptop with 4 robots.
14. THE web layer SHALL contain no safety logic; all decisions come from `verify`.
