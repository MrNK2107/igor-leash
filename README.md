# Leash

Leash is a small TypeScript skeleton that puts a deterministic safety verifier between an untrusted LLM and anything that can act on the world. The model proposes a plan of named references, Leash resolves and verifies it against safety rules, and only an approved plan executes. Every rejection is a plain-English reason.

Two applications are built on it: `apps/igor` (3D warehouse robots, rules S1-S8) and `apps/cloud-crypt` (a simulated cloud operator, rules C1-C6).

Architecture: [DESIGN.md](DESIGN.md). Build log: [LOG.md](LOG.md). Proxy and site deploy runbook: [deploy/proxy/README.md](deploy/proxy/README.md).

## Commands

| Command                              | What it does                                                          |
| ------------------------------------ | --------------------------------------------------------------------- |
| `npm ci`                             | Install the pinned dependencies (Node 22)                             |
| `npm run typecheck`                  | Type-check every workspace                                            |
| `npm run lint` / `format:check`      | ESLint / Prettier                                                     |
| `npm test` / `npm run test:prop`     | All tests / property tests only                                       |
| `npm run build:site`                 | Build both apps and the landing page into `dist/site`                 |
| `npm run smoke:deploy -- <url> [proxyUrl]` | Check a deployed site (and proxy `/health`) and run a scripted plan per app |

## Freezing the skeleton (`leash-v1`)

`packages/leash/src` is frozen once the skeleton is finished. CI runs `node scripts/check-leash-frozen.mjs`, which compares it with the git tag `leash-v1`. A difference passes only if `LOG.md` has a `- Finding:` line in a `## yyyy-mm-dd ...` section dated on or after the day of the change.

Tag the skeleton once, on the commit where it is done and green:

```sh
npm run typecheck && npm test && npm run test:prop
git tag -a leash-v1 -m "Leash skeleton v1"
git push origin leash-v1
```

CI fetches tags, so push the tag before relying on the check. Without the tag the script prints a notice and exits 0. To change the skeleton later, make the change, add a `- Finding:` line to today's `LOG.md` section saying why, and commit both together. Do not move the tag.

## Deploy

The site is static (`dist/site`). Cloudflare Pages hosts it, the optional Live AI proxy is a Cloudflare Worker (`deploy/proxy`), and `.github/workflows/pages.yml` mirrors the scripted-only site to GitHub Pages. See [deploy/proxy/README.md](deploy/proxy/README.md).

## License

MIT
