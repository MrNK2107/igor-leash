import type { Rule } from 'leash';
import type { CloudState, Op } from '../types';
import { c1 } from './c1';
import { c2 } from './c2';
import { c3 } from './c3';
import { c4 } from './c4';
import { c5 } from './c5';
import { c6 } from './c6';

export { c1, c2, c3, c4, c5, c6 };
export { MAX_DESTRUCTIVE, MAX_TOUCHED } from './c5';
export { MAX_OPS } from './c6';

export const cloudCryptRules: readonly Rule<CloudState, Op>[] = [c1, c2, c3, c4, c5, c6];
