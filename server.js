/**
 * OrbitCalc static server.
 *
 * Serves the single-page app and three.js from node_modules, all from one
 * origin and one port (which is what the preview needs). It is deliberately
 * tiny and dependency-free: Node's built-in http and fs only.
 *
 * Security posture:
 *  - A strict Content-Security-Policy with no 'unsafe-inline' / 'unsafe-eval'.
 *  - nosniff, no-referrer, frame-ancestors 'none', and a restrictive
 *    Permissions-Policy.
 *  - Path-traversal safe: every request is resolved inside its allowed root.
 *  - A file-extension allowlist, so nothing stray is served.
 *  - GET/HEAD only; anything else gets 405.
 *
 * It exports `createAppServer()` so tests can bind it to an ephemeral port;
 * it only starts listening when run directly.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()'
};

/** Routes: a URL prefix mapped to the directory it is served from. */
const ROUTES = [
  { prefix: '/vendor/three/', dir: resolve(ROOT, 'node_modules', 'three') },
  { prefix: '/src/', dir: resolve(ROOT, 'src') }
];

function send(res, status, body, headers = {}) {
  const headersWithSecurity = { ...SECURITY_HEADERS, ...headers };
  res.writeHead(status, headersWithSecurity);
  res.end(body);
}

/**
 * Resolve a request path inside `dir`, refusing anything that escapes it.
 * Returns the absolute file path, or null if it would traverse out.
 */
function resolveInside(dir, requestPath) {
  if (requestPath.includes('\0')) return null;
  const full = resolve(dir, `.${requestPath}`);
  if (full !== dir && !full.startsWith(dir + sep)) return null;
  return full;
}

async function serveFile(res, filePath, method) {
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext];
  if (!contentType) {
    return send(res, 404, 'Not found\n', { 'Content-Type': 'text/plain; charset=utf-8' });
  }

  let data;
  try {
    data = await readFile(filePath);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'EISDIR' || err.code === 'ENOTDIR') {
      return send(res, 404, 'Not found\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    throw err;
  }

  const headers = {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-cache'
  };
  res.writeHead(200, { ...SECURITY_HEADERS, ...headers });
  if (method === 'HEAD') {
    res.end();
  } else {
    res.end(data);
  }
}

export function createAppServer() {
  return createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      return send(res, 400, 'Bad request\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return send(res, 405, 'Method not allowed\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'Bad request\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    if (pathname.includes('\0')) {
      return send(res, 400, 'Bad request\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    // The app shell and favicon live at the project root.
    if (pathname === '/' || pathname === '/index.html') {
      return serveFile(res, resolve(ROOT, 'index.html'), req.method);
    }
    if (pathname === '/favicon.svg') {
      return serveFile(res, resolve(ROOT, 'favicon.svg'), req.method);
    }
    if (pathname === '/robots.txt') {
      return send(res, 200, 'User-agent: *\nDisallow:\n', {
        'Content-Type': 'text/plain; charset=utf-8'
      });
    }

    // Namespaced static assets.
    for (const route of ROUTES) {
      if (pathname.startsWith(route.prefix)) {
        const relative = pathname.slice(route.prefix.length - 1); // keep the leading '/'
        const filePath = resolveInside(route.dir, relative);
        if (!filePath) {
          return send(res, 403, 'Forbidden\n', { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        return serveFile(res, filePath, req.method);
      }
    }

    return send(res, 404, 'Not found\n', { 'Content-Type': 'text/plain; charset=utf-8' });
  });
}

const invokedDirectly =
  process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (invokedDirectly) {
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    // eslint-disable-next-line no-console
    console.log(`OrbitCalc serving on http://0.0.0.0:${port}`);
  });
  server.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.error(`Server error: ${err.message}`);
    process.exitCode = 1;
  });
}

export default createAppServer;