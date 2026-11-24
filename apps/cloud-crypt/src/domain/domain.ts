import type { Domain } from 'leash';
import { apply } from './apply';
import { catalog } from './catalog';
import { compile } from './compile';
import { describeOp } from './names';
import { cloudCryptRules } from './rules/index';
import { opSchema, stateSchema, type CloudState, type Op } from './types';

export const cloudCryptDomain: Domain<CloudState, Op> = {
  id: 'cloud-crypt',
  stateSchema,
  actionSchema: opSchema,
  rules: cloudCryptRules,
  catalog,
  compile: (plan, state) => compile(plan, state),
  apply,
  describeAction: describeOp,
};
