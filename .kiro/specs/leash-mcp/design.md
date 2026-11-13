# leash-mcp: design

## Files
```
src/mcp/server.ts        createMcpServer
src/mcp/tools.ts         tool defs: name, description, zod input, handler (pure functions over a Session)
src/mcp/session.ts       in-memory Map<planId, {plan, actions}>, state, seed
scripts/gen-mcp-docs.mjs builds a server for the toy domain + both apps, writes docs/mcp-tools.md
```

## Decisions
- Tools are defined once in `tools.ts` as data, then registered on the SDK server and read by the doc generator, so docs cannot drift.
- Why no execute tool: an MCP-connected agent is itself an untrusted proposer. It can propose, verify and replay, which is what a reviewer needs; execution stays in the app UI.
- Plan input accepts either a `Plan` object or nothing else; free text is not accepted here (the calling agent is the LLM).
- `planId` = first 12 hex of SHA-256 over canonical JSON (Node `crypto` is fine in this Node-only package).
- Output is JSON in text content plus `structuredContent` where the SDK supports it.
- Transport: stdio for local use (Kiro `mcp.json` entry per app, documented in the README). No network server.
- Kiro-side use: `.kiro/settings/mcp.json` template registers `igor` and `cloud-crypt` servers so the agent can verify plans while building.
