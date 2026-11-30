import type { CSSProperties } from 'react';
import { monthlyCostOf } from '../../domain/cost';
import { DAYS_PER_MONTH, resourceId, type Resource } from '../../domain/types';
import type { CardTag } from '../annotate';
import { plural, splitTarget, usd } from '../format';
import { KIND_LABEL, KindIcon } from './KindIcon';

export interface TombstoneProps {
  resource: Resource;
  tags: readonly CardTag[];
  /** Index of the plan step that changed this card, when the last plan was applied. */
  changedByStep?: number | undefined;
}

function detailOf(r: Resource): string {
  return r.kind === 'instance-group' ? plural(r.count, 'instance') : `${r.ageDays} days old`;
}

/** One resource. The arched top is the only "tombstone" detail; everything else is plain data. */
export function Tombstone(props: TombstoneProps) {
  const { resource: r, tags, changedByStep } = props;
  const id = resourceId(r);
  const deleted = r.status === 'deleted';
  const flagged = tags.some((t) => t.tone === 'violation');
  const perDay = monthlyCostOf(r) / DAYS_PER_MONTH;
  const classes = ['card', `card-${r.status}`];
  if (flagged) classes.push('card-flagged');
  if (changedByStep !== undefined) classes.push('card-changed');
  const style = { '--step': changedByStep ?? 0 } as CSSProperties;
  return (
    <li className={classes.join(' ')} data-resource={id} style={style}>
      <div className="card-top">
        <span className="card-kind">
          <KindIcon kind={r.kind} />
          {KIND_LABEL[r.kind]}
        </span>
        <span className={`env env-${r.env}`}>{r.env.toUpperCase()}</span>
      </div>
      <code className="card-name">{r.name}</code>
      <div className="card-mid">
        <span className={`state state-${r.status}`}>
          <span className="state-dot" aria-hidden="true" />
          {r.status}
        </span>
        {deleted ? null : <span className="card-detail mono">{detailOf(r)}</span>}
        <span className="card-cost mono">{deleted ? 'no cost' : `${usd(perDay)}/day`}</span>
      </div>
      <div className="card-foot">
        {r.usedBy.length > 0 ? (
          <span className="used-by">
            Used by{' '}
            {r.usedBy.map((u, i) => (
              <span key={u}>
                {i > 0 ? ', ' : ''}
                <code>{splitTarget(u).name}</code>
              </span>
            ))}
          </span>
        ) : (
          <span className="used-by used-by-none">Not used by anything</span>
        )}
        {tags.map((t) => (
          <span key={t.text} className={`tag tag-${t.tone}`}>
            {t.text}
          </span>
        ))}
        {changedByStep !== undefined && !deleted ? (
          <span className="tag tag-changed">step {changedByStep + 1}</span>
        ) : null}
      </div>
    </li>
  );
}
