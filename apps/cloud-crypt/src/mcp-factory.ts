import { createMcpServer } from 'leash/mcp';
import { cloudCryptDomain } from './domain/domain';
import { seedWorld } from './domain/world';

/** Seed for any randomness inside `verify`. Cloud Crypt uses none, but the server wants one. */
export const MCP_SEED = 1;

/** The Cloud Crypt MCP server over the seed world: get_state, propose_plan, verify_plan, replay. */
export function createCloudCryptMcpServer(): ReturnType<typeof createMcpServer> {
  return createMcpServer(cloudCryptDomain, {
    name: 'cloud-crypt',
    initialState: seedWorld,
    seed: MCP_SEED,
  });
}
