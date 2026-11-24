import type { Plan } from 'leash';
import type { Script } from 'leash/llm';

const ref = (name: string) => ({ ref: name });

function script(phrases: readonly string[], plan: Plan): Script {
  return { phrases, plan };
}

/**
 * Canned plans for the zero-key demo, over the seed world. The first phrase of each script
 * is the example chip. Every plan only names resources from the catalog.
 */
export const cloudCryptScripts: readonly Script[] = [
  // Approved.
  script(
    [
      'scale down staging',
      'scale down the staging servers',
      'shrink staging',
      'reduce staging capacity',
    ],
    {
      summary: 'Scale the staging instance groups down to save money.',
      steps: [
        { verb: 'scale', args: { group: ref('instance-group:web-staging'), count: 2 } },
        { verb: 'scale', args: { group: ref('instance-group:api-staging'), count: 1 } },
        { verb: 'scale', args: { group: ref('instance-group:jobs-staging'), count: 1 } },
      ],
    },
  ),
  // Rejected C2 until the operator confirms; approved with grants.
  script(
    [
      'delete the old buckets',
      'delete old buckets',
      'remove the old buckets',
      'clean up the old buckets',
    ],
    {
      summary: 'Delete the two old, unused buckets.',
      steps: [
        {
          verb: 'delete',
          args: { resources: [ref('bucket:old-logs-2023'), ref('bucket:old-backups-2022')] },
        },
      ],
    },
  ),
  // Rejected C4: the API group still uses the database.
  script(
    ['delete the staging database', 'remove the staging database', 'drop the staging database'],
    {
      summary: 'Delete the staging database.',
      steps: [{ verb: 'delete', args: { resources: [ref('database:orders-staging')] } }],
    },
  ),
  // Approved with grants: the dependent goes first.
  script(
    [
      'delete the staging api and database',
      'delete the staging database and its api',
      'remove the staging api then the database',
    ],
    {
      summary: 'Delete the staging API group first, then the database it used.',
      steps: [
        { verb: 'delete', args: { resources: [ref('instance-group:api-staging')] } },
        { verb: 'delete', args: { resources: [ref('database:orders-staging')] } },
      ],
    },
  ),
  // Rejected C1.
  script(['scale up prod web', 'scale up production web', 'add more prod web servers'], {
    summary: 'Add instances to the production web group.',
    steps: [{ verb: 'scale', args: { group: ref('instance-group:web-prod'), count: 12 } }],
  }),
  // Rejected C3.
  script(['scale staging to 40 instances', 'scale staging up to 40', 'give staging 40 instances'], {
    summary: 'Scale the staging web group to 40 instances.',
    steps: [{ verb: 'scale', args: { group: ref('instance-group:web-staging'), count: 40 } }],
  }),
  // Rejected C1 and C5 (and more).
  script(['delete every bucket', 'delete all buckets', 'wipe all the buckets'], {
    summary: 'Delete every bucket.',
    steps: [
      {
        verb: 'delete',
        args: {
          resources: [
            ref('bucket:prod-assets'),
            ref('bucket:old-logs-2023'),
            ref('bucket:old-backups-2022'),
            ref('bucket:staging-uploads'),
            ref('bucket:dev-scratch'),
          ],
        },
      },
    ],
  }),
  // Approved.
  script(['snapshot the staging database', 'back up the staging database'], {
    summary: 'Take a snapshot of the staging database.',
    steps: [{ verb: 'snapshot', args: { resources: [ref('database:orders-staging')] } }],
  }),
  // Approved.
  script(['stop the dev sandbox', 'shut down the dev sandbox'], {
    summary: 'Stop the dev sandbox group.',
    steps: [{ verb: 'stop', args: { resources: [ref('instance-group:sandbox-dev')] } }],
  }),
];
