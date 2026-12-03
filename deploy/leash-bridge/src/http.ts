import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Bridge, Reply } from './bridge';
import type { Secret } from './secret';

export const MAX_BODY_BYTES = 32 * 1024;

/** Local dev and preview origins of the console (igor-ros2 requirement 3.2). */
export const ALLOWED_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

export interface HttpOptions {
  bridge: Bridge;
  key: Secret;
  log: (line: string) => void;
  origins?: readonly string[];
}

class BodyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? '0');
    if (declared > MAX_BODY_BYTES) {
      reject(new BodyError(413, 'The request body is larger than 32 KB.'));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES && !failed) {
        failed = true;
        reject(new BodyError(413, 'The request body is larger than 32 KB.'));
      }
      if (!failed) chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') return resolve(undefined);
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new BodyError(400, 'The request body is not valid JSON.'));
      }
    });
    req.on('error', () => reject(new BodyError(400, 'The request could not be read.')));
  });
}

/**
 * The bridge's HTTP API, bound to 127.0.0.1 only: `GET /health`, `GET /state`, `POST /plan`,
 * `POST /estop`, `POST /reset`. JSON bodies up to 32 KB, validated by the bridge with zod; CORS
 * for the local console origins only. Every response is scrubbed of the key as a last line of
 * defence (nothing should ever contain it).
 */
export function createHttpServer(opts: HttpOptions): Server {
  const origins = opts.origins ?? ALLOWED_ORIGINS;

  const send = (res: ServerResponse, origin: string | undefined, reply: Reply) => {
    let text = JSON.stringify(reply.body);
    if (opts.key.occursIn(text)) {
      opts.log('a response contained the key; it was scrubbed');
      text = opts.key.scrub(text);
    }
    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    };
    if (origin !== undefined && origins.includes(origin)) {
      headers['access-control-allow-origin'] = origin;
      headers['vary'] = 'Origin';
    }
    res.writeHead(reply.status, headers);
    res.end(text);
  };

  return createServer((req, res) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const path = (req.url ?? '/').split('?')[0];
    const method = req.method ?? 'GET';
    if (origin !== undefined && !origins.includes(origin)) {
      send(res, undefined, {
        status: 403,
        body: { status: 'refused', reason: 'Origin not allowed.' },
      });
      return;
    }
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': origin ?? '',
        'access-control-allow-methods': 'GET, POST',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '600',
        vary: 'Origin',
      });
      res.end();
      return;
    }
    const route = `${method} ${path}`;
    if (route === 'GET /health')
      return send(res, origin, { status: 200, body: opts.bridge.health() });
    if (route === 'GET /state')
      return send(res, origin, { status: 200, body: opts.bridge.state() });
    if (method === 'POST' && (path === '/plan' || path === '/estop' || path === '/reset')) {
      const type = req.headers['content-type'] ?? '';
      if (!type.startsWith('application/json')) {
        req.resume();
        return send(res, origin, {
          status: 415,
          body: { status: 'refused', reason: 'Send JSON (content-type: application/json).' },
        });
      }
      readBody(req)
        .then(async (body) => {
          if (path === '/plan') return opts.bridge.submit(body);
          if (path === '/estop') return opts.bridge.estop(body);
          return opts.bridge.reset(body);
        })
        .then(
          (reply) => send(res, origin, reply),
          (e: unknown) => {
            const status = e instanceof BodyError ? e.status : 500;
            const reason =
              e instanceof BodyError ? e.message : 'The bridge failed on this request.';
            if (!(e instanceof BodyError)) opts.log(`internal error on ${route}`);
            send(res, origin, { status, body: { status: 'refused', reason } });
          },
        );
      return;
    }
    send(res, origin, { status: 404, body: { status: 'refused', reason: 'Not found.' } });
  });
}

/** Listen on 127.0.0.1 only. */
export function listenLocal(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr !== null ? addr.port : port);
    });
  });
}
