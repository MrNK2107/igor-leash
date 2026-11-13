# leash-mcp: requirements

Package: `packages/leash/src/mcp` (export `leash/mcp`). Imports `core` + the official MCP TypeScript SDK. Node only.

1. THE system SHALL provide `createMcpServer(domain, opts)` returning an MCP server exposing exactly four tools: `get_state`, `propose_plan`, `verify_plan`, `replay`.
2. WHEN `get_state` is called, THE system SHALL return the current state (validated against `stateSchema`), the catalog, and the rule list (id and description).
3. WHEN `propose_plan` is called with a plan, THE system SHALL validate it against the catalog schema and `compile` it, store it under a deterministic `planId` (hash of canonical JSON), and return the action count, a plain-English action summary, and any `schema`/`resolve` violations.
4. WHEN `verify_plan` is called with `planId` and optional `grants`, THE system SHALL return the same `Verdict` shape `verify` returns (rule ids, messages, steps).
5. WHEN `replay` is called with `planId` of an approved plan, THE system SHALL return the per-step states from a fresh run; for an unverified or rejected plan, it SHALL return a structured error and no states.
6. THE system SHALL NOT expose any tool that mutates the server's state or executes a plan.
7. WHEN any tool input fails zod validation, THE system SHALL return an MCP error result with a readable message and not throw.
8. THE system SHALL be deterministic: equal `seed`, state and calls give equal outputs.
9. THE package SHALL provide a script that regenerates `docs/mcp-tools.md` from the registered tools' names, descriptions and input schemas.
10. Each app SHALL ship a runnable entry (`apps/<app>/src/mcp-server.ts`, stdio) using only `createMcpServer`.
11. Grants supplied via `verify_plan` SHALL apply to that call only and not persist.
