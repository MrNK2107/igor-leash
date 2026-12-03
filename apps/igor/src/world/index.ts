/* Public surface of the IGOR world model (pure data, no imports outside this folder). */

export { buildWorld, isMapId } from './buildWorld';
export { canonicalJson, type CanonicalValue } from './canonical';
export { cellKey, rectCells } from './geom';
export { fnv1a32, fnv1a64, hashPayload, worldHash } from './hash';
export { ID_PATTERN, isId, toId } from './names';
export { distancesFrom } from './nav';
export { createRng, type Rng } from './rng';
export { applyEvents, scenarioById, scenariosFor } from './scenarios';
export {
  BAND_EDGES,
  BANDS,
  BRAKE,
  CAMERA,
  FOOTPRINT,
  LIDAR,
  REVERSE_MAX,
  SLOWDOWN_RATIO,
  THETA_LIMIT,
  fieldsFor,
  fieldsHash,
  fieldsPayload,
  stoppingDistance,
  type Band,
  type Poly,
} from './safetyFields';
export { validateWorld } from './validate';
export * from './types';
