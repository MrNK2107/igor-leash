import type { Rule } from 'leash';
import type { Tick, WarehouseState } from '../types';
import { s1 } from './s1';
import { s2 } from './s2';
import { s3 } from './s3';
import { s4 } from './s4';
import { s5 } from './s5';
import { s6 } from './s6';
import { s7 } from './s7';
import { s8 } from './s8';
import { s9 } from './s9';

export { s1, s2, s3, s4, s5, s6, s7, s8, s9 };

/** S1-S9 in order. See `.kiro/steering/safety-rules.md`. */
export const igorRules: readonly Rule<WarehouseState, Tick>[] = [
  s1,
  s2,
  s3,
  s4,
  s5,
  s6,
  s7,
  s8,
  s9,
];
