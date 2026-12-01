# Submission checklist (human steps)

Everything that needs no account is done and committed. These steps need your accounts, in this order. Deadline: **Fri Dec 4, 2:00 PM PT (Dec 5, 3:30 AM IST)**; plan to submit Dec 3.

## Today
- [x] **Kiro credits:** the 4,000 free credits were requested; the owner confirmed them on Dec 1.

## 1. GitHub (about 10 min)
- [ ] Create a public repo and push: `git remote add origin https://github.com/<you>/<repo>.git && git push -u origin main && git push origin leash-v1`.
- [ ] Check GitHub detects the MIT license (repo About box) and that `.kiro/` is visible (40 files tracked).
- [ ] Settings > Pages > Source: **GitHub Actions**. The `pages` workflow publishes the scripted-only mirror.
- [ ] Confirm the `CI` workflow is green on `main`. It has only run on Windows so far (including a fresh-clone rehearsal); the first push is its first Linux run. If the `CSP check` step cannot find Chrome, set `CHROME_PATH` in the workflow.

## 2. Live AI proxy + site (about 30 min): follow `deploy/proxy/README.md` "Deploy runbook"
- [ ] Provider: separate key, **hard** monthly limit <= `TOTAL_CAP_USD` (40), usage alert at 50%.
- [ ] Local check first: `npm run dev -w deploy/proxy`, then `curl http://127.0.0.1:8787/health` (the night run could not start workerd inside its sandbox).
- [ ] `cd deploy/proxy && npx wrangler login`
- [ ] `npx wrangler secret put LLM_API_KEY` and `npx wrangler secret put SALT_SECRET` (`openssl rand -hex 32`). **Both are required**; without `SALT_SECRET` client hashes use an empty salt.
- [ ] Set `ALLOWED_ORIGINS` in `wrangler.toml` to the Pages URL, then `npx wrangler deploy`; `curl <proxy>/health` -> `{"live":true,...}`.
- [ ] Cloudflare Pages project from the repo: build `npm run build:site`, output `dist/site`, env `VITE_PROXY_URL=<proxy>` (and `REPO_URL` is derived from the git remote).
- [ ] `npm run smoke:deploy -- https://<site> https://<proxy>` exits 0.
- [ ] Abuse drill (spec task 8): hit `/plan` beyond the limits from a script; expect 429 then 402, and the spend counter stays under the caps. Record in LOG.md.
- [ ] Repo variables `SITE_URL`, `PROXY_URL` for the weekly smoke workflow; calendar reminder for **Jan 29 2027** (keep the demo up until then).

## 3. Video (draft exists)
- [ ] Video: `Desktop/projects/kiroween-video/out/leash-final.mp4` (128 s, voice-over, app footage, animated Kiro scene, cards, loudness-normalised) and captions `out/leash-draft.srt` (upload as the subtitle track); `leash-final-captioned.mp4` has them burned in. See that folder's README.
- [ ] Optional: record 15-20 s of the Kiro IDE (specs folder, a hook firing property tests, an MCP `verify_plan` call) to replace the segment-4 card.
- [ ] Rerun the end card with real URLs: `LIVE_URL=... REPO_URL=... node tools/cards.mjs && node tools/clips.mjs`.
- [ ] Upload to YouTube as **public**, no copyrighted music; keep "Voice: ElevenLabs" on the end card.

## 4. Fill in the URLs
- [ ] `README.md` top table (live demo, mirror, video) and `ABOUT.md` (the TODO comment at the top).

## 5. Devpost
- [ ] Category: **Skeleton Crew**. Story: paste `ABOUT.md`. Built with: TypeScript, React, Vite, three.js / React Three Fiber, zustand, zod, fast-check, Vitest, MCP SDK, Cloudflare Workers + Durable Objects + Pages, Kiro.
- [ ] Links: repo, live URL, YouTube.
- [ ] Kiro usage write-up: the "Built with Kiro" section of `ABOUT.md` plus `docs/kiro-mcp-session.md` and `LOG.md`.
- [ ] Student bonus: LinkedIn, student email, year and degree, school.
- [ ] Optional bonus prizes: blog post mentioning Kiroween 2026; social post starting with `#KiroweenHackathon26`.

## Already verified (no account needed)
- [x] LICENSE is MIT; `.kiro/` tracked and not ignored; no `.env` or secrets tracked.
- [x] ABOUT.md rewritten for Skeleton Crew; IDEA.md marked superseded.
- [x] `npm run build:site` works offline in scripted mode; landing page plus both apps.
- [x] Fresh-clone CI rehearsal green on all 10 `ci.yml` steps (Dec 1 evening, commit 8fa460d).
- [x] Numbers in README and ABOUT: 912 tests passing (+3 known-gap markers), 86 property tests; `npm run docs:numbers:check` compares the two files.
- Open owner decision (not an account step): branch `proposal/strict-s2-s3-s6` (head 0e9a249, rebased on main, not merged) makes S2, S3 and S6 stricter. Merge with `git merge --ff-only proposal/strict-s2-s3-s6` or delete it. Details: "Decisions for the owner" in the "2026-12-01 hand-off report" section of LOG.md.
