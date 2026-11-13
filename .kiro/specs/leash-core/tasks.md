# leash-core: tasks

- [x] 1. Workspace scaffold: root `package.json` (workspaces `packages/*`, `apps/*`, `deploy/*`), `tsconfig.base.json` (strict, ESM), Vitest, ESLint, Prettier, scripts `typecheck`, `test`, `test:prop`, `lint`. Pinned versions.
  Done when: `npm install && npm run typecheck && npm test` pass on an empty-but-valid `packages/leash`.
- [x] 2. `Result`, `Plan`, `Catalog`, `planSchemaFor` with tests (unknown verb, unknown name, coordinates in ref position, extra keys).
  Done when: tests for requirement 1-2 pass.
- [x] 3. `Domain`, `Rule`, `Trace`, `Violation`, `perStep` types and `perStep` implementation.
  Done when: `perStep` test shows step index attached; typecheck clean.
- [x] 4. `createRng` with tests (same seed same sequence, range of `int`).
  Done when: requirement 10 tests pass; grep test finds no `Date.now|Math.random` in `src/core`.
- [x] 5. `verify` pipeline with a toy domain (counter) in tests: schema fail, resolve fail, rule fail, throw -> `internal`, approve.
  Done when: requirements 1-7 and 13 have passing tests.
- [x] 6. `execute`/`replay` and brand; type-level test with `// @ts-expect-error` for unverified input.
  Done when: requirement 8 test passes and `@ts-expect-error` line is required by tsc.
- [x] 7. Property tests (fast-check, direct use until pbt package exists): verify determinism, approved implies all rules clean, never throws for arbitrary `unknown` plans.
  Done when: `npm run test:prop` passes with >= 200 runs each.
- [x] 8. Import-purity test: scan `src/core` for forbidden imports (anything but `zod`) and APIs.
  Done when: test passes and fails when a forbidden import is added (verified manually once).
- [x] 9. `index.ts` exports and package `exports` map with subpaths `.`, `./llm`, `./pbt`, `./mcp`.
  Done when: a scratch import of each subpath resolves under `tsc`.
