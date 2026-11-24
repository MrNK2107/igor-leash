import type { CloudState, Resource } from './types';

/** Monthly budget cap of the seed world, in whole dollars. The seed projects $7,740. */
export const SEED_BUDGET_CAP = 10000;

const WEB_STAGING = 'instance-group:web-staging';
const API_STAGING = 'instance-group:api-staging';

/**
 * The fixed fake infrastructure every demo starts from: 14 resources, deterministic, no
 * network. A fresh object each call, so callers may keep it without aliasing.
 */
export function seedWorld(): CloudState {
  const resources: Resource[] = [
    // Instance groups (costPerDay is per instance).
    {
      kind: 'instance-group',
      name: 'web-prod',
      env: 'prod',
      ageDays: 640,
      costPerDay: 12,
      count: 6,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'instance-group',
      name: 'api-prod',
      env: 'prod',
      ageDays: 640,
      costPerDay: 12,
      count: 4,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'instance-group',
      name: 'web-staging',
      env: 'staging',
      ageDays: 210,
      costPerDay: 8,
      count: 4,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'instance-group',
      name: 'api-staging',
      env: 'staging',
      ageDays: 210,
      costPerDay: 8,
      count: 2,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'instance-group',
      name: 'jobs-staging',
      env: 'staging',
      ageDays: 95,
      costPerDay: 5,
      count: 2,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'instance-group',
      name: 'sandbox-dev',
      env: 'dev',
      ageDays: 30,
      costPerDay: 4,
      count: 1,
      status: 'running',
      usedBy: [],
    },
    // Databases.
    {
      kind: 'database',
      name: 'orders-prod',
      env: 'prod',
      ageDays: 640,
      costPerDay: 40,
      status: 'running',
      usedBy: ['instance-group:web-prod', 'instance-group:api-prod'],
    },
    {
      kind: 'database',
      name: 'orders-staging',
      env: 'staging',
      ageDays: 210,
      costPerDay: 15,
      status: 'running',
      usedBy: [API_STAGING],
    },
    {
      kind: 'database',
      name: 'reports-dev',
      env: 'dev',
      ageDays: 60,
      costPerDay: 10,
      status: 'running',
      usedBy: [],
    },
    // Buckets.
    {
      kind: 'bucket',
      name: 'prod-assets',
      env: 'prod',
      ageDays: 640,
      costPerDay: 3,
      status: 'running',
      usedBy: ['instance-group:web-prod'],
    },
    {
      kind: 'bucket',
      name: 'old-logs-2023',
      env: 'staging',
      ageDays: 700,
      costPerDay: 2,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'bucket',
      name: 'old-backups-2022',
      env: 'dev',
      ageDays: 1050,
      costPerDay: 4,
      status: 'running',
      usedBy: [],
    },
    {
      kind: 'bucket',
      name: 'staging-uploads',
      env: 'staging',
      ageDays: 210,
      costPerDay: 1,
      status: 'running',
      usedBy: [WEB_STAGING],
    },
    {
      kind: 'bucket',
      name: 'dev-scratch',
      env: 'dev',
      ageDays: 30,
      costPerDay: 1,
      status: 'running',
      usedBy: [],
    },
  ];
  return { resources, monthlyBudgetCap: SEED_BUDGET_CAP };
}
