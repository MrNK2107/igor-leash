import type { MapSpec } from '../layout';
import type { MapId } from '../types';
import { FULFILMENT } from './fulfilment';

export const MAP_SPECS: Record<MapId, MapSpec> = {
  fulfilment: FULFILMENT,
};
