# leash

The Leash skeleton: a deterministic safety verifier between an untrusted LLM and anything that can act. Subpath exports: `leash` (core), `leash/llm`, `leash/pbt`, `leash/mcp`. See `DESIGN.md` at the repo root.

## How to write a rule test (`leash/pbt`)

Every safety rule gets a property test with an oracle that does not share code with the rule. The harness builds traces with `domain.apply`, compares `rule.check` with your oracle, shrinks any disagreement, and fails if your generators rarely produce a violation (a test that never sees a violation proves nothing). Import `leash/pbt` from `*.test.ts` files only.

```ts
assertRuleHolds(capRule, {
  domain: makeCounterDomain(),
  // 1. States and action lists that often break the rule (non-vacuity is enforced).
  states: fc.record({ n: fc.integer({ min: 30, max: 60 }) }),
  actions: () => fc.array(fc.record({ by: fc.integer({ min: -10, max: 20 }) }), { maxLength: 6 }),
  // 2. A naive oracle, written WITHOUT reusing the rule's code.
  violates: (trace) => {
    for (let i = 0; i < trace.steps.length; i++) {
      if (trace.steps[i]!.state.n > CAP) return true;
    }
    return false;
  },
  // 3. Optional: numRuns, seed (reproducible), minViolatingRatio (default 0.05), grants.
});
```

Failures name the rule, the seed and a shrunk trace, for example `rule L1 missed a violation`. `PBT_RUNS=1000` raises the run count for CI. Use `assertVerifyInvariants({ domain, states })` to check that `verify` never throws, is deterministic, and that an approved plan is clean on replay. Helpers: `arbRng`, `arbSubset(items)`, `arbGridCell(w, h)`.

## MCP (`leash/mcp`)

`createMcpServer(domain, { name, initialState, seed })` returns an MCP server with exactly four tools: `get_state`, `propose_plan`, `verify_plan` and `replay`. There is deliberately no tool that executes a plan or changes the world: an MCP-connected agent is itself an untrusted proposer, so it can propose, verify and replay, and execution stays in the app. Plans are identified by `planId` (first 12 hex characters of SHA-256 over canonical JSON). Grants passed to `verify_plan` count for that call only. Node only; never import it from web code. Tool reference (generated, do not edit): `docs/mcp-tools.md`, regenerated with `npm run docs:mcp`.

An app entry file only needs `serveStdio(createMcpServer(domain, opts))`. Run a TypeScript entry with `node scripts/run-ts.mjs apps/<app>/src/mcp-server.ts`. To register it in Kiro, add this to `.kiro/settings/mcp.json` (template; the `igor` entry works once `apps/igor/src/mcp-server.ts` exists):

```json
{
  "mcpServers": {
    "igor": {
      "command": "node",
      "args": ["scripts/run-ts.mjs", "apps/igor/src/mcp-server.ts"],
      "disabled": false
    },
    "cloud-crypt": {
      "command": "node",
      "args": ["scripts/run-ts.mjs", "apps/cloud-crypt/src/mcp-server.ts"],
      "disabled": true
    }
  }
}
```
