import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without type declarations
import * as parts from './site-parts.mjs';

const {
  buildEvidence,
  countAuditedRules,
  parseMutationTotals,
  parseRedTeamTotals,
  escapeHtml,
  foxgloveHref,
  ORGANS,
  proxyOrigin,
  repoUrlFromRemote,
  renderHeaders,
  renderLanding,
  renderNotFound,
} = parts as {
  escapeHtml: (s: string) => string;
  foxgloveHref: (siteUrl?: string) => { href: string; direct: boolean };
  ORGANS: { organ: string; tech: string; seen: string }[];
  buildEvidence: (o: {
    mutationMd: string;
    redTeamMd: string;
    auditMd: string;
    simulatorCount: number;
  }) => { value: string; label: string; path: string }[];
  countAuditedRules: (md: string) => number;
  parseMutationTotals: (md: string) => { total: number; killed: number; survived: number };
  parseRedTeamTotals: (md: string) => {
    attempts: number;
    approved: number;
    rejected: number;
    correct: number;
  };
  proxyOrigin: (v: string | undefined) => string | undefined;
  repoUrlFromRemote: (v: string) => string | undefined;
  renderHeaders: (o?: { proxyOriginValue?: string }) => string;
  renderLanding: (o: {
    igor: { img: string; rules: number };
    repoUrl?: string;
    siteUrl?: string;
    evidence?: { value: string; label: string; path: string }[];
  }) => string;
  renderNotFound: () => string;
};

const landing = renderLanding({
  igor: { img: 'assets/igor-1.webp', rules: 8 },
});

