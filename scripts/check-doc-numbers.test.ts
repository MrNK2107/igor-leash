import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without type declarations
import * as mod from './check-doc-numbers.mjs';

type Counts = { passing?: number; property?: number; knownGaps?: number };
const { parseReadme, parseAbout, parseVitestJson, compare } = mod as {
  parseReadme: (t: string) => Counts;
  parseAbout: (t: string) => Counts;
  parseVitestJson: (t: string) => { passed: number; failed: number };
  compare: (r: Counts, a: Counts, rep?: { passed: number; failed: number }) => string[];
};

const README = `
| Unit and component tests | 906 passing, plus 3 documented known-gap markers |
| Property tests (fast-check, independent oracle per rule) | 86 passing; more text |
`;
const ABOUT = 'Checks: 906 unit and component tests passing and 86 property tests passing.';

describe('check-doc-numbers', () => {
  it('parses the README rows', () => {
    expect(parseReadme(README)).toEqual({ passing: 906, knownGaps: 3, property: 86 });
  });
  it('parses the ABOUT sentence and thousands separators', () => {
    expect(parseAbout(ABOUT)).toEqual({ passing: 906, property: 86 });
    expect(parseAbout('1,200 unit and component tests passing')).toMatchObject({ passing: 1200 });
  });
  it('reports missing counts', () => {
    expect(compare(parseReadme(''), parseAbout(ABOUT))[0]).toMatch(/README unit tests/);
  });
  it('passes when README and ABOUT agree, with or without a report', () => {
    const r = parseReadme(README);
    const a = parseAbout(ABOUT);
    expect(compare(r, a)).toEqual([]);
    expect(compare(r, a, parseVitestJson('{"numPassedTests":909,"numFailedTests":0}'))).toEqual([]);
  });
  it('fails when README and ABOUT disagree', () => {
    const a = parseAbout('897 unit and component tests passing, 86 property tests passing');
    expect(compare(parseReadme(README), a)).toEqual([
      'Passing tests: README says 906, ABOUT says 897.',
    ]);
    const b = parseAbout('906 unit and component tests passing, 80 property tests passing');
    expect(compare(parseReadme(README), b)[0]).toMatch(/Property tests: README says 86/);
  });
  it('fails when the report disagrees or has failures', () => {
    const r = parseReadme(README);
    const a = parseAbout(ABOUT);
    expect(compare(r, a, { passed: 900, failed: 0 })[0]).toMatch(/Report passed 900/);
    expect(compare(r, a, { passed: 909, failed: 2 })[0]).toMatch(/2 failing/);
  });
});
