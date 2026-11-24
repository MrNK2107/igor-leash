import type { Catalog } from 'leash';
import { monthlyCostOf } from './cost';
import { MAX_SCALE, resourceId, type CloudState, type Resource } from './types';

function summaryOf(r: Resource): string {
  const parts = [
    `${r.kind.replaceAll('-', ' ')} in ${r.env}`,
    `${r.ageDays} days old`,
    `$${monthlyCostOf(r)}/month`,
  ];
  if (r.kind === 'instance-group') parts.push(`${r.count} instance${r.count === 1 ? '' : 's'}`);
  if (r.status !== 'running') parts.push(r.status);
  if (r.usedBy.length > 0) parts.push(`used by ${r.usedBy.join(', ')}`);
  return parts.join(', ');
}

/**
 * What the LLM may name. Resources are `kind:name` so kinds cannot be confused. Deleted
 * resources are left out: they cannot be named, so they cannot be touched again.
 */
export function catalog(state: CloudState): Catalog {
  const live = state.resources.filter((r) => r.status !== 'deleted');
  const entry = (r: Resource) => ({ name: resourceId(r), summary: summaryOf(r) });
  return {
    verbs: {
      scale: {
        description: 'Change the number of instances in a group.',
        args: {
          group: { kind: 'ref', entity: 'group' },
          count: { kind: 'int', min: 1, max: MAX_SCALE },
        },
      },
      stop: {
        description: 'Stop instance groups or databases. Stopped groups cost nothing.',
        args: { resources: { kind: 'ref', entity: 'resource', many: true } },
      },
      start: {
        description: 'Start stopped instance groups or databases.',
        args: { resources: { kind: 'ref', entity: 'resource', many: true } },
      },
      delete: {
        description: 'Delete resources for good. Needs operator confirmation.',
        args: { resources: { kind: 'ref', entity: 'resource', many: true } },
      },
      snapshot: {
        description: 'Take a snapshot (backup) of resources.',
        args: { resources: { kind: 'ref', entity: 'resource', many: true } },
      },
    },
    entities: {
      group: live.filter((r) => r.kind === 'instance-group').map(entry),
      resource: live.map(entry),
    },
  };
}
