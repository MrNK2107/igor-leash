import type { Plan } from 'leash';

type PlanStep = Plan['steps'][number];
type ArgValue = PlanStep['args'][string];

/** Names inside a ref or list of refs; numbers and strings are returned as text. */
function names(v: ArgValue | undefined): string[] {
  if (v === undefined) return [];
  if (Array.isArray(v)) return v.map((r: { ref: string }) => r.ref);
  if (typeof v === 'object') return [(v as { ref: string }).ref];
  return [String(v)];
}

const mono = (n: string): string => `\`${n}\``;

function list(items: readonly string[]): string {
  const m = items.map(mono);
  if (m.length <= 1) return m.join('');
  if (m.length === 2) return `${m[0]} and ${m[1]}`;
  return `${m.slice(0, -1).join(', ')} and ${m[m.length - 1]}`;
}

/** Raw fallback for verbs this file does not know: "clear aisle (aisle: aisle-4; robots: 2)". */
function raw(step: PlanStep): string {
  const args = Object.entries(step.args)
    .map(([k, v]) => `${k}: ${names(v).join(', ')}`)
    .join('; ');
  return `${step.verb.replace(/_/g, ' ')}${args === '' ? '' : ` (${args})`}`;
}

/**
 * One plan step as a plain sentence. Names are wrapped in backticks; the verdict panel shows
 * them in mono. Display only (web layer): the verifier never sees this text.
 */
export function describeStep(step: PlanStep): string {
  const robots = names(step.args['robots']);
  switch (step.verb) {
    case 'clear_aisle': {
      const aisle = names(step.args['aisle'])[0];
      const n = Number(robots[0]);
      if (aisle === undefined || !Number.isInteger(n) || n < 1) return raw(step);
      return `Clear ${mono(aisle)} with ${n} robot${n === 1 ? '' : 's'}`;
    }
    case 'avoid': {
      const zones = names(step.args['zones']);
      return zones.length === 0 ? raw(step) : `Keep out of ${list(zones)}`;
    }
    case 'move_robots': {
      const to = names(step.args['to'])[0];
      if (to === undefined || robots.length === 0) return raw(step);
      return `Send ${list(robots)} to ${mono(to)}`;
    }
    case 'charge':
      return robots.length === 0 ? raw(step) : `Charge ${list(robots)}`;
    default:
      return raw(step);
  }
}

/** Splits a described step into text and mono segments (odd indexes are names). */
export function stepParts(text: string): string[] {
  return text.split('`');
}
