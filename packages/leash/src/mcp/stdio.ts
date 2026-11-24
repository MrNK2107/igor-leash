import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

/**
 * Serve over stdin/stdout, which is how Kiro launches a local MCP server.
 * Nothing else may write to stdout in the same process, or the protocol breaks.
 */
export async function serveStdio(server: McpServer): Promise<void> {
  await server.connect(new StdioServerTransport());
}
