// Tiny static file server for local checks of dist/site (screenshots, smoke tests).
// Applies the site's own `_headers` file the way Cloudflare Pages does (first-match-wins is NOT
// used: every matching block adds its headers, later blocks override earlier ones), and serves
// 404.html for unknown paths. Not for production.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/** Parses Cloudflare `_headers` text into `[{ pattern: RegExp, headers: [name, value][] }]`. */
export function parseHeaders(text) {
  const rules = [];
  let current;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      const source = raw
        .trim()
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      current = { pattern: new RegExp(`^${source}$`), headers: [] };
      rules.push(current);
    } else if (current !== undefined) {
      const i = raw.indexOf(':');
      if (i > 0) current.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    }
  }
  return rules;
}

export function headersFor(rules, pathname) {
  const out = {};
  for (const rule of rules) {
    if (rule.pattern.test(pathname)) for (const [k, v] of rule.headers) out[k] = v;
  }
  return out;
}

/** Starts the server on `port` (0 = any free port). Resolves `{ url, close }`. */
export async function serveDir(dir, { port = 0, host = '127.0.0.1' } = {}) {
  const root = resolve(dir);
  const headerFile = join(root, '_headers');
  const rules = existsSync(headerFile) ? parseHeaders(readFileSync(headerFile, 'utf8')) : [];
  const server = createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    let file = normalize(join(root, pathname));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { location: `${pathname}/` }).end();
        return;
      }
      file = join(file, 'index.html');
    }
    const found = existsSync(file) && statSync(file).isFile();
    const target = found ? file : join(root, '404.html');
    const status = found ? 200 : 404;
    if (!existsSync(target)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(status, {
      'content-type': TYPES[extname(target)] ?? 'application/octet-stream',
      ...headersFor(rules, pathname),
    });
    res.end(req.method === 'HEAD' ? undefined : readFileSync(target));
  });
  await new Promise((r) => server.listen(port, host, r));
  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  return {
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((r) => server.close(r)),
  };
}
