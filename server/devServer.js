import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import chatHandler from '../api/chat.js';
import healthHandler from '../api/health.js';
import loginHandler from '../api/auth/login.js';
import logoutHandler from '../api/auth/logout.js';
import registerHandler from '../api/auth/register.js';
import sessionHandler from '../api/auth/session.js';
import { loadEnvOnce } from './config.js';
import { sendError } from './http.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const API_ROUTES = new Map([
  ['/api/health', healthHandler],
  ['/api/chat', chatHandler],
  ['/api/auth/session', sessionHandler],
  ['/api/auth/login', loginHandler],
  ['/api/auth/register', registerHandler],
  ['/api/auth/logout', logoutHandler],
]);

export function createAppServer({ serveDist = false, distDir = path.resolve(process.cwd(), 'dist') } = {}) {
  return http.createServer(async (req, res) => {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendError(res, 400, 'Invalid request URL.', 'BAD_REQUEST');
      return;
    }
    const pathname = reqUrl.pathname;

    const handler = API_ROUTES.get(pathname);
    if (handler) {
      try {
        await handler(req, res);
      } catch {
        if (!res.headersSent && !res.writableEnded) {
          sendError(res, 500, 'Unexpected server error.', 'INTERNAL_ERROR');
        }
      }
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendError(res, 404, `API route ${pathname} not found.`, 'NOT_FOUND');
      return;
    }

    if (!serveDist) {
      sendError(res, 404, 'Not found.', 'NOT_FOUND');
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      sendError(res, 400, 'Malformed request path.', 'BAD_REQUEST');
      return;
    }

    const safeRelPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const candidatePath = path.resolve(distDir, safeRelPath);
    const indexPath = path.resolve(distDir, 'index.html');

    let targetFile = indexPath;
    if (
      candidatePath.startsWith(distDir + path.sep) &&
      fs.existsSync(candidatePath) &&
      fs.statSync(candidatePath).isFile()
    ) {
      targetFile = candidatePath;
    } else if (!fs.existsSync(indexPath)) {
      sendError(res, 404, 'Build output not found. Run npm run build first.', 'DIST_NOT_FOUND');
      return;
    }

    const ext = path.extname(targetFile).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (targetFile.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    fs.createReadStream(targetFile).pipe(res);
  });
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  loadEnvOnce();
  const serveDist = process.argv.includes('--serve-dist');
  const port = Number(process.env.PORT || (serveDist ? 3000 : process.env.API_PORT || 3001));
  const host = serveDist ? '0.0.0.0' : '127.0.0.1';

  const server = createAppServer({ serveDist });
  server.listen(port, host, () => {
    console.log(
      `[SHANKARGPT] ${serveDist ? 'Server' : 'API server'} listening at http://${host}:${port}`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
