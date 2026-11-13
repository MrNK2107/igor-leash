# Repository structure

```
.kiro/            steering, specs, hooks  (COMMITTED, never gitignore)
packages/
  leash/          the skeleton: core, llm, pbt, mcp (subpath exports)
apps/
  igor/           app 1: 3D warehouse robots   (src/domain, src/web, src/scripted)
  cloud-crypt/    app 2: simulated cloud operator (same shape)
deploy/
  proxy/          rate-limited, spend-capped LLM proxy (Cloudflare Worker)
scripts/          check-leash-frozen, gen-mcp-docs, build-site, smoke
docs/             generated MCP tool docs
DESIGN.md         architecture, API, risks, schedule
LOG.md            running build log (challenges, lessons, `Finding:` lines)
ABOUT.md          Devpost write-up draft
IDEA.md           superseded original idea (Frankenstein/ROS); history only
```

- One spec per subsystem in `.kiro/specs/<name>/` with `requirements.md`, `design.md`, `tasks.md`.
- Specs: leash-core, leash-llm-and-budget, leash-pbt-harness, leash-mcp, igor-sim-and-rules, igor-web-ui, cloud-crypt-domain-and-rules, cloud-crypt-web-ui, deploy-and-demo-mode.
- Keep `LOG.md` current; it feeds the Devpost "Challenges" and "What I learned" sections.
- When Kiro does something notable (spec vs vibe, hook caught a bug, MCP debugged a plan), add a dated line to `LOG.md`.
- Archived, not active: `.kiro/steering/archive/`.
