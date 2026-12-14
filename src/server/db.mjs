import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const SYMBOLS = ['太阳', '太阴', '群星', '居舍', '水文', '天地', '四季', '地块'];

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  symbol TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  items INTEGER DEFAULT 0,
  duration_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_runs_ss ON runs(symbol, source, id);

CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  symbol TEXT NOT NULL,
  source TEXT NOT NULL,
  metric TEXT NOT NULL,
  value_num REAL,
  value_text TEXT,
  unit TEXT,
  nature TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_readings_ssm ON readings(symbol, source, metric, id);

CREATE TABLE IF NOT EXISTS details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  symbol TEXT NOT NULL,
  source TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_details_ss ON details(symbol, source, id);

CREATE TABLE IF NOT EXISTS models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  model_id TEXT NOT NULL,
  name TEXT,
  vendor TEXT,
  prompt_usd_per_mtok REAL,
  completion_usd_per_mtok REAL,
  context_length INTEGER,
  created INTEGER
);
CREATE INDEX IF NOT EXISTS idx_models_ts ON models(ts);

CREATE TABLE IF NOT EXISTS jieqi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  discovered_at TEXT NOT NULL,
  symbol TEXT,
  title TEXT NOT NULL,
  detail TEXT,
  severity INTEGER DEFAULT 1,
  dedupe_key TEXT UNIQUE,
  meta TEXT
);
CREATE INDEX IF NOT EXISTS idx_jieqi_ts ON jieqi(ts);

CREATE TABLE IF NOT EXISTS production (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  date TEXT NOT NULL,
  symbol TEXT DEFAULT '地块',
  channel TEXT,
  action TEXT NOT NULL,
  use_value TEXT,
  exchange_value REAL,
  ref_code TEXT,
  note TEXT,
  result TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function nowIso() {
  return new Date().toISOString();
}

export function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

export function addRun(db, { ts = nowIso(), symbol, source, status, message = null, items = 0, durationMs = null }) {
  db.prepare(
    'INSERT INTO runs (ts, symbol, source, status, message, items, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(ts, symbol, source, status, message, items, durationMs);
}

export function addReading(db, { ts = nowIso(), symbol, source, metric, value, unit = null, nature = null, detail = null }) {
  let valueNum = null;
  let valueText = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    valueNum = value;
  } else if (value !== null && value !== undefined) {
    valueText = String(value);
  }
  db.prepare(
    'INSERT INTO readings (ts, symbol, source, metric, value_num, value_text, unit, nature, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(ts, symbol, source, metric, valueNum, valueText, unit, nature, detail);
}

export function addReadings(db, ts, symbol, source, rows) {
  for (const row of rows) {
    addReading(db, { ts, symbol, source, ...row });
  }
}

export function addDetail(db, { ts = nowIso(), symbol, source, payload }) {
  db.prepare('INSERT INTO details (ts, symbol, source, payload) VALUES (?, ?, ?, ?)').run(
    ts,
    symbol,
    source,
    JSON.stringify(payload ?? null)
  );
}

export function addJieqi(db, { ts, discoveredAt = nowIso(), symbol, title, detail = null, severity = 1, dedupeKey, meta = null }) {
  const info = db.prepare(
    `INSERT OR IGNORE INTO jieqi (ts, discovered_at, symbol, title, detail, severity, dedupe_key, meta)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(ts, discoveredAt, symbol, title, detail, severity, dedupeKey, meta == null ? null : JSON.stringify(meta));
  return info.changes > 0;
}

export function setMeta(db, key, value) {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

export function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function latestRuns(db) {
  return db.prepare(`
    SELECT r.* FROM runs r
    JOIN (SELECT symbol, source, MAX(id) AS id FROM runs GROUP BY symbol, source) x
      ON r.id = x.id
    ORDER BY r.symbol, r.source
  `).all();
}

export function latestReadings(db) {
  return db.prepare(`
    SELECT r.* FROM readings r
    JOIN (SELECT symbol, source, metric, MAX(id) AS id FROM readings GROUP BY symbol, source, metric) x
      ON r.id = x.id
    ORDER BY r.symbol, r.source, r.id
  `).all();
}

export function latestDetails(db) {
  return db.prepare(`
    SELECT d.* FROM details d
    JOIN (SELECT symbol, source, MAX(id) AS id FROM details GROUP BY symbol, source) x
      ON d.id = x.id
    ORDER BY d.symbol, d.source
  `).all();
}
