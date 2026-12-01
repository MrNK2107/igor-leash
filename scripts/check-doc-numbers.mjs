// Fails when README.md and ABOUT.md disagree on the passing test count or the property test count.
// With a vitest JSON report path (`--reporter=json --outputFile=<file>`), the README total is also
// compared with the report. No file given: only README and ABOUT are compared.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const num = (s) => Number(s.replaceAll(',', ''));

/** README "Evidence" rows: "| Unit and component tests | 906 passing, plus 3 documented ..." */
export function parseReadme(text) {
  const unit = /\|\s*Unit and component tests\s*\|\s*([\d,]+) passing(?:, plus ([\d,]+))?/.exec(
    text,
  );
  const prop = /\|\s*Property tests[^|]*\|\s*([\d,]+) passing/.exec(text);
  return {
    passing: unit ? num(unit[1]) : undefined,
    knownGaps: unit?.[2] ? num(unit[2]) : 0,
    property: prop ? num(prop[1]) : undefined,
  };
}

/** ABOUT.md sentence: "906 unit and component tests passing ... 86 property tests passing". */
export function parseAbout(text) {
  const unit = /([\d,]+) unit and component tests passing/.exec(text);
  const prop = /([\d,]+) property tests passing/.exec(text);
  return {
    passing: unit ? num(unit[1]) : undefined,
    property: prop ? num(prop[1]) : undefined,
  };
}

/** Vitest JSON reporter output. Expected-fail (`it.fails`) markers count as passed there. */
export function parseVitestJson(text) {
  const j = JSON.parse(text);
  return { passed: j.numPassedTests, failed: j.numFailedTests };
}

/** Returns a list of plain-English problems; empty means consistent. */
export function compare(readme, about, report) {
  const problems = [];
  for (const [where, v] of [
    ['README unit tests', readme.passing],
    ['README property tests', readme.property],
    ['ABOUT unit tests', about.passing],
    ['ABOUT property tests', about.property],
  ]) {
    if (!Number.isInteger(v)) problems.push(`${where}: count not found.`);
  }
  if (problems.length > 0) return problems;
  if (readme.passing !== about.passing)
    problems.push(`Passing tests: README says ${readme.passing}, ABOUT says ${about.passing}.`);
  if (readme.property !== about.property)
    problems.push(`Property tests: README says ${readme.property}, ABOUT says ${about.property}.`);
  if (report) {
    if (report.failed !== 0) problems.push(`The report has ${report.failed} failing tests.`);
    const total = readme.passing + readme.knownGaps;
    if (report.passed !== total)
      problems.push(
        `Report passed ${report.passed}; README says ${readme.passing} + ${readme.knownGaps} known-gap markers = ${total}.`,
      );
  }
  return problems;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const readme = parseReadme(readFileSync(join(root, 'README.md'), 'utf8'));
  const about = parseAbout(readFileSync(join(root, 'ABOUT.md'), 'utf8'));
  const file = process.argv[2];
  const report = file ? parseVitestJson(readFileSync(file, 'utf8')) : undefined;
  const problems = compare(readme, about, report);
  if (problems.length > 0) {
    for (const p of problems) process.stderr.write(`check-doc-numbers: ${p}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `check-doc-numbers: ok (${readme.passing} tests, ${readme.property} property tests${report ? ', matches report' : ''}).\n`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
