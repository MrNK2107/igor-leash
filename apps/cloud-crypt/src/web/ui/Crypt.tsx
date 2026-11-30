import { useMemo } from 'react';
import { monthlyCostOf } from '../../domain/cost';
import { ENVS, resourceId, type Resource } from '../../domain/types';
import { cardTags, touchedBy } from '../annotate';
import { useCrypt } from '../context';
import { plural, usd } from '../format';
import { BudgetMeter, StatTile } from './BudgetMeter';
import { Tombstone } from './Tombstone';

const NO_TAGS: readonly never[] = [];

function Summary() {
  const resources = useCrypt((s) => s.world.resources);
  const live = resources.filter((r) => r.status !== 'deleted');
  const stopped = live.filter((r) => r.status === 'stopped').length;
  const deleted = resources.length - live.length;
  return (
    <>
      <StatTile
        value={String(live.length)}
        label="live resources"
        sub={`${live.length - stopped} running, ${stopped} stopped`}
      />
      <StatTile
        value={String(deleted)}
        label="deleted"
        sub={deleted === 0 ? 'none yet' : 'kept as ghosts'}
      />
    </>
  );
}

function EnvSection(props: {
  env: (typeof ENVS)[number];
  resources: readonly Resource[];
  tags: ReturnType<typeof cardTags>;
  touched: ReadonlyMap<string, number>;
}) {
  const { env, resources } = props;
  const live = resources.filter((r) => r.status !== 'deleted').length;
  const month = resources.reduce((sum, r) => sum + monthlyCostOf(r), 0);
  const headingId = `env-${env}`;
  return (
    <section className="env-section" aria-labelledby={headingId}>
      <h3 className="env-heading" id={headingId}>
        <span className="env-name">{env.toUpperCase()}</span>
        <span className="env-meta">{plural(live, 'live resource')}</span>
        <span className="env-meta">
          <span className="mono">{usd(month)}</span> / month
        </span>
      </h3>
      <ul className="grid" aria-label={`${env} resources`}>
        {resources.map((r) => {
          const id = resourceId(r);
          return (
            <Tombstone
              key={id}
              resource={r}
              tags={props.tags.get(id) ?? NO_TAGS}
              changedByStep={props.touched.get(id)}
            />
          );
        })}
      </ul>
    </section>
  );
}

/** The infrastructure, grouped by environment. Cards keep their slot when a resource is deleted. */
export function Crypt() {
  const resources = useCrypt((s) => s.world.resources);
  const verdict = useCrypt((s) => s.verdict);
  const grants = useCrypt((s) => s.grants);

  const tags = useMemo(
    () =>
      verdict?.kind === 'rejected'
        ? cardTags(verdict.violations, new Set(resources.map(resourceId)), grants)
        : new Map<string, never[]>(),
    [verdict, resources, grants],
  );
  const touched = useMemo(
    () => (verdict?.kind === 'approved' ? touchedBy(verdict.ops) : new Map<string, number>()),
    [verdict],
  );

  return (
    <div className="crypt">
      <div className="tiles">
        <BudgetMeter />
        <Summary />
      </div>
      {ENVS.map((env) => (
        <EnvSection
          key={env}
          env={env}
          resources={resources.filter((r) => r.env === env)}
          tags={tags}
          touched={touched}
        />
      ))}
    </div>
  );
}
