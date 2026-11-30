import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { checkFrozen, findingDates, hasFindingOnOrAfter } from './check-leash-frozen.mjs';

interface Result {
  status: 'no-tag' | 'unchanged' | 'ok' | 'fail';
  message: string;
}
const check = checkFrozen as (o: {
  repoRoot: string;
  tag?: string;
  logText?: string;
  today: string;
}) => Result;
const dates = findingDates as (t: string) => string[];
const onOrAfter = hasFindingOnOrAfter as (t: string, d: string) => boolean;

describe('LOG.md Finding parsing', () => {
  const log = [
    '# Log',
    '## 2026-11-20 (a)',
    '- Finding: first',
    '## 2026-11-25 (b)',
    '- nothing here',
    '## Undated heading',
    '- Finding: ignored, no date',
    '## 2026-11-30 (c)',
    '  * Finding: indented bullet counts',
  ].join('\n');

  it('collects the dates of sections that hold a Finding line', () => {
    expect(dates(log)).toEqual(['2026-11-20', '2026-11-30']);
  });

  it('compares on or after, inclusive', () => {
    expect(onOrAfter(log, '2026-11-30')).toBe(true);
    expect(onOrAfter(log, '2026-12-01')).toBe(false);
    expect(onOrAfter(log, '2026-11-01')).toBe(true);
    expect(onOrAfter('', '2026-11-01')).toBe(false);
  });
});

describe('checkFrozen against a scratch git repository', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function git(cwd: string, date: string | undefined, ...args: string[]): string {
    const env = {
      ...process.env,
      ...(date === undefined ? {} : { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }),
    };
    return execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.safecrlf=false',
        ...args,
      ],
      { cwd, env, encoding: 'utf8' },
    ).trim();
  }

  function scratch(): string {
    const dir = mkdtempSync(join(tmpdir(), 'leash-frozen-'));
    dirs.push(dir);
    git(dir, undefined, 'init', '-q');
    mkdirSync(join(dir, 'packages/leash/src'), { recursive: true });
    writeFileSync(join(dir, 'packages/leash/src/a.ts'), 'export const a = 1;\n');
    writeFileSync(join(dir, 'LOG.md'), '# Log\n');
    git(dir, '2026-11-22T12:00:00', 'add', '.');
    git(dir, '2026-11-22T12:00:00', 'commit', '-q', '-m', 'v1');
    git(dir, undefined, 'tag', 'leash-v1');
    return dir;
  }

  const edit = (dir: string, text = 'export const a = 2;\n') =>
    writeFileSync(join(dir, 'packages/leash/src/a.ts'), text);
  const commit = (dir: string, date: string) => {
    git(dir, date, 'add', '.');
    git(dir, date, 'commit', '-q', '-m', 'change');
  };
  const writeLog = (dir: string, text: string) => writeFileSync(join(dir, 'LOG.md'), text);

  it('passes when the tag does not exist yet', () => {
    const dir = scratch();
    git(dir, undefined, 'tag', '-d', 'leash-v1');
    expect(check({ repoRoot: dir, today: '2026-11-30' }).status).toBe('no-tag');
  });

  it('passes when the skeleton is unchanged', () => {
    const dir = scratch();
    writeFileSync(join(dir, 'other.txt'), 'unrelated');
    expect(check({ repoRoot: dir, today: '2026-11-30' }).status).toBe('unchanged');
  });

  it('fails on a scratch edit without a Finding', () => {
    const dir = scratch();
    edit(dir);
    const r = check({ repoRoot: dir, today: '2026-11-30' });
    expect(r.status).toBe('fail');
    expect(r.message).toContain('packages/leash/src/a.ts');
  });

  it('passes with a Finding dated today for an uncommitted edit', () => {
    const dir = scratch();
    edit(dir);
    writeLog(dir, '# Log\n## 2026-11-30 (x)\n- Finding: needed a new export\n');
    expect(check({ repoRoot: dir, today: '2026-11-30' }).status).toBe('ok');
  });

  it('fails when the only Finding is older than the change', () => {
    const dir = scratch();
    writeLog(dir, '# Log\n## 2026-11-22 (old)\n- Finding: old news\n');
    edit(dir);
    commit(dir, '2026-11-28T10:00:00');
    expect(check({ repoRoot: dir, today: '2026-12-02' }).status).toBe('fail');
  });

  it('dates a committed change by its commit, not by today', () => {
    const dir = scratch();
    edit(dir);
    writeLog(dir, '# Log\n## 2026-11-28 (x)\n- Finding: same day as the commit\n');
    commit(dir, '2026-11-28T10:00:00');
    expect(check({ repoRoot: dir, today: '2026-12-02' }).status).toBe('ok');
  });

  it('uses the newest change: a later edit needs a later Finding', () => {
    const dir = scratch();
    writeLog(dir, '# Log\n## 2026-11-24 (x)\n- Finding: first change\n');
    edit(dir);
    commit(dir, '2026-11-24T10:00:00');
    edit(dir, 'export const a = 3;\n');
    commit(dir, '2026-11-27T10:00:00');
    expect(check({ repoRoot: dir, today: '2026-12-02' }).status).toBe('fail');
    writeLog(dir, '# Log\n## 2026-11-27 (y)\n- Finding: second change\n');
    expect(check({ repoRoot: dir, today: '2026-12-02' }).status).toBe('ok');
  });

  it('counts new untracked files and deletions as changes', () => {
    const dir = scratch();
    writeFileSync(join(dir, 'packages/leash/src/b.ts'), 'export const b = 1;\n');
    expect(check({ repoRoot: dir, today: '2026-11-30' }).status).toBe('fail');
    rmSync(join(dir, 'packages/leash/src/b.ts'));
    rmSync(join(dir, 'packages/leash/src/a.ts'));
    const r = check({ repoRoot: dir, today: '2026-11-30' });
    expect(r.status).toBe('fail');
    expect(r.message).toContain('a.ts');
  });

  it('is unchanged again after a change is reverted', () => {
    const dir = scratch();
    edit(dir);
    commit(dir, '2026-11-28T10:00:00');
    edit(dir, 'export const a = 1;\n');
    commit(dir, '2026-11-29T10:00:00');
    expect(check({ repoRoot: dir, today: '2026-12-02' }).status).toBe('unchanged');
  });
});
