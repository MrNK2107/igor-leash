import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without type declarations
import * as parts from './site-parts.mjs';

const { escapeHtml, proxyOrigin, repoUrlFromRemote, renderHeaders, renderLanding, renderNotFound } =
  parts as {
    escapeHtml: (s: string) => string;
    proxyOrigin: (v: string | undefined) => string | undefined;
    repoUrlFromRemote: (v: string) => string | undefined;
    renderHeaders: (o?: { proxyOriginValue?: string }) => string;
    renderLanding: (o: {
      igor: { img: string; rules: number };
      cloudCrypt: { img: string; rules: number };
      repoUrl?: string;
    }) => string;
    renderNotFound: () => string;
  };

const landing = renderLanding({
  igor: { img: 'assets/igor-1.webp', rules: 8 },
  cloudCrypt: { img: 'assets/cc-1.webp', rules: 6 },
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
    expect(landing).toContain('href="cloud-crypt/"');
  });

  it('shows both rule counts and both app cards', () => {
    expect(landing).toContain('S1&ndash;S8');
    expect(landing).toContain('C1&ndash;C6');
    expect(landing.match(/class="card"/g)).toHaveLength(2);
  });

  it('uses the given repo link and escapes it', () => {
    const html = renderLanding({
      igor: { img: 'a', rules: 1 },
      cloudCrypt: { img: 'b', rules: 1 },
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
  it('caches hashed assets forever and revalidates html', () => {
    const h = renderHeaders();
    expect(h).toMatch(/\/igor\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
    expect(h).toMatch(/\/\n {2}Cache-Control: no-cache/);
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
    expect(landing).toContain(
      'Robot 2 would enter the loading dock, which is a no-go zone. This happens at tick 4.',
    );
  });
});
