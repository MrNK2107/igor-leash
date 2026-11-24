import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(appDir, 'src');
const domainDir = join(srcDir, 'domain');

const isTest = (f: string) => /\.test\.ts$/.test(f);
const toPosix = (p: string) => p.split(sep).join('/');

function listTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return listTs(p);
    return p.endsWith('.ts') || p.endsWith('.tsx') ? [p] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

function importsOf(source: string): string[] {
  const re =
    /(?:^|[\s;])(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]|(?:^|[\s;])import\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  return [...stripComments(source).matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '');
}

const FORBIDDEN_APIS: [string, RegExp][] = [
  ['Date.now', /\bDate\s*\.\s*now\b/],
  ['new Date()', /\bnew\s+Date\s*\(\s*\)/],
  ['Math.random', /\bMath\s*\.\s*random\b/],
  ['crypto', /\bcrypto\b/],
  ['performance', /\bperformance\b/],
  ['DOM globals', /\b(window|document|navigator|localStorage|sessionStorage)\b/],
  ['Node globals', /\b(process|Buffer|require|__dirname|__filename)\b/],
  ['timers/fetch', /\b(setTimeout|setInterval|fetch)\s*\(/],
];

/** Problems in one non-test file under src/domain. `file` is its absolute path. */
function domainProblems(file: string, source: string): string[] {
  const problems: string[] = [];
  for (const spec of importsOf(source)) {
    if (spec === 'leash' || spec === 'zod') continue;
    if (spec.startsWith('.')) {
      const target = resolve(dirname(file), spec);
      if (target !== domainDir && !target.startsWith(domainDir + sep)) {
        problems.push(`relative import "${spec}" leaves src/domain`);
      }
      continue;
    }
    problems.push(`forbidden import "${spec}"`);
  }
  const code = stripComments(source);
  for (const [name, re] of FORBIDDEN_APIS)
    if (re.test(code)) problems.push(`forbidden API ${name}`);
  return problems;
}

describe('src/domain purity (spec task 11)', () => {
  const files = listTs(domainDir).filter((f) => !isTest(f));

  it('scans the real domain files (guards against scanning nothing)', () => {
    const names = files.map((f) => toPosix(relative(domainDir, f)));
    expect(names).toEqual(
      expect.arrayContaining([
        'types.ts',
        'world.ts',
        'apply.ts',
        'cost.ts',
        'catalog.ts',
        'compile.ts',
        'confirm.ts',
        'domain.ts',
        'rules/c1.ts',
        'rules/c6.ts',
      ]),
    );
  });

  it('imports only leash, zod and its own files, and uses no clock, randomness, DOM or Node API', () => {
    const problems = files.flatMap((f) =>
      domainProblems(f, readFileSync(f, 'utf8')).map(
        (p) => `${toPosix(relative(appDir, f))}: ${p}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it('the scanner itself flags violations', () => {
    const probe = join(domainDir, 'x.ts');
    expect(domainProblems(probe, `import fs from 'node:fs';`)).toContain(
      'forbidden import "node:fs"',
    );
    expect(domainProblems(probe, `import { x } from 'leash/llm';`)).toContain(
      'forbidden import "leash/llm"',
    );
    expect(domainProblems(probe, `import { x } from '../scripted/scripts';`)).toHaveLength(1);
    expect(domainProblems(probe, `const t = Date.now();`)).toContain('forbidden API Date.now');
    expect(domainProblems(probe, `// Date.now()\nexport const a = 1;`)).toEqual([]);
  });
});

describe('app independence', () => {
  const all = listTs(appDir).filter((f) => !f.includes(`${sep}node_modules${sep}`));

  it('no file in apps/cloud-crypt imports from apps/igor (or any other app)', () => {
    const offenders = all.flatMap((f) =>
      importsOf(readFileSync(f, 'utf8'))
        .filter((spec) => /(^|\/)(igor|apps)(\/|$)/.test(spec) || /^igor(\/|$)/.test(spec))
        .map((spec) => `${toPosix(relative(appDir, f))}: ${spec}`),
    );
    expect(offenders).toEqual([]);
  });

  it('only leash subpaths are imported, never skeleton internals', () => {
    const bad = all.flatMap((f) =>
      importsOf(readFileSync(f, 'utf8'))
        .filter((spec) => /packages\/leash|leash\/src/.test(spec))
        .map((spec) => `${toPosix(relative(appDir, f))}: ${spec}`),
    );
    expect(bad).toEqual([]);
  });

  it('src/domain never imports web, pbt or mcp (checked through resolved specifiers)', () => {
    const bad = listTs(domainDir)
      .filter((f) => !isTest(f))
      .flatMap((f) => importsOf(readFileSync(f, 'utf8')).filter((s) => /web|pbt|mcp|llm/.test(s)));
    expect(bad).toEqual([]);
  });
});
