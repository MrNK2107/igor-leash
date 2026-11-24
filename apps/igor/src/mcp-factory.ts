import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer } from 'leash/mcp';
import { igorDomain } from './domain/domain';
import { initialWorld } from './domain/world';

/** Seed of the fixed warehouse that the MCP server starts from. */
export const MCP_SEED = 1;

/**
 * IGOR as an MCP server: get_state, propose_plan, verify_plan, replay. Nothing here can execute
 * a plan, because an MCP-connected agent is itself an untrusted proposer.
 */
export function createIgorMcpServer(): McpServer {
  return createMcpServer(igorDomain, {
    name: 'igor',
    initialState: () => initialWorld(MCP_SEED),
    seed: MCP_SEED,
  });
}
