# Brief 58: two CI failures found by the orchestrator's fresh-clone rehearsal

You are Kiro in the `kiroween` repo, branch `frankenstein`. A fresh clone of HEAD (621af53) running the steps of `.github/workflows/ci.yml` fails two of them:

1. `npm run lint`: `video/tools/render_cards.mjs` line 6, column 63: "Irregular whitespace not allowed" (`no-irregular-whitespace`). Replace the irregular character with a normal space (or an escaped ` ` if a non-breaking space is intended in output text).
2. `npm run format:check`: `apps/igor/public/replay/fulfilment-night-pick.replay.json` is not Prettier-formatted. It is a generated artefact (written by `npm run replay:build`, 1.2 MB, compact on purpose): add `apps/igor/public/replay/` to `.prettierignore` rather than reformatting it.

Then run `npm run lint` and `npm run format:check` and confirm both exit 0. Touch nothing else: Kiro run 56 is working in `ros/`, `deploy/` and `scripts/ros*.mjs`.

Do not commit. Append (at the end only) a two-line dated `LOG.md` section "Kiro run 58 (Sonnet 5.5): CI fixes (lint, prettierignore)". Finish with a one-paragraph report.
