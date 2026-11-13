import { err, ok, type Plan } from '../core/index';
import { userTextOf } from './prompt';
import type { LlmAdapter } from './types';

/** Canned answers, as data: any of `phrases` selects `plan`. Supplied by each app. */
export interface Script {
  phrases: readonly string[];
  plan: Plan;
}

/** Lowercase, punctuation to spaces, whitespace collapsed. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokens(text: string): Set<string> {
  const n = normalize(text);
  return new Set(n === '' ? [] : n.split(' '));
}

/** A phrase matches only if every one of its words is in the input and the input has little else. */
const MIN_PRECISION = 0.5;

/**
 * Best script for `text`, or undefined. A phrase matches when all its tokens appear in the
 * input (so "2" vs "1" never match) and at least half of the input's tokens belong to the
 * phrase. Ties go to the higher precision, then to script order.
 */
export function matchScript(scripts: readonly Script[], text: string): Script | undefined {
  const input = tokens(text);
  if (input.size === 0) return undefined;
  let best: { script: Script; precision: number } | undefined;
  for (const script of scripts) {
    for (const phrase of script.phrases) {
      const p = tokens(phrase);
      if (p.size === 0) continue;
      let common = 0;
      for (const t of p) if (input.has(t)) common++;
      if (common !== p.size) continue;
      const precision = common / input.size;
      if (precision < MIN_PRECISION) continue;
      if (best === undefined || precision > best.precision) best = { script, precision };
    }
  }
  return best?.script;
}

const MAX_LISTED_EXAMPLES = 10;

/** No network, no key, fully deterministic. */
export function createScriptedAdapter(scripts: readonly Script[]): LlmAdapter {
  return {
    name: 'scripted',
    complete(req) {
      const script = matchScript(scripts, userTextOf(req.user));
      if (script === undefined) {
        const examples = scripts
          .flatMap((s) => (s.phrases[0] === undefined ? [] : [`"${s.phrases[0]}"`]))
          .slice(0, MAX_LISTED_EXAMPLES);
        return Promise.resolve(
          err({
            kind: 'bad_output' as const,
            message:
              examples.length > 0
                ? `Demo mode understands these phrases: ${examples.join(', ')}.`
                : 'Demo mode has no example phrases.',
          }),
        );
      }
      return Promise.resolve(
        ok({ text: JSON.stringify(script.plan), costUsd: 0, mode: 'scripted' as const }),
      );
    },
  };
}