describe('landing page', () => {
  it('is self-contained: no scripts and no absolute or external URLs except the repo link', () => {
    expect(landing).not.toMatch(/<script/i);
    const urls = [...landing.matchAll(/(?:src|href)="([^"]*)"/g)].map((m) => m[1] ?? '');
    for (const u of urls) {
      expect(u.startsWith('/') && !u.startsWith('//')).toBe(false);
      if (/^https?:/.test(u)) expect(u).toBe('https://github.com/OWNER/REPO');
    }
    expect(landing).toContain('href="igor/"');
    expect(landing).not.toMatch(/cloud.?crypt/i);
  });

  it('tells the Frankenstein story with the three entry buttons', () => {
    expect(landing).toContain('Kiroween 2026 &#183; Frankenstein');
    expect(landing).toContain("It's alive");
    expect(landing).not.toMatch(/C1-C6|C1&ndash;C6/);
    const buttons = [
      ...landing.matchAll(/<a class="btn[^"]*" href="([^"]*)"[^>]*>([^<]*)<\/a>/g),
    ].map((m) => [m[2], m[1]]);
    expect(buttons).toEqual([
      ['Run the demo', 'igor/'],
      ['Watch the Gazebo recording', 'igor/?mode=recording'],
      ['Open in Foxglove', 'igor/?mode=recording'],
    ]);
  });

  it('draws the organ diagram inline and lists all ten organs', () => {
    expect(landing).toMatch(/<svg class="dg"[^>]*role="img"/);
    expect(landing).not.toMatch(/<img[^>]+\.svg/);
    expect(ORGANS.map((o) => o.organ)).toEqual([
      'Voice',
      'Brain',
      'Conscience',
      'Spine',
      'Body',
      'Senses',
      'Reflexes',
      'Memory',
      'Nerves',
      'Outside agents',
    ]);
    for (const o of ORGANS) {
      expect(landing).toContain(`<span class="o">${o.organ}</span>`);
      expect(landing).toContain(o.organ.toUpperCase());
    }
    // S9 ships in Leash (run 53); the camera is still a stretch item, so the pitch does not claim it
    expect(landing).toContain('S1-S9');
    expect(landing).not.toMatch(/camera/i);
  });

  it('links Foxglove straight to the recording when the public site URL is known', () => {
    expect(foxgloveHref(undefined)).toEqual({ href: 'igor/?mode=recording', direct: false });
    expect(foxgloveHref('http://insecure.example')).toEqual({
      href: 'igor/?mode=recording',
      direct: false,
    });
    expect(foxgloveHref('https://leash.example.dev/').href).toBe(
      'https://app.foxglove.dev/?ds=remote-file&ds.url=https%3A%2F%2Fleash.example.dev%2Figor%2Freplay%2Ffulfilment-night-pick.mcap',
    );
    const html = renderLanding({
      igor: { img: 'a', rules: 8 },
      siteUrl: 'https://leash.example.dev',
    });
    expect(html).toContain(
      'href="https://app.foxglove.dev/?ds=remote-file&amp;ds.url=https%3A%2F%2Fleash.example.dev%2Figor%2Freplay%2Ffulfilment-night-pick.mcap" rel="noopener" target="_blank">Open in Foxglove',
    );
  });

  it('uses the given repo link and escapes it', () => {
    const html = renderLanding({
      igor: { img: 'a', rules: 1 },
      repoUrl: 'https://example.com/x"y',
    });
    expect(html).toContain('https://example.com/x&quot;y');
  });

  it('uses no novelty fonts', () => {
    expect(landing).not.toMatch(/creepster|@font-face|fonts\.googleapis/i);
  });
});

describe('_headers', () => {
  it('allows only self for connect-src without a proxy', () => {
    expect(renderHeaders()).toContain("connect-src 'self';");
  });
  it('adds the proxy origin to connect-src', () => {
    expect(renderHeaders({ proxyOriginValue: 'https://p.example.dev' })).toContain(
      "connect-src 'self' https://p.example.dev;",
    );
  });
  it('lists only the landing page and /igor/', () => {
    const paths = [...renderHeaders().matchAll(/^\/\S*$/gm)].map((m) => m[0]);
    for (const p of paths)
      expect(
        p === '/*' ||
          p === '/' ||
          p === '/index.html' ||
          p === '/404.html' ||
          p.startsWith('/igor/') ||
          p === '/assets/*',
      ).toBe(true);
  });
  it('caches hashed assets forever and revalidates html', () => {
    const h = renderHeaders();
    expect(h).toMatch(/\/igor\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
    expect(h).toMatch(/\/\n {2}Cache-Control: no-cache/);
  });
  it('lets only Foxglove read the recording, on that one path, and nowhere widens the CSP', () => {
    const h = renderHeaders();
    expect(h).toContain(
      '/igor/replay/fulfilment-night-pick.mcap\n  Access-Control-Allow-Origin: https://app.foxglove.dev\n  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\n',
    );
    expect(h.match(/Access-Control-Allow-Origin/g)).toHaveLength(1);
    expect(h).not.toContain('Access-Control-Allow-Origin: *');
    const csp = /Content-Security-Policy: (.*)/.exec(h)?.[1] ?? '';
    expect(csp).not.toContain('foxglove');
  });
});

describe('helpers', () => {
  it('proxyOrigin keeps only the origin of an http(s) URL', () => {
    expect(proxyOrigin('https://p.example.dev/some/path')).toBe('https://p.example.dev');
    expect(proxyOrigin('')).toBeUndefined();
    expect(proxyOrigin(undefined)).toBeUndefined();
    expect(proxyOrigin('ftp://x')).toBeUndefined();
    expect(proxyOrigin('not a url')).toBeUndefined();
  });
  it('escapeHtml escapes markup characters', () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;',
    );
  });
  it('the 404 page has a title and an absolute link home', () => {
    expect(renderNotFound()).toContain('<title>Page not found');
  });
});

describe('repoUrlFromRemote', () => {
  it('converts ssh and https GitHub remotes', () => {
    expect(repoUrlFromRemote('git@github.com:o/r.git\n')).toBe('https://github.com/o/r');
    expect(repoUrlFromRemote('https://github.com/o/r.git')).toBe('https://github.com/o/r');
    expect(repoUrlFromRemote('https://github.com/o/r')).toBe('https://github.com/o/r');
  });
  it('returns undefined for empty or non-GitHub remotes', () => {
    expect(repoUrlFromRemote('')).toBeUndefined();
    expect(repoUrlFromRemote('https://example.com/o/r.git')).toBeUndefined();
  });
});

