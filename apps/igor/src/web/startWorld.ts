import { toWarehouseState } from '../domain/fromWorld';
import type { WarehouseState } from '../domain/types';
import { applyEvents, buildWorld, scenarioById, type ScenarioWorld } from '../world';
import type { WorldChoice } from './url';

export interface LoadedWorld {
  /** The generated world after the scenario's events (`applyEvents`), for the scene. */
  generated: ScenarioWorld;
  /** Its projection, the state Leash plans and checks on. */
  state: WarehouseState;
}

/**
 * The generated world of a map, scenario and seed, and the warehouse state it projects to.
 * `choice` comes from `parseWorldUrl`, which already checked that the scenario exists.
 */
export function loadWorld(choice: WorldChoice): LoadedWorld {
  const scenario = scenarioById(choice.mapId, choice.scenarioId);
  if (scenario === undefined) {
    throw new Error(`unknown scenario ${choice.scenarioId} on map ${choice.mapId}`);
  }
  const world = buildWorld(choice.mapId, choice.seed);
  return {
    generated: applyEvents(world, scenario),
    state: toWarehouseState(world, scenario, choice.seed),
  };
}
