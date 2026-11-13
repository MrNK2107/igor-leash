# leash-mcp: tasks

- [ ] 1. Session and `tools.ts` definitions for the toy fixture domain, handlers as pure functions.
  Done when: unit tests call handlers directly for all four tools.
- [ ] 2. `createMcpServer` registering the tools with the SDK (pinned version).
  Done when: in-memory client/server smoke test lists four tools and calls each.
- [ ] 3. Validation and error results (requirement 7) and no-mutation guarantee (requirement 6).
  Done when: tests with malformed input return error results; a test asserts the tool list equals the four names.
- [ ] 4. `planId` determinism and replay equals `execute` trace.
  Done when: property test: for random toy plans, `replay` last state equals `execute` result.
- [ ] 5. Grants per-call only.
  Done when: test shows a second `verify_plan` without grants is rejected again.
- [ ] 6. `scripts/gen-mcp-docs.mjs` producing `docs/mcp-tools.md`; `npm run docs:mcp`.
  Done when: running it twice yields no diff; a CI check `git diff --exit-code docs/` passes.
- [ ] 7. Stdio entry helper `serveStdio(server)` and Kiro `mcp.json` template documented.
  Done when: spawning the toy server over stdio and listing tools works in a smoke test.
