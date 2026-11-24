import type { Domain } from 'leash';
import { apply, describeTick } from './apply';
import { catalog } from './catalog';
import { compile } from './compile';
import { igorRules } from './rules/index';
import { stateSchema, tickSchema, type Tick, type WarehouseState } from './types';

/** The IGOR warehouse as a Leash domain: everything the skeleton needs, nothing else. */
export const igorDomain: Domain<WarehouseState, Tick> = {
  id: 'igor',
  stateSchema,
  actionSchema: tickSchema,
  rules: igorRules,
  catalog,
  compile,
  apply,
  describeAction: describeTick,
};
