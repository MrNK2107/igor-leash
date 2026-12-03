import { err, ok, type PlanStep, type Result, type Violation } from 'leash';
import { maxClearRobots } from './catalog';
import type { Aisle, Place, Robot, WarehouseState, Zone } from './types';

export interface MoveRobots {
  verb: 'move_robots';
  step: number;
  robots: Robot[];
  place: Place;
}
export interface ClearAisle {
  verb: 'clear_aisle';
  step: number;
  aisle: Aisle;
  count: number;
}
export interface Charge {
  verb: 'charge';
  step: number;
  robots: Robot[];
}
export interface Avoid {
  verb: 'avoid';
  step: number;
  zones: Zone[];
}
/** A plan step whose every name is bound to a real entity of the warehouse. */
export type BoundStep = MoveRobots | ClearAisle | Charge | Avoid;

export function resolveViolation(step: number, message: string, subject?: string): Violation {
  const v: Violation = { rule: 'resolve', message, step };
  if (subject !== undefined) v.subject = subject;
  return v;
}

function refName(v: unknown): string | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const name = (v as { ref?: unknown }).ref;
  return typeof name === 'string' ? name : undefined;
}

/** One ref or a list of refs; undefined if anything is not a ref. */
function refNames(v: unknown): string[] | undefined {
  const items: unknown[] = Array.isArray(v) ? v : [v];
  const names = items.map(refName);
  return names.every((n): n is string => n !== undefined) ? names : undefined;
}

const KIND_LABEL: Record<string, string> = {
  robot: 'robot',
  aisle: 'aisle',
  zone: 'zone',
  place: 'place',
};

function unknownName(
  step: number,
  entity: string,
  name: string,
  known: readonly string[],
): Violation {
  const label = KIND_LABEL[entity] ?? entity;
  return resolveViolation(
    step,
    `There is no ${label} called "${name}". Known ${label}s: ${known.join(', ')}.`,
    name,
  );
}

function missing(step: number, verb: string, arg: string): Violation[] {
  return [resolveViolation(step, `Step ${step + 1} (${verb}) is missing "${arg}".`, arg)];
}

function bindMany<T>(
  raw: unknown,
  step: number,
  verb: string,
  arg: string,
  entity: string,
  pool: readonly T[],
  nameOf: (t: T) => string,
): Result<T[], Violation[]> {
  if (raw === undefined) return err(missing(step, verb, arg));
  const names = refNames(raw);
  if (names === undefined || names.length === 0) {
    return err([
      resolveViolation(
        step,
        `Step ${step + 1} (${verb}) needs at least one ${entity} in "${arg}".`,
        arg,
      ),
    ]);
  }
  const known = pool.map(nameOf);
  const bad = names.filter((n) => !known.includes(n));
  if (bad.length > 0) return err(bad.map((n) => unknownName(step, entity, n, known)));
  // Each entity once, in warehouse order (so the same request always plans the same way).
  const wanted = new Set(names);
  return ok(pool.filter((t) => wanted.has(nameOf(t))));
}

/** Bind the names of one plan step against `state`. Pure; never plans anything. */
export function bindStep(
  step: PlanStep,
  index: number,
  state: WarehouseState,
): Result<BoundStep, Violation[]> {
  const args = step.args;
  switch (step.verb) {
    case 'move_robots': {
      const robots = bindMany(
        args['robots'],
        index,
        step.verb,
        'robots',
        'robot',
        state.robots,
        (r) => r.id,
      );
      const toName = args['to'] === undefined ? undefined : refName(args['to']);
      const problems: Violation[] = robots.ok ? [] : [...robots.error];
      let place: Place | undefined;
      if (args['to'] === undefined) problems.push(...missing(index, step.verb, 'to'));
      else if (toName === undefined) {
        problems.push(
          resolveViolation(
            index,
            `Step ${index + 1} (move_robots) needs a named place in "to".`,
            'to',
          ),
        );
      } else {
        place = state.places.find((p) => p.name === toName);
        if (place === undefined) {
          problems.push(
            unknownName(
              index,
              'place',
              toName,
              state.places.map((p) => p.name),
            ),
          );
        }
      }
      if (problems.length > 0 || !robots.ok || place === undefined) return err(problems);
      return ok({ verb: 'move_robots', step: index, robots: robots.value, place });
    }
    case 'charge': {
      const robots = bindMany(
        args['robots'],
        index,
        step.verb,
        'robots',
        'robot',
        state.robots,
        (r) => r.id,
      );
      if (!robots.ok) return err(robots.error);
      return ok({ verb: 'charge', step: index, robots: robots.value });
    }
    case 'avoid': {
      const zones = bindMany(
        args['zones'],
        index,
        step.verb,
        'zones',
        'zone',
        state.zones,
        (z) => z.name,
      );
      if (!zones.ok) return err(zones.error);
      return ok({ verb: 'avoid', step: index, zones: zones.value });
    }
    case 'clear_aisle': {
      const problems: Violation[] = [];
      const aisleName = args['aisle'] === undefined ? undefined : refName(args['aisle']);
      let aisle: Aisle | undefined;
      if (args['aisle'] === undefined) problems.push(...missing(index, step.verb, 'aisle'));
      else if (aisleName === undefined) {
        problems.push(
          resolveViolation(index, `Step ${index + 1} (clear_aisle) needs a named aisle.`, 'aisle'),
        );
      } else {
        aisle = state.aisles.find((a) => a.name === aisleName);
        if (aisle === undefined) {
          problems.push(
            unknownName(
              index,
              'aisle',
              aisleName,
              state.aisles.map((a) => a.name),
            ),
          );
        }
      }
      const count = args['robots'];
      let robotCount: number | undefined;
      if (count === undefined) problems.push(...missing(index, step.verb, 'robots'));
      else if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
        problems.push(
          resolveViolation(
            index,
            `Step ${index + 1} (clear_aisle) needs a whole number of robots from 1 to ${state.robots.length}.`,
            'robots',
          ),
        );
      } else if (count > state.robots.length || count > maxClearRobots(state)) {
        problems.push(
          resolveViolation(
            index,
            `You asked for ${count} robots, but only ${state.robots.length} exist.`,
            'robots',
          ),
        );
      } else robotCount = count;
      if (problems.length > 0 || aisle === undefined || robotCount === undefined)
        return err(problems);
      return ok({ verb: 'clear_aisle', step: index, aisle, count: robotCount });
    }
    default:
      return err([resolveViolation(index, `Robots do not know how to "${step.verb}".`, step.verb)]);
  }
}
