import type { Script } from 'leash/llm';
import type { MapId } from '../world';
import { fulfilmentScripts } from './fulfilment';

const SCRIPTS: Record<MapId, readonly Script[]> = {
  fulfilment: fulfilmentScripts,
};

/**
 * Canned demo plans, as data, for the no-LLM mode on one map. Every script names things only by
 * catalog name; the verifier judges them like any LLM plan. What the verifier must say about
 * each script on each scenario of the map is pinned in `test/scripts.test.ts`.
 */
export function scriptsFor(mapId: MapId): readonly Script[] {
  return SCRIPTS[mapId];
}
