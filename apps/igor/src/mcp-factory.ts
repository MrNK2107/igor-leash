import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { err, ok, type Result } from 'leash';
import { createMcpServer } from 'leash/mcp';
import { z } from 'zod';
import { igorDomain } from './domain/domain';
import { toWarehouseState } from './domain/fromWorld';
import type { WarehouseState } from './domain/types';
import { buildWorld, MAP_IDS, scenarioById, scenariosFor, type MapId } from './world';

/** Seed of the world (and of A* tie-breaks) that the MCP server starts from. */
export const MCP_SEED = 1;

/** Default map and scenario of the MCP server (igor-world requirement 4.9). */
export const DEFAULT_MCP_MAP: MapId = 'fulfilment';
export const DEFAULT_MCP_SCENARIO = 'night-pick';

/** Where the MCP server starts: a generated map and one of its scenarios. */
export interface McpStart {
  mapId: MapId;
  scenarioId: string;
}

const envSchema = z.object({
  IGOR_MAP: z.enum(MAP_IDS).optional(),
  IGOR_SCENARIO: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be a kebab-case scenario id')
    .optional(),
});

/**
 * Reads `IGOR_MAP` and `IGOR_SCENARIO` (validated with zod). Unset means the default; empty
 * strings count as unset. A scenario that the map does not have is an error naming the valid ones.
 */
export function mcpStartFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Result<McpStart, string> {
  const blankToUndefined = (v: string | undefined) =>
    v === undefined || v.trim() === '' ? undefined : v.trim();
  const parsed = envSchema.safeParse({
    IGOR_MAP: blankToUndefined(env['IGOR_MAP']),
    IGOR_SCENARIO: blankToUndefined(env['IGOR_SCENARIO']),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const key = String(issue?.path[0] ?? 'env');
    const valid = key === 'IGOR_MAP' ? ` (valid maps: ${MAP_IDS.join(', ')})` : '';
    return err(`${key} is invalid: ${issue?.message ?? 'bad value'}${valid}.`);
  }
  const mapId = parsed.data.IGOR_MAP ?? DEFAULT_MCP_MAP;
  const scenarios = scenariosFor(mapId);
  const scenarioId =
    parsed.data.IGOR_SCENARIO ??
    (mapId === DEFAULT_MCP_MAP ? DEFAULT_MCP_SCENARIO : (scenarios[0]?.id ?? ''));
  if (scenarioById(mapId, scenarioId) === undefined) {
    return err(
      `IGOR_SCENARIO "${scenarioId}" is not a scenario of map ${mapId} (valid: ${scenarios.map((s) => s.id).join(', ')}).`,
    );
  }
  return ok({ mapId, scenarioId });
}

/** The warehouse state of a map and scenario, as the MCP server serves it. */
export function mcpInitialState(start: McpStart, seed = MCP_SEED): WarehouseState {
  const scenario = scenarioById(start.mapId, start.scenarioId);
  if (scenario === undefined) {
    // mcpStartFromEnv already checked this; reaching here is a programming error.
    throw new Error(`unknown scenario ${start.scenarioId} on map ${start.mapId}`);
  }
  return toWarehouseState(buildWorld(start.mapId, seed), scenario, seed);
}

export interface IgorMcpOptions {
  /** Map and scenario to start from (default `fulfilment` / `night-pick`). */
  start?: McpStart;
  /** Overrides the start state entirely (tests use the classic fixture). */
  initialState?: (seed: number) => WarehouseState;
}

/**
 * IGOR as an MCP server: get_state, propose_plan, verify_plan, replay. Nothing here can execute
 * a plan, because an MCP-connected agent is itself an untrusted proposer.
 */
export function createIgorMcpServer(options: IgorMcpOptions = {}): McpServer {
  const start = options.start ?? { mapId: DEFAULT_MCP_MAP, scenarioId: DEFAULT_MCP_SCENARIO };
  const initial = options.initialState ?? ((seed: number) => mcpInitialState(start, seed));
  return createMcpServer(igorDomain, {
    name: 'igor',
    initialState: () => initial(MCP_SEED),
    seed: MCP_SEED,
  });
}
