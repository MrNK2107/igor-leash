// Fails if packages/leash/src differs from the git tag leash-v1 without a `Finding:` line in
// LOG.md under a dated section on or after the tag date. Usage: node scripts/check-leash-frozen.mjs [tag]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const tag = process.argv[2] ?? 'leash-v1';
const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();

try {
  git('rev-parse', '--verify', `refs/tags/${tag}`);
} catch {
  process.stderr.write(`check-leash-frozen: tag ${tag} does not exist yet; nothing to compare.\n`);
  process.exit(0);
}

const changed = git('diff', '--name-only', tag, '--', 'packages/leash/src');
if (changed === '') {
  process.stdout.write(`packages/leash/src is identical to ${tag}: skeleton unchanged.\n`);
  process.exit(0);
}

const tagDate = git('log', '-1', '--format=%cs', tag);
const log = readFileSync(resolve(repoRoot, 'LOG.md'), 'utf8');
let ok = false;
let date = '';
for (const line of log.split(/\r?\n/)) {
  const heading = /^##\s+(\d{4}-\d{2}-\d{2})/.exec(line);
  if (heading) date = heading[1];
  else if (date >= tagDate && /^\s*-\s+Finding:/.test(line)) ok = true;
}
if (!ok) {
  process.stderr.write(
    `packages/leash/src changed since ${tag} but LOG.md has no "Finding:" line dated ${tagDate} or later.\nChanged files:\n${changed}\n`,
  );
  process.exit(1);
}
process.stdout.write(
  `packages/leash/src changed since ${tag}, and LOG.md has a Finding. Files:\n${changed}\n`,
);
