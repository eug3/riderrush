import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MIN_RUN_MS,
  FirestoreLeaderboardStore,
  LeaderboardError,
  loadFirebaseAppletConfig
} from './lib/leaderboard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, 'public');

const MAX_BODY_BYTES = 8 * 1024;
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_POSTS = 40;
const MIN_RUN_MS = Number.isFinite(Number(process.env.MIN_RUN_SECONDS))
  ? Math.max(0, Number(process.env.MIN_RUN_SECONDS) * 1000)
  : DEFAULT_MIN_RUN_MS;

const firebaseCfg = loadFirebaseAppletConfig();
const leaderboardStore = new FirestoreLeaderboardStore({
  projectId: firebaseCfg?.projectId || process.env.GOOGLE_CLOUD_PROJECT || 'ai-group-431701',
  databaseId: firebaseCfg?.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || 'riderrush-db'
});

const postRateBuckets = new Map();

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkPostRateLimit(ip) {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  let list = postRateBuckets.get(ip);
  if (!list) {
    list = [];
    postRateBuckets.set(ip, list);
  }
  while (list.length > 0 && list[0] < cutoff) {
    list.shift();
  }
  if (list.length >= RATE_MAX_POSTS) {
    return false;
  }
  list.push(now);
  if (postRateBuckets.size > 5000) {
    for (const [key, timestamps] of postRateBuckets.entries()) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1] < cutoff) {
        postRateBuckets.delete(key);
      }
    }
  }
  return true;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new LeaderboardError('请求体过大', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new LeaderboardError('JSON 格式无效', 400));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function resolvePublicPath(urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  const normalized = decoded === '/' ? '/index.html' : decoded;
  const candidate = path.resolve(PUBLIC_DIR, `.${normalized}`);
  if (candidate !== PUBLIC_DIR && !candidate.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    return null;
  }
  return candidate;
}

async function handleApi(req, res, pathname) {
  try {
    if (pathname === '/api/leaderboard' && req.method === 'GET') {
      const board = await leaderboardStore.getLeaderboard();
      sendJson(res, 200, board);
      return;
    }

    if (req.method === 'POST') {
      const ip = getClientIp(req);
      if (!checkPostRateLimit(ip)) {
        sendJson(res, 429, { error: '操作太频繁啦，请稍后再试' });
        return;
      }

      if (pathname === '/api/runs/start') {
        const result = await leaderboardStore.startSession();
        sendJson(res, 201, result);
        return;
      }

      if (pathname === '/api/runs/finish') {
        const body = await readJsonBody(req);
        const result = await leaderboardStore.finishRun(body, { minRunMs: MIN_RUN_MS });
        sendJson(res, 201, result);
        return;
      }

      if (pathname === '/api/runs/claim-name') {
        const body = await readJsonBody(req);
        const result = await leaderboardStore.claimName(body);
        sendJson(res, 200, result);
        return;
      }
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    if (err instanceof LeaderboardError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    console.error('API Error:', pathname, err?.message || err);
    sendJson(res, 500, { error: '排行榜服务暂时开小差，请稍后再试' });
  }
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/healthz') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (reqUrl.pathname.startsWith('/api/')) {
    handleApi(req, res, reqUrl.pathname);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let filePath = resolvePublicPath(reqUrl.pathname);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      if (!path.extname(reqUrl.pathname)) {
        filePath = path.join(PUBLIC_DIR, 'index.html');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheControl =
      ext === '.html' || ext === '.css' || ext === '.js'
        ? 'no-cache'
        : 'public, max-age=300';

    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': data.length
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(data);
      }
    });
  });
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err?.message || err);
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

server.listen(port, host, () => {
  console.log(`Rider Rush running at http://localhost:${port}`);
});