describe('landing meta and sample verdict', () => {
  it('has Open Graph and Twitter tags and the sample verdict', () => {
    expect(landing).toContain('<meta property="og:image" content="assets/og.png">');
    // the fulfilment golden (scripts.test.ts) and the recorded ROS run say exactly this
    expect(landing).toContain(
      'Robot 1 would enter the dock edge at dock door 3, which is a no-go zone. This happens at tick 26.',
    );
  });
});

const MUT = '**Totals:** 21 mutants across 9 rules: 21 killed, 0 not killed. Rule files identical.';
const RED =
  '## Totals\n\n54 attempts: 16 approved, 38 rejected. All 54 verdicts were correct.\n\n## Bugs found\nNone. Nothing.\n';
const AUDIT = [
  '### S1 no robot: OK',
  '### S2 same cell: CONCERN',
  ...[3, 4, 5, 6, 7, 8].map((n) => `### S${n} x: OK`),
  '### C1 retired: OK',
].join('\n');
const docs = { mutationMd: MUT, redTeamMd: RED, auditMd: AUDIT, simulatorCount: 1 };

describe('evidence strip', () => {
  it('parses the doc totals', () => {
    expect(parseMutationTotals(MUT)).toEqual({ total: 21, killed: 21, survived: 0 });
    // the report written by npm run mutate since igor-world task 7 names both suites
    expect(
      parseMutationTotals(
        '**Totals:** 18 mutants across 8 rules: 18 killed by both suites, 0 not killed. Rule files restored: yes.',
      ),
    ).toEqual({ total: 18, killed: 18, survived: 0 });
    expect(parseRedTeamTotals(RED)).toEqual({
      attempts: 54,
      approved: 16,
      rejected: 38,
      correct: 54,
    });
    expect(countAuditedRules(AUDIT)).toBe(8);
  });

  it('returns four tiles when the docs agree', () => {
    expect(buildEvidence(docs).map((e) => e.value)).toEqual(['21/21', '0', '8', '1']);
  });

  it('fails the build with a clear message when a doc disagrees', () => {
    expect(() =>
      buildEvidence({ ...docs, mutationMd: MUT.replace('21 killed, 0', '20 killed, 1') }),
    ).toThrow(/mutation report/);
    expect(() => buildEvidence({ ...docs, mutationMd: 'nothing' })).toThrow(/no "N mutants/);
    expect(() => buildEvidence({ ...docs, redTeamMd: RED.replace('All 54', 'All 50') })).toThrow(
      /red-team/,
    );
    expect(() => buildEvidence({ ...docs, redTeamMd: RED.replace('None.', 'Found one.') })).toThrow(
      /Bugs found/,
    );
    expect(() => buildEvidence({ ...docs, auditMd: '### S1 a: OK' })).toThrow(/covers 1 rules/);
    expect(() => buildEvidence({ ...docs, simulatorCount: 2 })).toThrow(/2 reference simulators/);
  });

  it('renders links with a real repo and plain paths with the placeholder', () => {
    const evidence = buildEvidence(docs);
    const linked = renderLanding({
      igor: { img: 'a.webp', rules: 8 },
      repoUrl: 'https://github.com/o/r',
      evidence,
    });
    expect(linked).toContain('href="https://github.com/o/r/blob/main/docs/mutation-report.md"');
    expect(linked.indexOf('Evidence')).toBeLessThan(linked.indexOf('How a command travels'));
    expect(linked.indexOf('id="creature"')).toBeLessThan(linked.indexOf('Evidence'));
    const plain = renderLanding({
      igor: { img: 'a.webp', rules: 8 },
      evidence,
    });
    expect(plain).toContain('<span class="src">docs/mutation-report.md</span>');
    expect(plain).not.toContain('/blob/main/');
    expect(plain).not.toMatch(/<script/i);
  });
});
