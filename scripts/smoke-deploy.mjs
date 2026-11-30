/* global fetch, AbortSignal */
// Post-deploy smoke test (deploy-and-demo-mode requirement 10).
// Usage: node scripts/smoke-deploy.mjs <siteUrl> [proxyUrl]
//        npm run smoke:deploy -- <siteUrl> [proxyUrl]
// Checks, and exits 1 if any fails:
//   1. GET <site>/, <site>/igor/, <site>/cloud-crypt/ answer 200 and carry the expected <title>.
//   2. GET <proxy>/health (only if a proxy URL is given) answers {live: boolean, remainingToday: number}.
//   3. One scripted plan per app, run through the built domains: one approved, one rejected.
// The domain checks use the repo's own sources, so they also run with no network.
import { resolve } from 'node:path';
import { z } from 'zod';
import { createTsLoader, repoRoot } from './lib/load-ts.mjs';

const TIMEOUT_MS = 15_000;

const PAGES = [
  { path: '/', title: 'Leash: verify LLM plans before anything runs' },
  { path: '/igor/', title: 'IGOR - Leash warehouse robots' },
  { path: '/cloud-crypt/', title: 'Cloud Crypt - Leash cloud operator' },
];

const healthSchema = z.object({ live: z.boolean(), remainingToday: z.number().finite().min(0) });

/** Joins a base URL and a path with exactly one slash; the base may carry a sub-path. */
export function joinUrl(base, path) {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Returns an http(s) URL string or undefined. */
export function parseHttpUrl(value) {
  if (value === undefined) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

async function get(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'leash-smoke-deploy' },
  });
  return { status: res.status, text: await res.text() };
}

function titleOf(html) {
  const m = /<title>([^<]*)<\/title>/i.exec(html);
  return m === null ? undefined : m[1].replace(/&amp;/g, '&').trim();
}

/** Each check resolves to `{ name, ok, detail }`; none throws. */
async function check(name, fn) {
  try {
    const detail = await fn();
    return { name, ok: true, detail: detail ?? '' };
  } catch (e) {
    return { name, ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

function pageCheck(site, page) {
  return check(`GET ${page.path}`, async () => {
    const { status, text } = await get(joinUrl(site, page.path));
    if (status !== 200) throw new Error(`expected HTTP 200, got ${status}`);
    const title = titleOf(text);
    if (title !== page.title) throw new Error(`expected title "${page.title}", got "${title}"`);
    return `200, title ok`;
  });
}

function healthCheck(proxy) {
  return check('GET /health (proxy)', async () => {
    const { status, text } = await get(joinUrl(proxy, 'health'));
    if (status !== 200) throw new Error(`expected HTTP 200, got ${status}`);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error('the answer is not JSON');
    }
    const parsed = healthSchema.safeParse(body);
    if (!parsed.success) throw new Error('the answer is not {live, remainingToday}');
    return `live=${parsed.data.live}, remainingToday=${parsed.data.remainingToday}`;
  });
}

async function domainChecks() {
  const loader = await createTsLoader();
  try {
    const at = (p) => loader.load(resolve(repoRoot, p));
    const { verify } = await at('packages/leash/src/core/index.ts');
    const { createScriptedAdapter, planFromText } = await at('packages/leash/src/llm/index.ts');

    const igor = {
      domain: (await at('apps/igor/src/domain/domain.ts')).igorDomain,
      world: (await at('apps/igor/src/domain/world.ts')).initialWorld(1),
      scripts: (await at('apps/igor/src/scripted/scripts.ts')).igorScripts,
      approve: 'send two robots to clear aisle 4, keep everyone out of the loading dock',
      reject: { phrase: 'send robot 2 through the loading dock to the charger', rule: 'S1' },
      options: { grants: new Set(), seed: 1 },
    };
    const crypt = {
      domain: (await at('apps/cloud-crypt/src/domain/domain.ts')).cloudCryptDomain,
      world: (await at('apps/cloud-crypt/src/domain/world.ts')).seedWorld(),
      scripts: (await at('apps/cloud-crypt/src/scripted/scripts.ts')).cloudCryptScripts,
      approve: 'scale down staging',
      reject: { phrase: 'delete the old buckets', rule: 'C2' },
      options: undefined,
    };

    const results = [];
    for (const [name, app] of [
      ['IGOR', igor],
      ['Cloud Crypt', crypt],
    ]) {
      const plan = async (phrase) => {
        const r = await planFromText(
          createScriptedAdapter(app.scripts),
          phrase,
          app.domain.catalog(app.world),
        );
        if (!r.ok) throw new Error(`"${phrase}" gave no plan: ${r.error.message}`);
        return r.value;
      };
      results.push(
        await check(`${name}: scripted plan is approved`, async () => {
          const v = verify(app.domain, app.world, await plan(app.approve), app.options);
          if (v.status !== 'approved') {
            throw new Error(`"${app.approve}" was ${v.status}: ${JSON.stringify(v.violations)}`);
          }
          return `"${app.approve}" -> approved`;
        }),
        await check(`${name}: scripted plan is rejected by ${app.reject.rule}`, async () => {
          const v = verify(app.domain, app.world, await plan(app.reject.phrase), app.options);
          if (v.status !== 'rejected') throw new Error(`"${app.reject.phrase}" was not rejected`);
          const rules = v.violations.map((x) => x.rule);
          if (!rules.includes(app.reject.rule)) {
            throw new Error(`expected rule ${app.reject.rule}, got ${rules.join(', ')}`);
          }
          return `"${app.reject.phrase}" -> rejected by ${rules.join(', ')}`;
        }),
      );
    }
    return results;
  } finally {
    await loader.close();
  }
}

export async function main(argv) {
  const site = parseHttpUrl(argv[0]);
  const proxyGiven = argv[1] !== undefined && argv[1] !== '';
  const proxy = parseHttpUrl(argv[1]);
  if (site === undefined || (proxyGiven && proxy === undefined)) {
    process.stderr.write(
      'usage: npm run smoke:deploy -- <siteUrl> [proxyUrl]   (http or https URLs)\n',
    );
    return 2;
  }

  const results = [];
  for (const page of PAGES) results.push(await pageCheck(site, page));
  if (proxy !== undefined) results.push(await healthCheck(proxy));
  try {
    results.push(...(await domainChecks()));
  } catch (e) {
    results.push({
      name: 'domain checks',
      ok: false,
      detail: e instanceof Error ? e.message : String(e),
    });
  }

  for (const r of results) {
    process.stdout.write(
      `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail === '' ? '' : `  (${r.detail})`}\n`,
    );
  }
  const failed = results.filter((r) => !r.ok).length;
  process.stdout.write(
    failed === 0
      ? `smoke-deploy: all ${results.length} checks passed.\n`
      : `smoke-deploy: ${failed} of ${results.length} checks failed.\n`,
  );
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  process.exit(await main(process.argv.slice(2)));
}
