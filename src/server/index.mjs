import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, latestRuns, latestReadings, latestDetails, nowIso, getMeta } from './db.mjs';
import { collectAll } from './collect.mjs';
import { todayShanghai } from './net.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function expandEnv(value) {
  return String(value).replace(/%([^%]+)%/g, (match, name) => process.env[name] ?? match);
}
for (const [key, value] of Object.entries(config.paths || {})) {
  if (typeof value === 'string') config.paths[key] = expandEnv(value);
}

const db = openDb(path.join(root, 'data', 'lifa.db'));
const webRoot = path.join(root, 'web');
let collecting = false;

const ctx = { root, config, db };

function startCollect() {
  if (collecting) return;
  collecting = true;
  collectAll(ctx)
    .catch((e) => console.error('[collect] fatal', e?.stack || e))
    .finally(() => { collecting = false; });
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 512 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function mapDetail(row) {
  let payload = null;
  try { payload = row.payload ? JSON.parse(row.payload) : null; } catch { payload = null; }
  return { ...row, payload };
}

function state() {
  const details = latestDetails(db).map(mapDetail);
  const detailsMap = {};
  for (const d of details) detailsMap[`${d.symbol}|${d.source}`] = d.payload;
  const jieqi = db.prepare(`
    SELECT * FROM jieqi ORDER BY ts DESC, id DESC LIMIT 80
  `).all().map((j) => {
    let meta = null;
    try { meta = j.meta ? JSON.parse(j.meta) : null; } catch { meta = null; }
    return { ...j, meta };
  });
  const production = db.prepare('SELECT * FROM production ORDER BY id DESC LIMIT 60').all();
  return {
    now: nowIso(),
    today: todayShanghai(),
    collecting,
    lastCollectAt: getMeta(db, 'lastCollectAt'),
    runs: latestRuns(db),
    readings: latestReadings(db),
    details: detailsMap,
    jieqi,
    production
  };
}

function latestOpenRouterModels() {
  const ts = db.prepare('SELECT MAX(ts) AS ts FROM models').get()?.ts;
  if (!ts) return { ts: null, models: [] };
  const models = db.prepare(`
    SELECT model_id, name, vendor, prompt_usd_per_mtok, completion_usd_per_mtok, context_length, created
    FROM models WHERE ts = ? ORDER BY vendor, model_id
  `).all(ts);
  return { ts, models };
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch { /* keep */ }
  const file = path.resolve(webRoot, '.' + rel);
  if (!file.startsWith(webRoot + path.sep) && file !== webRoot) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': mime[ext] || 'application/octet-stream',
    'cache-control': 'no-store'
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return json(res, 200, { product: 'lifa', version: pkg.version, ok: true, ts: nowIso() });
    }
    if (req.method === 'GET' && pathname === '/api/state') {
      return json(res, 200, state());
    }
    if (req.method === 'GET' && pathname === '/api/models') {
      return json(res, 200, latestOpenRouterModels());
    }
    if (req.method === 'POST' && pathname === '/api/refresh') {
      startCollect();
      return json(res, 202, { ok: true, collecting: true });
    }
    if (req.method === 'POST' && pathname === '/api/production') {
      const body = await readBody(req);
      const action = String(body.action || '').trim();
      if (!action) return json(res, 400, { ok: false, error: 'action required' });
      const date = String(body.date || todayShanghai()).slice(0, 10);
      const exchange = body.exchangeValue === '' || body.exchangeValue == null ? null : Number(body.exchangeValue);
      const info = db.prepare(`
        INSERT INTO production (ts, date, symbol, channel, action, use_value, exchange_value, ref_code, note, result)
        VALUES (?, ?, '地块', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        nowIso(), date,
        String(body.channel || '').trim() || null,
        action,
        String(body.useValue || '').trim() || null,
        Number.isFinite(exchange) ? exchange : null,
        String(body.refCode || '').trim() || null,
        String(body.note || '').trim() || null,
        String(body.result || '').trim() || null
      );
      return json(res, 200, { ok: true, id: Number(info.lastInsertRowid) });
    }
    if (req.method === 'POST' && pathname === '/api/manual') {
      const body = await readBody(req);
      const symbols = ['太阳', '太阴', '群星', '居舍', '水文', '天地', '四季', '地块'];
      const symbol = String(body.symbol || '地块');
      const metric = String(body.metric || '').trim();
      if (!symbols.includes(symbol)) return json(res, 400, { ok: false, error: 'unknown symbol' });
      if (!metric) return json(res, 400, { ok: false, error: 'metric required' });
      const raw = body.value;
      const value = raw !== '' && raw != null && Number.isFinite(Number(raw)) ? Number(raw) : String(raw ?? '');
      const unit = String(body.unit || '').trim() || null;
      const nature = String(body.nature || '手记').trim();
      db.prepare(`
        INSERT INTO readings (ts, symbol, source, metric, value_num, value_text, unit, nature, detail)
        VALUES (?, ?, '手记', ?, ?, ?, ?, ?, ?)
      `).run(
        nowIso(), symbol, metric,
        typeof value === 'number' ? value : null,
        typeof value === 'number' ? null : String(value),
        unit, nature,
        String(body.detail || '').trim() || null
      );
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }
    return json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    console.error('[http]', e?.stack || e);
    return json(res, 500, { ok: false, error: e?.message || String(e) });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`端口 ${config.port} 已被占用：可能历法台已经在运行。`);
  } else {
    console.error(e);
  }
  process.exit(1);
});

const host = config.host || '127.0.0.1';
const port = Number(process.env.LIFA_PORT || config.port || 8790);
server.listen(port, host, () => {
  console.log('');
  console.log('  历法台 · 本地观测');
  console.log(`  http://${host}:${port}/`);
  console.log('  太阴为主 · 群星为辅 · 佐以天地水文四季');
  console.log('  地块只有津梁一块。');
  console.log('');
  startCollect();
});
setInterval(startCollect, Math.max(5, Number(config.intervalMinutes || 30)) * 60 * 1000).unref();
