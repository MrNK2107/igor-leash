import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DOMAIN_DIR = fileURLToPath(new URL('../src/domain', import.meta.url));

const FORBIDDEN_CALLS = [
  /\bMath\s*\.\s*random\b/,
  /\bDate\s*\.\s*now\b/,
  /\bnew\s+Date\s*\(\s*\)/,
  /\bperformance\s*\.\s*now\b/,
  /\bcrypto\s*\.\s*(randomUUID|getRandomValues)\b/,
];
const FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'process',
  'Buffer',
  'require',
  '__dirname',
  '__filename',
  'fetch',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'XMLHttpRequest',
];
const ALLOWED_IMPORT = /^(leash|zod|\.{1,2}(\/.*)?)$/;

/** Replace comments and string/template contents with spaces, keeping import specifiers apart. */
function stripCommentsAndStrings(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`/g, "''");
}

/** What is wrong with a source file of the pure domain, in words. Empty when it is clean. */
export function findImpurities(src: string): string[] {
  const problems: string[] = [];
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1] ?? '';
    if (!ALLOWED_IMPORT.test(spec)) problems.push(`imports "${spec}"`);
    if (/(^|\/)web(\/|$)/.test(spec)) problems.push(`imports web code "${spec}"`);
  }
  const code = stripCommentsAndStrings(src);
  for (const re of FORBIDDEN_CALLS) {
    const hit = re.exec(code);
    if (hit !== null) problems.push(`uses ${hit[0].replace(/\s+/g, '')}`);
  }
  for (const name of FORBIDDEN_GLOBALS) {
    // A bare global, not a property access or a declaration of our own field.
    if (new RegExp(`(?<![.\\w$])${name}(?![\\w$])(?!\\s*:)`).test(code)) {
      problems.push(`uses the global ${name}`);
    }
  }
  return problems;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

describe('purity of apps/igor/src/domain', () => {
  const files = sourceFiles(DOMAIN_DIR);

  it('finds the domain files', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('every domain file imports only leash, zod and its own files, and uses no impure API', () => {
    const bad = files
      .map((f) => ({ f, problems: findImpurities(readFileSync(f, 'utf8')) }))
      .filter((x) => x.problems.length > 0);
    expect(bad).toEqual([]);
  });

  describe('the checker itself', () => {
    const ok =
      "import { z } from 'zod';\nimport type { Rule } from 'leash';\nexport const x = 1;\n";
    it('passes clean code, including words in comments and strings', () => {
      expect(findImpurities(ok)).toEqual([]);
      expect(
        findImpurities(
          ok + "// Math.random() and window are fine in a comment\nconst s = 'process';\n",
        ),
      ).toEqual([]);
      expect(
        findImpurities(ok + "import { a } from './geometry';\nimport { b } from '../types';\n"),
      ).toEqual([]);
    });
    it('fails on randomness and clocks', () => {
      expect(findImpurities(ok + 'const r = Math.random();')).not.toEqual([]);
      expect(findImpurities(ok + 'const t = Date.now();')).not.toEqual([]);
      expect(findImpurities(ok + 'const t = new Date();')).not.toEqual([]);
    });
    it('fails on DOM and Node APIs', () => {
      expect(findImpurities(ok + 'const w = window.innerWidth;')).not.toEqual([]);
      expect(findImpurities(ok + 'const e = process.env.X;')).not.toEqual([]);
      expect(findImpurities(ok + "import { readFileSync } from 'node:fs';")).not.toEqual([]);
      expect(findImpurities(ok + 'await fetch(url);')).not.toEqual([]);
    });
    it('fails on imports from outside leash, zod and the domain', () => {
      expect(findImpurities(ok + "import * as fc from 'fast-check';")).not.toEqual([]);
      expect(findImpurities(ok + "import { createMcpServer } from 'leash/mcp';")).not.toEqual([]);
      expect(findImpurities(ok + "import { ui } from '../web/ui';")).not.toEqual([]);
    });
  });
});
