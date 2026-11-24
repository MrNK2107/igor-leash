import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Domain } from '../core/index';
import { createSession } from './session';
import { createTools, type ToolOutput } from './tools';

export interface McpServerOptions<S> {
  name: string;
  initialState: () => S;
  seed: number;
}

/** JSON in text content (every client reads that) plus `structuredContent` (for clients that use it). */
export function toCallToolResult(out: ToolOutput): CallToolResult {
  const payload: Record<string, unknown> = out.ok ? out.data : { error: out.error };
  const result: CallToolResult = {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
  if (!out.ok) result.isError = true;
  return result;
}

/**
 * An MCP server with exactly four tools: get_state, propose_plan, verify_plan, replay.
 * The calling agent is itself an untrusted proposer, so there is deliberately no tool that
 * executes a plan or changes the state: execution stays in the app.
 */
export function createMcpServer<S, A>(d: Domain<S, A>, opts: McpServerOptions<S>): McpServer {
  const session = createSession(d, opts);
  const server = new McpServer({ name: opts.name, version: '0.1.0' });
  for (const tool of createTools<S, A>()) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.input.shape,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      (args: unknown) => toCallToolResult(tool.run(session, args)),
    );
  }
  return server;
}
