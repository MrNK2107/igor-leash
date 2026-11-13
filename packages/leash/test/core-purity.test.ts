import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const coreDir = join(here, '..', 'src', 'core');

const isTest = (f: string) => /\.test\.ts$/.test(f);

function listSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return listSources(p);
    return p.endsWith('.ts') && !isTest(p) ? [p] : [];
  });
}

/** Remove comments and string/template contents are kept (imports live in strings), comments are not. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

const FORBIDDEN_APIS: [string, RegExp][] = [
  ['Date.now', /\bDate\s*\.\s*now\b/],
  ['new Date()', /\bnew\s+Date\s*\(\s*\)/],
  ['Math.random', /\bMath\s*\.\s*random\b/],
  ['crypto', /\bcrypto\b/],
  ['performance', /\bperformance\b/],
  ['window/document/navigator', /\b(window|document|navigator|localStorage|sessionStorage)\b/],
  ['process/Buffer/require', /\b(process|Buffer|require|__dirname|__filename)\b/],
  ['timers/fetch', /\b(setTimeout|setInterval|fetch)\s*\(/],
];

/** Returns human-readable problems found in one source file's text. */
export function findPurityProblems(source: string): string[] {
  const src = stripComments(source);
  const problems: string[] = [];
  const importRe =
    /(?:^|[\s;])(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]|(?:^|[\s;])import\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of src.matchAll(importRe)) {
    const spec = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
    const relativeInCore = /^\.\//.test(spec) || /^\.\.\/(?!\.\.|llm|pbt|mcp)/.test(spec);
    if (spec !== 'zod' && !relativeInCore) problems.push(`forbidden import "${spec}"`);
  }
  for (const [name, re] of FORBIDDEN_APIS) if (re.test(src)) problems.push(`forbidden API ${name}`);
  return problems;
}

describe('leash/core purity (req 10, DESIGN section 2)', () => {
  const files = listSources(coreDir);

  it('finds the core source files (guards against scanning nothing)', () => {
    const names = files.map((f) => relative(coreDir, f).replaceAll('\\', '/'));
    expect(names).toEqual(
      expect.arrayContaining([
        'verify.ts',
        'plan.ts',
        'rng.ts',
        'domain.ts',
        'result.ts',
        'index.ts',
      ]),
    );
  });

  it('src/core imports only zod and uses no clock, randomness, DOM or Node APIs', () => {
    const problems = files.flatMap((f) =>
      findPurityProblems(readFileSync(f, 'utf8')).map((p) => `${relative(coreDir, f)}: ${p}`),
    );
    expect(problems).toEqual([]);
  });
});

describe('findPurityProblems (the scanner itself catches violations)', () => {
  it('accepts zod and relative imports', () => {
    expect(
      findPurityProblems(
        `import { z } from 'zod';\nimport type { A } from './a';\nexport * from "./b";`,
      ),
    ).toEqual([]);
  });

  it.each([
    [`import fs from 'node:fs';`, 'node:fs'],
    [`import x from 'fast-check';`, 'fast-check'],
    [`import { y } from '../llm/index';`, '../llm/index'],
    [`export { y } from 'leash/mcp';`, 'leash/mcp'],
    [`const m = await import('lodash');`, 'lodash'],
    [`import 'side-effect';`, 'side-effect'],
  ])('flags %s', (src, spec) => {
    expect(findPurityProblems(src)).toContain(`forbidden import "${spec}"`);
  });

  it.each([
    'const t = Date.now();',
    'const d = new Date();',
    'const r = Math.random();',
    'crypto.randomUUID();',
    'const w = window.innerWidth;',
    'process.exit(1);',
    'setTimeout(() => 1, 5);',
  ])('flags %s', (src) => {
    expect(findPurityProblems(src).some((p) => p.startsWith('forbidden API'))).toBe(true);
  });

  it('ignores mentions in comments', () => {
    expect(
      findPurityProblems(`// Date.now() is banned\n/* Math.random() */ export const a = 1;`),
    ).toEqual([]);
  });
});
