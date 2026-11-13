# leash-pbt-harness: tasks

- [x] 1. Toy counter domain fixture in `packages/leash/test/fixtures` (shared by core, pbt, mcp tests).
  Done when: fixture compiles and is used by one passing test.
- [x] 2. `assertRuleHolds` core loop (requirements 1-3, 6).
  Done when: passes for the correct toy rule; fails with readable counterexample for a rule that misses a violation and for one that over-rejects.
- [x] 3. Non-vacuity check and message-quality check (requirements 4-5).
  Done when: a generator that never violates fails with the "rarely produce" message; a rule returning "undefined" text fails.
- [x] 4. Mutation self-test (requirement 8).
  Done when: `selftest.prop.test.ts` asserts the weakened rule is caught.
- [x] 5. `assertVerifyInvariants` (requirement 7).
  Done when: passes on toy domain; fails against a domain whose `apply` throws on some input but whose `verify` was patched to approve (negative test).
- [x] 6. Generator helpers `arbRng`, `arbSubset`, `arbGridCell` with tests.
  Done when: unit tests show ranges and determinism by seed.
- [x] 7. Import lint: forbid `leash/pbt` and `fast-check` outside `*.test.ts`/`*.prop.test.ts`.
  Done when: lint fails on a scratch violation, then the scratch is removed.
- [x] 8. Docs: a 20-line "how to write a rule test" in `packages/leash/README.md` with the IGOR S2 example once available.
  Done when: README section present; code sample compiles in a test.
