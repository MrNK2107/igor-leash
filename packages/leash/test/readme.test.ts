import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runReadmeExample } from './fixtures/readmeExample';

const here = dirname(fileURLToPath(import.meta.url));
const norm = (s: string) => s.replaceAll('\r\n', '\n').trim();

describe('packages/leash/README.md rule-test example (pbt task 8)', () => {
  it('compiles and passes (the example is a real, running test)', () => {
    expect(() => runReadmeExample()).not.toThrow();
  });

  it('is the same code as the README block', () => {
    const sample = norm(readFileSync(join(here, 'fixtures', 'readmeExample.ts'), 'utf8'));
    const marked = /\/\/ <readme>\n([\s\S]*?)\n\s*\/\/ <\/readme>/.exec(sample);
    expect(marked).not.toBeNull();
    const code = (marked?.[1] ?? '')
      .split('\n')
      .map((l) => l.slice(2))
      .join('\n');

    const readme = norm(readFileSync(join(here, '..', 'README.md'), 'utf8'));
    const block = /```ts\n([\s\S]*?)\n```/.exec(readme);
    expect(block?.[1]).toBe(code);
    expect(readme).toContain('## How to write a rule test');
  });
});
