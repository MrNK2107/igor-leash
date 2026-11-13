import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const llmDir = join(here, '..', 'src', 'llm');

/** Files reachable from `entry` by relative import/export statements. */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:from|import)\s*['"](\.[^'"]*)['"]/g)) {
      visit(resolve(dirname(file), `${m[1]}.ts`));
    }
  };
  visit(entry);
  return seen;
}

describe('leash/llm entry point (llm task 8)', () => {
  const files = readdirSync(llmDir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  it('provider.ts exists but is not reachable from the browser entry', () => {
    expect(files).toContain('provider.ts');
    const names = [...reachable(join(llmDir, 'index.ts'))].map((f) => f.slice(llmDir.length + 1));
    expect(names).toContain('http.ts');
    expect(names).toContain('budget.ts');
    expect(names).not.toContain('provider.ts');
  });

  it('is published only under its own subpath, for deploy/proxy', () => {
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as {
      exports: Record<string, { default: string }>;
    };
    expect(pkg.exports['./llm/provider']?.default).toBe('./src/llm/provider.ts');
    expect(pkg.exports['./llm']?.default).toBe('./src/llm/index.ts');
  });

  it('runtime sources read no clock, randomness, timers or network except through injection', () => {
    const banned =
      /\b(Date\s*\.\s*now|Math\s*\.\s*random|setTimeout\s*\(|setInterval\s*\(|fetch\s*\(|process\s*\.|require\s*\()/;
    for (const f of files) {
      const code = readFileSync(join(llmDir, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      // `timer.setTimeout(` and `fetchFn(` are the injected forms and do not match.
      const hits = code
        .split('\n')
        .filter(
          (l) =>
            banned.test(l) && !/\btimer\.setTimeout\(/.test(l) && !/^\s*setTimeout\(fn:/.test(l),
        );
      expect(hits, f).toEqual([]);
    }
  });
});
