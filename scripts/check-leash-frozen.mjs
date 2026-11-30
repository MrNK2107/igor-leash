// Skeleton freeze check (deploy-and-demo-mode requirement 11).
// Fails if packages/leash/src differs from the git tag `leash-v1` and LOG.md has no
// `- Finding:` line in a dated section (`## yyyy-mm-dd ...`) on or after the date of the
// commit that made the change (or today, for uncommitted edits).
// Usage: node scripts/check-leash-frozen.mjs [tag]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = 'packages/leash/src';
const DEFAULT_TAG = 'leash-v1';

/** Dates (yyyy-mm-dd) of the dated sections of LOG.md that contain at least one Finding line. */
export function findingDates(logText) {
  const dates = new Set();
  let date = '';
  for (const line of logText.split(/\r?\n/)) {
    if (/^##(?!#)/.test(line)) {
      date = /^##\s+(\d{4}-\d{2}-\d{2})\b/.exec(line)?.[1] ?? '';
    } else if (date !== '' && /^\s*[-*]\s+Finding:/.test(line)) {
      dates.add(date);
    }
  }
  return [...dates].sort();
}

/** True if some Finding line sits in a section dated `date` or later. ISO dates sort as text. */
export function hasFindingOnOrAfter(logText, date) {
  return findingDates(logText).some((d) => d >= date);
}

function makeGit(repoRoot) {
  return (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

/**
 * Pure of process state: returns `{ status, message }` with status one of
 * `no-tag`, `unchanged`, `ok`, `fail`. `fail` is the only non-passing status.
 */
export function checkFrozen({ repoRoot, tag = DEFAULT_TAG, logText, today }) {
  const git = makeGit(repoRoot);
  try {
    git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`);
  } catch {
    return {
      status: 'no-tag',
      message: `tag ${tag} does not exist (here); nothing to compare. Create it with: git tag ${tag}`,
    };
  }

  const tracked = git('diff', '--name-only', tag, '--', SRC).split('\n').filter(Boolean);
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', SRC)
    .split('\n')
    .filter(Boolean);
  const changed = [...new Set([...tracked, ...untracked])].sort();
  if (changed.length === 0) {
    return { status: 'unchanged', message: `${SRC} is identical to ${tag}: skeleton unchanged.` };
  }

  // The change is dated by its newest commit since the tag, or today if it is not committed yet.
  const lastCommit = git('log', '-1', '--format=%cs', `${tag}..HEAD`, '--', SRC);
  const dirty = git('status', '--porcelain', '--', SRC) !== '';
  const candidates = [dirty ? today : '', lastCommit].filter(Boolean).sort();
  const since = candidates.at(-1) ?? git('log', '-1', '--format=%cs', tag);

  const log = logText ?? readFileSync(resolve(repoRoot, 'LOG.md'), 'utf8');
  const list = changed.map((f) => `  ${f}`).join('\n');
  if (hasFindingOnOrAfter(log, since)) {
    return {
      status: 'ok',
      message: `${SRC} changed since ${tag}, and LOG.md has a Finding dated ${since} or later. Files:\n${list}`,
    };
  }
  return {
    status: 'fail',
    message: `${SRC} changed since ${tag} (latest change ${since}) but LOG.md has no "- Finding:" line in a section dated ${since} or later.\nAdd one under a "## ${since} ..." heading explaining why the skeleton had to change. Files:\n${list}`,
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const tag = process.argv[2] ?? DEFAULT_TAG;
  const today = new Date().toISOString().slice(0, 10);
  let result;
  try {
    result = checkFrozen({ repoRoot, tag, today });
  } catch (e) {
    process.stderr.write(
      `check-leash-frozen: could not run git: ${e instanceof Error ? e.message : e}\n`,
    );
    process.exit(2);
  }
  const out = result.status === 'fail' ? process.stderr : process.stdout;
  out.write(`check-leash-frozen: ${result.message}\n`);
  process.exit(result.status === 'fail' ? 1 : 0);
}
