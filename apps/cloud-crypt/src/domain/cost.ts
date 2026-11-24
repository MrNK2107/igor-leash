import { DAYS_PER_MONTH, type CloudState, type Resource } from './types';

/**
 * Running cost of one resource per month, in whole dollars.
 * A stopped group costs 0; a stopped database costs 20% of its running cost; a deleted
 * resource costs 0. Everything stays an integer: 20% of 30 days is exactly 6 days.
 */
export function monthlyCostOf(r: Resource): number {
  if (r.status === 'deleted') return 0;
  const perDay = r.kind === 'instance-group' ? r.count * r.costPerDay : r.costPerDay;
  if (r.status === 'running') return perDay * DAYS_PER_MONTH;
  return r.kind === 'database' ? perDay * (DAYS_PER_MONTH / 5) : 0;
}

/** Projected monthly cost of the whole world: the sum of running costs times 30. */
export function monthlyCost(state: CloudState): number {
  return state.resources.reduce((sum, r) => sum + monthlyCostOf(r), 0);
}
