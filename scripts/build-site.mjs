// Builds the whole static site into dist/site:
//   /                landing page (one self-contained HTML file)
//   /igor/           apps/igor build
//   /cloud-crypt/    apps/cloud-crypt build
//   /assets/         landing screenshots (content-hashed names)
//   /_headers        Cloudflare Pages headers (CSP, cache)
//   /404.html
// Every link is relative, so the same folder works at a domain root (Cloudflare Pages) and under
// a sub-path (GitHub Pages mirror).
// Usage: node scripts/build-site.mjs [--skip-build]
// Env:   VITE_PROXY_URL  proxy base URL baked into the apps and allowed by the CSP (optional)
//        REPO_URL        link for the landing footer (default: git remote get-url origin, else a placeholder)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PLACEHOLDER_REPO_URL,
  buildEvidence,
  proxyOrigin,
  repoUrlFromRemote,
  renderHeaders,
  renderLanding,
  renderNotFound,
} from './lib/site-parts.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(repoRoot, 'dist', 'site');
const skipBuild = process.argv.includes('--skip-build');
const SHOT_LIMIT_BYTES = 150 * 1024;

const SHOTS = {
  igor: 'docs/igor-rejected.png',
  cloudCrypt: 'docs/cloud-crypt-rejected-c2.png',
};

function fail(message) {
  process.stderr.write(`build-site: ${message}\n`);
  process.exit(1);
}

function buildApp(workspace) {
  process.stdout.write(`build-site: building ${workspace}\n`);
  // One command string (not an args array) with `shell: true`, so `npm` resolves on Windows too.
  // `workspace` is one of two fixed literals below.
  const r = spawnSync(`npm run build -w ${workspace}`, {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
    shell: true,
    env: process.env,
  });
  if (r.status !== 0) fail(`${workspace} failed to build.`);
}

function countRules(app, prefix) {
  const dir = join(repoRoot, 'apps', app, 'src', 'domain', 'rules');
  const re = new RegExp(`^${prefix}\\d+\\.ts$`, 'i');
  return readdirSync(dir).filter((f) => re.test(f)).length;
}

/** Copies a screenshot to assets/ under a content-hashed name; compresses with sharp only if installed. */
async function publishShot(sourceRel, name) {
  let data = readFileSync(join(repoRoot, sourceRel));
  let ext = 'png';
  try {
    const { default: sharp } = await import('sharp');
    for (const quality of [82, 70, 58, 46]) {
      const webp = await sharp(data).webp({ quality }).toBuffer();
      data = webp;
      ext = 'webp';
      if (webp.length <= SHOT_LIMIT_BYTES) break;
    }
  } catch {
    // sharp is not installed: ship the PNG as it is.
  }
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 10);
  const file = `${name}-${hash}.${ext}`;
  mkdirSync(join(outDir, 'assets'), { recursive: true });
  writeFileSync(join(outDir, 'assets', file), data);
  if (data.length > SHOT_LIMIT_BYTES) {
    process.stdout.write(
      `build-site: note: ${file} is ${(data.length / 1024).toFixed(0)} kB (install sharp to compress).\n`,
    );
  }
  return `assets/${file}`;
}

/** assets/og.png (1200x630, < 200 kB): docs/landing.png cropped to the hero. Skipped without sharp. */
async function publishOgImage() {
  const src = join(repoRoot, 'docs', 'landing.png');
  if (!existsSync(src)) return;
  try {
    const { default: sharp } = await import('sharp');
    const png = await sharp(src)
      .extract({ left: 120, top: 0, width: 1200, height: 630 })
      .png({ palette: true, quality: 80, compressionLevel: 9 })
      .toBuffer();
    mkdirSync(join(outDir, 'assets'), { recursive: true });
    writeFileSync(join(outDir, 'assets', 'og.png'), png);
    if (png.length > 200 * 1024) fail('og.png is over 200 kB.');
  } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  }
}

function totalSize(dir) {
  let bytes = 0;
  let files = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    bytes += statSync(join(entry.parentPath, entry.name)).size;
    files++;
  }
  return { bytes, files };
}

if (!skipBuild) {
  buildApp('apps/igor');
  buildApp('apps/cloud-crypt');
}
for (const app of ['igor', 'cloud-crypt']) {
  if (!existsSync(join(repoRoot, 'apps', app, 'dist', 'index.html'))) {
    fail(`apps/${app}/dist/index.html is missing. Run without --skip-build.`);
  }
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
cpSync(join(repoRoot, 'apps', 'igor', 'dist'), join(outDir, 'igor'), { recursive: true });
cpSync(join(repoRoot, 'apps', 'cloud-crypt', 'dist'), join(outDir, 'cloud-crypt'), {
  recursive: true,
});

await publishOgImage();
const igorImg = await publishShot(SHOTS.igor, 'igor');
const cloudCryptImg = await publishShot(SHOTS.cloudCrypt, 'cloud-crypt');

let repoUrl = process.env['REPO_URL']?.trim() || undefined;
if (repoUrl === undefined) {
  const r = spawnSync('git remote get-url origin', {
    cwd: repoRoot,
    shell: true,
    encoding: 'utf8',
  });
  if (r.status === 0) repoUrl = repoUrlFromRemote(r.stdout);
}
if (repoUrl === undefined) {
  process.stdout.write(
    `build-site: warning: REPO_URL is not set and there is no usable git remote; the landing footer links to ${PLACEHOLDER_REPO_URL}.\n`,
  );
}
const rawProxy = process.env['VITE_PROXY_URL'];
const origin = proxyOrigin(rawProxy);
if (rawProxy !== undefined && rawProxy.trim() !== '' && origin === undefined) {
  process.stdout.write(
    'build-site: warning: VITE_PROXY_URL is not an http(s) URL; ignored for the CSP.\n',
  );
}

writeFileSync(
  join(outDir, 'index.html'),
  renderLanding({
    igor: { img: igorImg, rules: countRules('igor', 's') },
    cloudCrypt: { img: cloudCryptImg, rules: countRules('cloud-crypt', 'c') },
    repoUrl,
    evidence: buildEvidence({
      mutationMd: readFileSync(join(repoRoot, 'docs', 'mutation-report.md'), 'utf8'),
      redTeamMd: readFileSync(join(repoRoot, 'docs', 'kiro-mcp-session.md'), 'utf8'),
      auditMd: readFileSync(join(repoRoot, 'docs', 'rule-audit.md'), 'utf8'),
      simulatorCount: ['igor', 'cloud-crypt'].filter((a) =>
        existsSync(join(repoRoot, 'apps', a, 'test', 'reference-apply.ts')),
      ).length,
    }),
  }),
);
writeFileSync(join(outDir, '404.html'), renderNotFound());
writeFileSync(join(outDir, '_headers'), renderHeaders({ proxyOriginValue: origin }));
// GitHub Pages: do not run Jekyll over the output.
writeFileSync(join(outDir, '.nojekyll'), '');

const { bytes, files } = totalSize(outDir);
const landing = statSync(join(outDir, 'index.html')).size;
process.stdout.write(
  `build-site: wrote ${relative(repoRoot, outDir)}: ${files} files, ${(bytes / 1024).toFixed(0)} kB total, landing ${(landing / 1024).toFixed(1)} kB, live proxy: ${origin ?? 'none (scripted only)'}\n`,
);
