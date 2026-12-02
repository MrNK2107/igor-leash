# deploy-and-demo-mode: requirements

Folders: `deploy/proxy`, `scripts/`, app `adapters.ts` files. Goal: free, unrestricted live demo until Jan 29 2027 with zero setup and a hard spend ceiling.

1. THE system SHALL build one static site (`dist/site`) with `/` landing (one demo card and the Frankenstein story) and `/igor/` (the second app was retired on 2026-12-02), deployable to Cloudflare Pages and mirrorable to GitHub Pages without changes.
2. THE static site SHALL work fully with no network beyond itself: scripted mode is the default and covers every example chip in both apps.
3. THE system SHALL provide `deploy/proxy`, a Cloudflare Worker with one Durable Object, exposing `POST /plan` (`LlmRequest` in, `LlmReply` out) and `GET /health` (`{live: boolean, remainingToday: number}`).
4. WHEN a request arrives, THE proxy SHALL validate it with zod, enforce `maxInputChars` and `maxOutputTokens`, hash the client IP with a daily salt, and call `guard.admit` before contacting the provider.
5. THE proxy SHALL enforce per-IP 6 requests/minute and 40/day, `DAILY_CAP_USD` (default 2) and `TOTAL_CAP_USD` (default 40), using one Durable Object for atomic counters, and SHALL return 429 / 402 with the matching `LlmError` kind.
6. THE proxy SHALL use a cheap model from `LLM_MODEL`, keep the provider key only as the Worker secret `LLM_API_KEY`, and restrict CORS to the site origins.
7. WHEN `LIVE_ENABLED` is `false` or caps are exhausted, `GET /health` SHALL report `live:false` and the apps SHALL show `DEMO (scripted)` without errors.
8. THE proxy SHALL NOT log prompts, raw IPs or keys.
9. THE repo SHALL include `.env.example` listing every variable with a dummy value, and no secrets.
10. THE system SHALL provide `npm run smoke:deploy <url>` which loads the site, calls `/health`, and runs one scripted plan per app through the built domains, exiting non-zero on failure.
11. THE system SHALL provide `scripts/check-leash-frozen.mjs`: fail if `packages/leash/src` differs from tag `leash-v1` without a `Finding:` line in `LOG.md` dated on or after the diff's commit.
12. THE README SHALL start with the live URLs, a 30-second path (click a chip, see the rejection), the repo map and how Kiro was used.
13. THE system SHALL keep the site and proxy running until Jan 29 2027; a calendar reminder and weekly `smoke:deploy` run are part of the done-checks.
14. THE video (< 3 min, end to end) SHALL be scripted in `docs/video-script.md`: problem (10 s), IGOR approved (25 s), IGOR rejected dock (25 s), property tests + MCP in Kiro (30 s), ROS 2 + Gazebo run and monitor stop (35 s), skeleton diagram and Kiro usage (30 s), close (10 s).
