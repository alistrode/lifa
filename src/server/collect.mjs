import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getText, getJson, daysBetween, todayShanghai, shanghaiDateTime } from './net.mjs';
import {
  nowIso, addRun, addReadings, addDetail, addJieqi, setMeta, getMeta
} from './db.mjs';

const num = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

function toIso(value) {
  if (!value) return null;
  let s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) s += '+08:00';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function ageDays(value) {
  const iso = toIso(value);
  const diff = iso ? daysBetween(iso) : null;
  return diff == null ? null : Math.round(diff * 10) / 10;
}

async function runOne(ctx, symbol, source, fn) {
  const started = Date.now();
  try {
    const result = await fn();
    const status = result?.status || '实';
    const message = result?.message || null;
    addRun(ctx.db, {
      ts: nowIso(), symbol, source, status, message,
      items: result?.items ?? 0, durationMs: Date.now() - started
    });
    console.log(`[${status}] ${symbol}/${source}${message ? ' — ' + message : ''}`);
  } catch (error) {
    const message = error?.message || String(error);
    addRun(ctx.db, {
      ts: nowIso(), symbol, source, status: '断', message,
      items: 0, durationMs: Date.now() - started
    });
    console.log(`[断] ${symbol}/${source} — ${message}`);
  }
}

/* ---------------- 群星：比价网 / 本地比价雷达库 ---------------- */

async function collectStars(ctx) {
  const { config, db } = ctx;
  const file = config.paths.priceRadarDb;
  if (!fs.existsSync(file)) throw new Error('找不到比价雷达库：' + file);

  const src = new DatabaseSync(file, { readOnly: true });
  try {
    const one = (sql) => src.prepare(sql).get();
    const merchants = one('SELECT COUNT(*) AS c FROM merchants').c;
    const products = one('SELECT COUNT(*) AS c FROM products').c;
    const history = one('SELECT COUNT(*) AS c FROM price_history').c;
    const crawlRuns = one('SELECT COUNT(*) AS c FROM crawl_runs').c;
    const range = one('SELECT MIN(captured_at) AS a, MAX(captured_at) AS b FROM price_history');
    const activeDays = one("SELECT COUNT(DISTINCT substr(captured_at, 1, 10)) AS c FROM price_history").c;
    const stock = one("SELECT COALESCE(SUM(CASE WHEN in_stock = 1 THEN 1 ELSE 0 END), 0) AS s FROM products");

    const changes = src.prepare(`
      WITH h AS (
        SELECT ph.id, ph.product_id, ph.merchant_id, ph.price_cents, ph.in_stock, ph.captured_at,
               LAG(ph.price_cents) OVER (PARTITION BY ph.product_id ORDER BY ph.captured_at, ph.id) AS prev_price,
               LAG(ph.captured_at) OVER (PARTITION BY ph.product_id ORDER BY ph.captured_at, ph.id) AS prev_ts
        FROM price_history ph
      )
      SELECT h.product_id, h.merchant_id, h.price_cents, h.prev_price, h.captured_at, h.prev_ts,
             p.title, p.canonical_id, m.name AS merchant_name
      FROM h
      JOIN products p ON p.id = h.product_id
      LEFT JOIN merchants m ON m.id = h.merchant_id
      WHERE h.prev_price IS NOT NULL AND h.prev_price <> h.price_cents AND h.prev_price > 0
      ORDER BY h.captured_at DESC
    `).all().map((r) => ({
      ...r,
      delta_pct: r.prev_price > 0 ? ((r.price_cents - r.prev_price) / r.prev_price) * 100 : null
    }));

    const threshold = Number(config.thresholds?.priceChangePct ?? 15);
    const minPriceCents = Number(config.thresholds?.minPriceCents ?? 100);
    const maxChangePct = Number(config.thresholds?.maxPriceChangePct ?? 1000);
    // 百分比的底数太大：低于 ¥1 的报价容易因一分钱变动产生巨大百分比，不能当“星变”信号。
    // 超过 maxChangePct 的报价，多半是换 SKU/改标题，也不当普通星变。
    const eligible = changes.filter((r) => r.prev_price >= minPriceCents && r.price_cents >= minPriceCents);
    const plausible = eligible.filter((r) => r.delta_pct != null && Math.abs(r.delta_pct) <= maxChangePct);
    const thresholded = plausible.filter((r) => Math.abs(r.delta_pct) >= threshold);
    const byDay = new Map();
    for (const row of thresholded) {
      const day = String(row.captured_at).slice(0, 10);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(row);
    }
    for (const [day, rows] of byDay) {
      const up = rows.filter((r) => r.delta_pct > 0).length;
      const down = rows.filter((r) => r.delta_pct < 0).length;
      const maxRow = rows.reduce((a, b) => Math.abs(b.delta_pct) > Math.abs(a.delta_pct) ? b : a);
      const maxAbs = Math.abs(maxRow.delta_pct);
      addJieqi(db, {
        ts: maxRow.captured_at,
        symbol: '群星',
        title: '群星有变',
        detail: `${day}：${rows.length} 条报价越过 ${threshold}%（仅计旧新价 ≥ ¥${(minPriceCents / 100).toFixed(2)}、变动 ≤ ${maxChangePct}% 的报价）；涨 ${up} / 跌 ${down}；最大 ${maxAbs.toFixed(1)}%（${maxRow.merchant_name || maxRow.merchant_id}：${(maxRow.prev_price / 100).toFixed(2)} → ${(maxRow.price_cents / 100).toFixed(2)} 元）`,
        severity: maxAbs >= 50 ? 3 : maxAbs >= 30 ? 2 : 1,
        dedupeKey: `群星:v3:${day}:${threshold}:${minPriceCents}:${maxChangePct}`,
        meta: { day, count: rows.length, up, down, maxAbs, threshold, minPriceCents, maxChangePct }
      });
    }

    const ts = nowIso();
    addReadings(db, ts, '群星', '比价雷达', [
      { metric: '商家', value: merchants, unit: '家', nature: '广延量' },
      { metric: '商品', value: products, unit: '个', nature: '广延量' },
      { metric: '价格历史', value: history, unit: '条', nature: '广延量' },
      { metric: '价格变动', value: changes.length, unit: '次', nature: '广延量' },
      { metric: '越阈变动', value: thresholded.length, unit: '次', nature: '广延量', detail: `阈值 ${threshold}%；仅计旧新价 ≥ ¥${(minPriceCents / 100).toFixed(2)}、变动 ≤ ${maxChangePct}%` },
      { metric: '有货商品', value: stock.s, unit: '个', nature: '广延量' },
      { metric: '抓取任务', value: crawlRuns, unit: '次', nature: '广延量' },
      { metric: '有数据日数', value: activeDays, unit: '日', nature: '广延量' },
      { metric: '最新采集', value: range.b || null, nature: '时间' },
      { metric: '最早采集', value: range.a || null, nature: '时间' }
    ]);
    addDetail(db, {
      ts, symbol: '群星', source: '比价雷达',
      payload: {
        note: '每条带价格的商品报价是一颗星；商家是星官。价格是强度量，只可在同标准品、同时窗内比较。百分比信号剔除旧价或新价低于 ¥' + (minPriceCents / 100).toFixed(2) + ' 的报价，并剔除变动超过 ' + maxChangePct + '% 的异常改价（多因换 SKU）。',
        thresholdPct: threshold,
        minPriceCents,
        maxChangePct,
        coverage: { activeDays, earliest: range.a, latest: range.b },
        recentChanges: plausible.slice(0, 40).map((r) => ({
          ts: r.captured_at, product: r.title, merchant: r.merchant_name || r.merchant_id,
          canonical: r.canonical_id, oldPrice: r.prev_price / 100, newPrice: r.price_cents / 100,
          deltaPct: r.delta_pct
        }))
      }
    });
    const age = ageDays(range.b);
    const status = age != null && age <= 2 ? '实' : '旧';
    const coverageNote = activeDays < 7 ? `；仅 ${activeDays} 天有数据，价格历史不连续` : '';
    return {
      status, items: changes.length,
      message: `商家 ${merchants} / 商品 ${products} / 价格变动 ${changes.length} / 有数据 ${activeDays} 天${coverageNote}`
    };
  } finally {
    src.close();
  }
}

/* ---------------- 太阴：中转市场 ----------------
   OpenRouter：公开、统一的模型价盘镜像
   中转哨塔：观澜 / 哈哈 / AiSpot 三站的分组倍率
------------------------------------------------- */

async function collectOpenRouter(ctx) {
  const { db, config } = ctx;
  const ts = nowIso();
  const payload = await getJson(config.openrouterUrl, {
    proxy: config.proxy, preferProxy: false, timeoutMs: 30000
  });
  const list = Array.isArray(payload?.data) ? payload.data : [];
  if (!list.length) throw new Error('OpenRouter 返回空模型表');

  const previousTs = db.prepare('SELECT MAX(ts) AS ts FROM models').get()?.ts || null;
  const previous = new Map();
  if (previousTs) {
    for (const row of db.prepare('SELECT * FROM models WHERE ts = ?').all(previousTs)) {
      previous.set(row.model_id, row);
    }
  }

  const rows = list.map((m) => {
    const p = num(m?.pricing?.prompt);
    const c = num(m?.pricing?.completion);
    return {
      model_id: String(m?.id || ''),
      name: String(m?.name || ''),
      vendor: String(m?.id || '').split('/')[0] || '',
      prompt_usd_per_mtok: p == null ? null : Math.round(p * 1e6 * 1e4) / 1e4,
      completion_usd_per_mtok: c == null ? null : Math.round(c * 1e6 * 1e4) / 1e4,
      context_length: Number.isFinite(m?.context_length) ? m.context_length : null,
      created: Number.isFinite(m?.created) ? m.created : null
    };
  }).filter((r) => r.model_id);

  db.exec('BEGIN');
  try {
    const ins = db.prepare(`
      INSERT INTO models (ts, model_id, name, vendor, prompt_usd_per_mtok, completion_usd_per_mtok, context_length, created)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of rows) {
      ins.run(ts, r.model_id, r.name, r.vendor, r.prompt_usd_per_mtok, r.completion_usd_per_mtok, r.context_length, r.created);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  db.prepare(`
    DELETE FROM models WHERE ts NOT IN (
      SELECT ts FROM (SELECT DISTINCT ts FROM models ORDER BY ts DESC LIMIT 2)
    )
  `).run();

  const vendorMap = new Map();
  for (const r of rows) vendorMap.set(r.vendor, (vendorMap.get(r.vendor) || 0) + 1);
  const vendors = [...vendorMap.entries()].map(([vendor, count]) => ({ vendor, count })).sort((a, b) => b.count - a.count);
  const newest = [...rows].sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 12);
  const freeCount = rows.filter((r) => r.prompt_usd_per_mtok === 0 && r.completion_usd_per_mtok === 0).length;

  const threshold = Number(config.thresholds?.openrouterPriceChangePct ?? 15);
  const priceChanges = [];
  if (previous.size) {
    for (const r of rows) {
      const old = previous.get(r.model_id);
      if (!old) continue;
      for (const field of ['prompt_usd_per_mtok', 'completion_usd_per_mtok']) {
        const oldValue = old[field];
        const newValue = r[field];
        if (oldValue != null && newValue != null && oldValue > 0) {
          const pct = ((newValue - oldValue) / oldValue) * 100;
          if (Math.abs(pct) >= threshold) {
            priceChanges.push({ model_id: r.model_id, name: r.name, field, old: oldValue, new: newValue, pct });
          }
        }
      }
    }
  }

  for (const change of priceChanges.slice(0, 12)) {
    addJieqi(db, {
      ts, symbol: '太阴', title: '太阴有变',
      detail: `${change.name || change.model_id} · ${change.field === 'prompt_usd_per_mtok' ? '输入价' : '输出价'} ${change.old.toFixed(4)} → ${change.new.toFixed(4)} USD/百万 token（${change.pct.toFixed(1)}%）`,
      severity: Math.abs(change.pct) >= 50 ? 3 : 2,
      dedupeKey: `openrouter:${change.model_id}:${change.field}:${change.old}:${change.new}`,
      meta: change
    });
  }

  addReadings(db, ts, '太阴', 'OpenRouter', [
    { metric: '模型数', value: rows.length, unit: '个', nature: '广延量' },
    { metric: '供应商数', value: vendors.length, unit: '个', nature: '广延量' },
    { metric: '免费模型数', value: freeCount, unit: '个', nature: '广延量' },
    { metric: '价变模型数', value: priceChanges.length, unit: '个', nature: '广延量', detail: `阈值 ${threshold}%` },
    { metric: '数据截至', value: shanghaiDateTime(), nature: '时间' }
  ]);
  addDetail(db, {
    ts, symbol: '太阴', source: 'OpenRouter',
    payload: {
      note: '公开模型价盘，作为中转市场的镜像；价格单位为 USD/百万 token。',
      total: rows.length,
      vendors: vendors.slice(0, 20),
      newest,
      priceChanges: priceChanges.slice(0, 20),
      pricingUnit: 'USD/百万 token'
    }
  });
  return {
    status: '实', items: rows.length,
    message: `模型 ${rows.length} 个 / 供应商 ${vendors.length} / 免费 ${freeCount}${priceChanges.length ? ` / 价变 ${priceChanges.length}` : ''}`
  };
}

async function collectRelayWatch(ctx) {
  const { db, config } = ctx;
  const dir = config.paths.relayWatchDir;
  const latestFile = [path.join(dir, 'latest.json'), path.join(dir, 'data', 'latest.json')]
    .find((p) => fs.existsSync(p));
  if (!latestFile) throw new Error('找不到中转哨塔数据：' + path.join(dir, 'latest.json'));
  const dataDir = path.dirname(latestFile);
  const latest = JSON.parse(fs.readFileSync(latestFile, 'utf8'));
  let changes = [];
  const changesFile = path.join(dataDir, 'changes.json');
  if (fs.existsSync(changesFile)) {
    try { changes = JSON.parse(fs.readFileSync(changesFile, 'utf8')); } catch { changes = []; }
  }
  if (!Array.isArray(changes)) changes = [];

  const sites = Object.entries(latest).filter(([, v]) => v && typeof v === 'object').map(([key, v]) => ({
    key,
    site: v.site || key,
    base: v.base || '',
    ok: Boolean(v.ok),
    ts: v.ts || v.data_ts || null,
    balance: v.balance ?? null,
    frozen_balance: v.frozen_balance ?? null,
    today_requests: v.today_requests ?? null,
    today_tokens: v.today_tokens ?? null,
    today_cost: v.today_cost ?? null,
    groupCount: Array.isArray(v.groups) ? v.groups.length : 0,
    groups: Array.isArray(v.groups) ? v.groups.map((g) => ({
      group: g.group, ratio: g.ratio, platform: g.platform || '', status: g.status || ''
    })) : []
  }));
  if (!sites.length) throw new Error('latest.json 中没有站点');
  const groupCount = sites.reduce((n, s) => n + s.groupCount, 0);
  const okCount = sites.filter((s) => s.ok).length;
  const tsValues = sites.map((s) => s.ts).filter(Boolean);
  const latestTs = tsValues.length ? tsValues.sort().slice(-1)[0] : null;

  for (const change of changes) {
    const ts = toIso(change.ts) || nowIso();
    addJieqi(db, {
      ts, symbol: '太阴', title: '太阴有变',
      detail: `${change.site || ''} / ${change.group || ''}：${change.old} → ${change.new}（${change.type || '变'}）`,
      severity: 2,
      dedupeKey: `relaywatch:${change.site}:${change.group}:${change.ts}:${change.new}`,
      meta: change
    });
  }

  const ts = nowIso();
  const age = latestTs ? ageDays(latestTs) : null;
  addReadings(db, ts, '太阴', '中转哨塔', [
    { metric: '站点数', value: sites.length, unit: '个', nature: '广延量' },
    { metric: '分组数', value: groupCount, unit: '个', nature: '广延量' },
    { metric: '正常站点', value: okCount, unit: '个', nature: '广延量' },
    { metric: '倍率变动', value: changes.length, unit: '次', nature: '广延量' },
    { metric: '数据截至', value: latestTs, nature: '时间' },
    ...(age == null ? [] : [{ metric: '停更天数', value: age, unit: '日', nature: '时间' }])
  ]);
  addDetail(db, {
    ts, symbol: '太阴', source: '中转哨塔',
    payload: {
      note: '观澜 / 哈哈 / AiSpot 三站的分组倍率镜像；数据由本地中转哨塔采集。',
      sites: sites.map(({ groups, ...rest }) => rest),
      groups: sites.flatMap((s) => s.groups.map((g) => ({ site: s.site, ...g }))),
      changes
    }
  });
  const stale = age == null || age > 2;
  return {
    status: stale ? '旧' : '实', items: groupCount,
    message: `${sites.length} 站 / ${groupCount} 组 / ${okCount} 站正常${latestTs ? ` / 数据截至 ${latestTs}` : ''}${stale ? '（停更）' : ''}`
  };
}

/* ---------------- 太阳：官方上游 ----------------
   状态页：OpenAI / Anthropic / DeepSeek（Statuspage），Google Cloud incidents
------------------------------------------------- */

function statusText(indicator) {
  return { none: '正常', minor: '轻微', major: '重大', critical: '严重' }[indicator] || (indicator ? String(indicator) : '未知');
}

async function collectOfficial(ctx, key, def) {
  const { db, config } = ctx;
  if (!def?.status) throw new Error('未配置状态页');
  const ts = nowIso();
  const payload = await getJson(def.status, {
    proxy: config.proxy, preferProxy: true, timeoutMs: 18000
  });

  let indicator = null;
  let description = '';
  let activeIncidents = null;
  if (Array.isArray(payload)) {
    const active = payload.filter((x) => x && !x.end && !x.resolved_at);
    activeIncidents = active.length;
    indicator = active.length ? 'minor' : 'none';
    description = active.length
      ? active.slice(0, 5).map((x) => x.external_desc || x.name || x.id || '事件').join('；')
      : '无未结事件';
  } else {
    indicator = payload?.status?.indicator ?? null;
    description = payload?.status?.description ?? '';
    if (Array.isArray(payload?.incidents)) {
      activeIncidents = payload.incidents.filter((x) => !x.end && !x.resolved_at).length;
    }
  }

  const status = statusText(indicator);
  addReadings(db, ts, '太阳', def.name, [
    { metric: '状态', value: status, nature: '名', detail: description },
    ...(activeIncidents == null ? [] : [{ metric: '未结事件', value: activeIncidents, unit: '次', nature: '广延量' }])
  ]);
  addDetail(db, {
    ts, symbol: '太阳', source: def.name,
    payload: {
      note: '官方页只取状态；价目与发布，可在链接里读。',
      indicator, description, status,
      statusUrl: def.status, pricingUrl: def.pricing || null, newsUrl: def.news || null
    }
  });
  return { status: '实', items: 1, message: `${def.name}：${status}${description ? ' — ' + description : ''}` };
}

/* ---------------- 居舍 / 水文：纸飞机（Telegram） ---------------- */

function htmlToText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}

function parseCount(token) {
  if (token == null) return null;
  const t = String(token).trim().replace(/,/g, '').replace(/\s+/g, '');
  if (!t) return null;
  const m = t.match(/^([\d.]+)([KkMm]?)$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2].toLowerCase() === 'k' ? Math.round(n * 1000) : m[2].toLowerCase() === 'm' ? Math.round(n * 1e6) : Math.round(n);
}

function parseGroupPage(html) {
  const raw = htmlToText(html);
  const m = raw.match(/([\d][\d\s,.]*)\s*members,\s*([\d][\d\s,.]*)\s*online/i);
  const title = html.match(/<meta property="og:title" content="([^"]*)"/i)?.[1] || null;
  return {
    title: title ? decodeEntities(title) : null,
    members: m ? parseCount(m[1]) : null,
    online: m ? parseCount(m[2]) : null
  };
}

function parseChannelPage(html) {
  const raw = htmlToText(html);
  const subMatch = raw.match(/([\d.,]+[KkMm]?)\s*subscribers/i);
  const subscribers = subMatch ? parseCount(subMatch[1]) : null;
  const postIds = [...new Set([...String(html).matchAll(/data-post="([^"]+\/\d+)"/g)].map((m) => m[1]))];
  const latestPost = postIds.map((p) => {
    const m = p.match(/\/(\d+)$/);
    return m ? Number(m[1]) : 0;
  }).filter(Boolean).sort((a, b) => b - a)[0] || null;
  const views = [...String(html).matchAll(/class="tgme_widget_message_views">([^<]+)</g)]
    .map((m) => parseCount(m[1])).filter((n) => n != null);
  const times = [...String(html).matchAll(/<time datetime="([^"]+)"/g)].map((m) => m[1]);
  const latestTime = times.length ? times.sort().slice(-1)[0] : null;

  const messages = [];
  const blocks = String(html).split('tgme_widget_message_wrap').slice(1);
  for (const block of blocks.slice(-12)) {
    const post = block.match(/data-post="([^"]+)"/)?.[1] || null;
    let text = block.match(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
    text = decodeEntities(htmlToText(text)).trim();
    const view = block.match(/class="tgme_widget_message_views">([^<]+)</)?.[1] || null;
    const time = block.match(/<time datetime="([^"]+)"/)?.[1] || null;
    if (post || text) {
      messages.push({ post, text: text.slice(0, 220), views: parseCount(view), datetime: time });
    }
  }
  return { subscribers, latestPost, latestTime, messages, messageCount: postIds.length, views };
}

async function collectTelegram(ctx) {
  const { db, config } = ctx;
  const group = config.telegram?.group;
  const channel = config.telegram?.channel;
  if (!group || !channel) throw new Error('未配置 telegram.group / channel');
  const ts = nowIso();
  const groupUrl = `https://t.me/${group}`;
  const channelUrl = `https://t.me/s/${channel}`;
  const [g, c] = await Promise.allSettled([
    getText(groupUrl, { proxy: config.proxy, preferProxy: true, timeoutMs: 18000 }),
    getText(channelUrl, { proxy: config.proxy, preferProxy: true, timeoutMs: 18000 })
  ]);
  const errors = [];
  let groupInfo = null;
  let channelInfo = null;
  if (g.status === 'fulfilled') groupInfo = parseGroupPage(g.value);
  else errors.push('群页：' + (g.reason?.message || g.reason));
  if (c.status === 'fulfilled') channelInfo = parseChannelPage(c.value);
  else errors.push('频道页：' + (c.reason?.message || c.reason));
  if (!groupInfo && !channelInfo) throw new Error(errors.join('；'));

  const readings = [];
  if (groupInfo) {
    if (groupInfo.members != null) readings.push({ metric: '群成员', value: groupInfo.members, unit: '人', nature: '存量' });
    if (groupInfo.online != null) readings.push({ metric: '在线', value: groupInfo.online, unit: '人', nature: '存量' });
  }
  if (channelInfo) {
    if (channelInfo.subscribers != null) readings.push({ metric: '频道订阅', value: channelInfo.subscribers, unit: '人', nature: '存量' });
  }
  const botDb = config.paths.paperplaneBotDb;
  const botInfo = { exists: fs.existsSync(botDb), users: null, chats: null, orders: null, products: null };
  if (botInfo.exists) {
    try {
      const b = new DatabaseSync(botDb, { readOnly: true });
      const one = (sql) => b.prepare(sql).get()?.c ?? null;
      botInfo.users = one('SELECT COUNT(*) AS c FROM users');
      botInfo.chats = one('SELECT COUNT(*) AS c FROM chats');
      botInfo.orders = one('SELECT COUNT(*) AS c FROM orders');
      botInfo.products = one('SELECT COUNT(*) AS c FROM products');
      b.close();
      readings.push({ metric: '机器人用户', value: botInfo.users, unit: '人', nature: '存量' });
      readings.push({ metric: '机器人群', value: botInfo.chats, unit: '个', nature: '存量' });
    } catch (e) {
      botInfo.error = e.message;
    }
  }

  if (readings.length) addReadings(db, ts, '居舍', '纸飞机', readings);

  if (channelInfo) {
    const views = channelInfo.views;
    const avg = views.length ? views.reduce((a, b) => a + b, 0) / views.length : null;
    const flowReadings = [
      { metric: '近期消息', value: channelInfo.messageCount, unit: '条', nature: '广延量', detail: `@${channel} 公开预览页` },
      ...(avg == null ? [] : [{ metric: '平均浏览', value: Math.round(avg * 10) / 10, unit: '次/条', nature: '强度量' }]),
      ...(channelInfo.latestTime ? [{ metric: '最新消息时间', value: channelInfo.latestTime, nature: '时间' }] : [])
    ];
    addReadings(db, ts, '水文', '纸飞机', flowReadings);

    const lastPost = channelInfo.latestPost;
    const previousPost = getMeta(db, 'telegram.lastPostId');
    if (previousPost && lastPost && lastPost > Number(previousPost)) {
      addJieqi(db, {
        ts: channelInfo.latestTime || ts, symbol: '水文', title: '水文有新',
        detail: `@${channel} 新增 ${lastPost - Number(previousPost)} 条公开消息（最新 #${lastPost}）`,
        severity: 1, dedupeKey: `telegram:${channel}:${lastPost}`,
        meta: { previous: Number(previousPost), latest: lastPost }
      });
    }
    if (lastPost) setMeta(db, 'telegram.lastPostId', lastPost);
  }

  addDetail(db, {
    ts, symbol: '居舍', source: '纸飞机',
    payload: {
      note: '纸飞机是居舍；消息与目光，是水文。此处只取公开页面的统计。',
      group: { handle: '@' + group, url: groupUrl, ...groupInfo },
      channel: {
        handle: '@' + channel, url: channelUrl, subscribers: channelInfo?.subscribers ?? null,
        messageCount: channelInfo?.messageCount ?? null, latestPost: channelInfo?.latestPost ?? null,
        latestTime: channelInfo?.latestTime ?? null, recentMessages: channelInfo?.messages ?? []
      },
      bot: botInfo,
      errors
    }
  });

  const partial = errors.length > 0 || (!groupInfo && !channelInfo);
  return {
    status: partial ? '旧' : '实', items: (channelInfo?.messageCount || 0) + (groupInfo?.members || 0),
    message: `@${group} 成员 ${groupInfo?.members ?? '？'} / 在线 ${groupInfo?.online ?? '？'}；@${channel} 订阅 ${channelInfo?.subscribers ?? '？'} / 近期消息 ${channelInfo?.messageCount ?? '？'}${errors.length ? '；部分断：' + errors.join('；') : ''}`
  };
}

/* ---------------- 天地：FRED 月度/日度宏观序列 ---------------- */

function parseFredCsv(text) {
  const rows = [];
  const lines = String(text || '').trim().split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length < 2) continue;
    const date = parts[0]?.trim();
    const value = Number(parts[1]);
    if (date && Number.isFinite(value)) rows.push({ date, value });
  }
  return rows;
}

function yoy(rows) {
  if (!rows || rows.length < 2) return null;
  const latest = rows[rows.length - 1];
  const [year, month] = latest.date.split('-');
  const prevKey = `${Number(year) - 1}-${month}`;
  const prev = rows.find((r) => r.date.slice(0, 7) === prevKey);
  return prev ? (latest.value / prev.value - 1) * 100 : null;
}

async function collectMacro(ctx) {
  const { db, config } = ctx;
  const series = config.macro?.series || {};
  const definitions = {
    cpi: { label: 'CPI同比', unit: '%', transform: 'yoy', nature: '比率' },
    m2: { label: 'M2同比', unit: '%', transform: 'yoy', nature: '比率' },
    brent: { label: 'Brent原油', unit: 'USD/桶', transform: 'latest', nature: '强度量' },
    wheat: { label: '小麦', unit: 'USD/吨', transform: 'latest', nature: '强度量' },
    gas: { label: '天然气', unit: 'USD/百万英热', transform: 'latest', nature: '强度量' }
  };
  const entries = Object.entries(series).filter(([key]) => definitions[key]);
  if (!entries.length) throw new Error('未配置天地宏序列');
  const settled = await Promise.allSettled(entries.map(async ([key, id]) => {
    const text = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}`, {
      proxy: config.proxy, preferProxy: true, timeoutMs: 22000
    });
    const rows = parseFredCsv(text);
    if (!rows.length) throw new Error('空序列');
    return { key, id, rows };
  }));
  const ts = nowIso();
  const results = [];
  const readings = [];
  const errors = [];
  settled.forEach((r, i) => {
    const key = entries[i][0];
    const id = entries[i][1];
    const def = definitions[key];
    if (r.status !== 'fulfilled') {
      errors.push(`${def.label}: ${r.reason?.message || r.reason}`);
      return;
    }
    const { rows } = r.value;
    const latest = rows[rows.length - 1];
    const value = def.transform === 'yoy' ? yoy(rows) : latest.value;
    if (value == null || !Number.isFinite(value)) {
      errors.push(`${def.label}: 无法计算`);
      return;
    }
    results.push({ key, id, label: def.label, unit: def.unit, latestDate: latest.date, latestValue: latest.value, value, transform: def.transform });
    readings.push({
      metric: def.label, value: Math.round(value * 100) / 100, unit: def.unit, nature: def.nature,
      detail: `FRED ${id}；数据截至 ${latest.date}`
    });
  });
  if (!results.length) throw new Error(errors.join('；') || 'FRED 无可用序列');
  addReadings(db, ts, '天地', 'FRED', readings);
  addDetail(db, {
    ts, symbol: '天地', source: 'FRED',
    payload: {
      note: '天地之数：FRED 的中国 CPI、M2、Brent、小麦、天然气；社融、居民债务、政策利率，尚待接入。',
      series: results,
      errors,
      sources: {
        cpi: 'https://fred.stlouisfed.org/series/CHNCPIALLMINMEI',
        m2: 'https://fred.stlouisfed.org/series/MABMM301CNM189S',
        brent: 'https://fred.stlouisfed.org/series/DCOILBRENTEU',
        wheat: 'https://fred.stlouisfed.org/series/PWHEAMTUSDM',
        gas: 'https://fred.stlouisfed.org/series/PNGASUSUSDM'
      }
    }
  });
  return {
    status: errors.length ? '旧' : '实', items: results.length,
    message: results.map((r) => `${r.label} ${r.value.toFixed(2)}${r.unit}`).join(' / ') + (errors.length ? `；断：${errors.join('；')}` : '')
  };
}

/* ---------------- 四季：四时与官方节假日 ---------------- */

function dateOnlyShanghai(date = new Date()) {
  return todayShanghai(date);
}

async function collectSeason(ctx) {
  const { db, config, root } = ctx;
  const file = path.isAbsolute(config.paths.holidays)
    ? config.paths.holidays : path.join(root, config.paths.holidays);
  if (!fs.existsSync(file)) throw new Error('找不到节假日数据：' + file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const today = dateOnlyShanghai();
  const year = today.slice(0, 4);
  const years = data.years || {};
  const schedule = years[year] || null;
  const allHolidays = Object.entries(years).flatMap(([y, v]) => (v.holidays || []).map((h) => ({ ...h, year: Number(y) })));
  const active = schedule?.holidays?.find((h) => today >= h.start && today <= h.end) || null;
  const next = allHolidays.filter((h) => h.start > today).sort((a, b) => a.start.localeCompare(b.start))[0] || null;
  const startOfDay = (s) => new Date(s + 'T00:00:00+08:00');
  const daysToNext = next ? Math.round((startOfDay(next.start) - startOfDay(today)) / 86400000) : null;
  const month = Number(today.slice(5, 7));
  const season = month >= 3 && month <= 5 ? '春' : month >= 6 && month <= 8 ? '夏' : month >= 9 && month <= 11 ? '秋' : '冬';
  const quarter = Math.floor((month - 1) / 3) + 1;
  const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'long' }).format(new Date());

  addReadings(db, nowIso(), '四季', '中国政府网', [
    { metric: '今日', value: today, unit: '日', nature: '时间' },
    { metric: '四时', value: season, nature: '名' },
    { metric: '季度', value: `Q${quarter}`, nature: '名' },
    { metric: '星期', value: weekday, nature: '名' },
    { metric: '今日节假日', value: active ? active.name : '工作日', nature: '名' },
    ...(next ? [{ metric: '下一节假日', value: `${next.start} ${next.name}`, nature: '时间' }] : []),
    ...(daysToNext == null ? [] : [{ metric: '距下一节假日', value: daysToNext, unit: '日', nature: '时间' }])
  ]);
  addDetail(db, {
    ts: nowIso(), symbol: '四季', source: '中国政府网',
    payload: {
      note: '四时与节假日取国务院办公厅通知；未公布年份留空。',
      today, season, quarter, weekday, active, next, daysToNext,
      years: Object.keys(years), sources: data.sources || {}
    }
  });
  return {
    status: schedule ? '实' : '待', items: allHolidays.length,
    message: `${today} ${weekday} / ${season} / Q${quarter}${active ? ' / 今日 ' + active.name : ''}${next ? ` / 下一个 ${next.start} ${next.name}` : ''}`
  };
}

/* ---------------- 地块：津梁（必须登录；公开端点只探状态） ---------------- */

async function collectField(ctx) {
  const { db, config } = ctx;
  const base = String(config.siteUrl || '').replace(/\/$/, '');
  if (!base) throw new Error('未配置 siteUrl');
  const endpoints = ['/api/status', '/api/pricing', '/v1/models'];
  const probes = [];
  for (const endpoint of endpoints) {
    try {
      const text = await getText(base + endpoint, {
        proxy: config.proxy, preferProxy: true, timeoutMs: 9000
      });
      let login = /请先登录|未登录|需要登录/.test(text);
      let note = text.slice(0, 120);
      try {
        const parsed = JSON.parse(text);
        if (parsed?.error && /登录|认证|unauthorized/i.test(String(parsed.error))) login = true;
      } catch { /* 不是 JSON，保持原样 */ }
      probes.push({ endpoint, ok: !login, login, length: text.length, preview: note });
    } catch (e) {
      probes.push({ endpoint, ok: false, error: e.message });
    }
  }
  const hitLogin = probes.some((p) => p.login || /HTTP 401|HTTP 403/.test(p.error || ''));
  const reachable = probes.some((p) => p.ok && !p.login);
  const ts = nowIso();
  addReadings(db, ts, '地块', '津梁', probes.map((p) => ({
    metric: p.endpoint,
    value: p.ok ? '可读' : p.login ? '请先登录' : (p.error || '不可读'),
    nature: '名',
    detail: '津梁门前探问；地块读数，尚待接入'
  })));
  addDetail(db, {
    ts, symbol: '地块', source: '津梁',
    payload: {
      note: '津梁，唯一地块。公开端点只在门外；业务读数，待后台接入，或暂落手记。',
      siteUrl: base, probes
    }
  });
  return {
    status: reachable ? '待' : hitLogin ? '待' : '断',
    items: 0,
    message: hitLogin
      ? '津梁门前，问而不得（需登录）；业务读数，尚待接入'
      : reachable
        ? '津梁有应；地块读数，尚待解析'
        : probes.map((p) => `${p.endpoint}: ${p.error || '未应'}`).join(' / ')
  };
}

/* ---------------- 入口 ---------------- */

export async function collectAll(ctx) {
  const tasks = [
    runOne(ctx, '群星', '比价雷达', () => collectStars(ctx)),
    runOne(ctx, '太阴', 'OpenRouter', () => collectOpenRouter(ctx)),
    runOne(ctx, '太阴', '中转哨塔', () => collectRelayWatch(ctx)),
    runOne(ctx, '居舍', '纸飞机', () => collectTelegram(ctx)),
    runOne(ctx, '天地', 'FRED', () => collectMacro(ctx)),
    runOne(ctx, '四季', '中国政府网', () => collectSeason(ctx)),
    runOne(ctx, '地块', '津梁', () => collectField(ctx))
  ];
  for (const [key, def] of Object.entries(ctx.config.official || {})) {
    if (!def.status) continue; // 有价目无状态页的官方源，不制造假状态
    tasks.push(runOne(ctx, '太阳', def.name || key, () => collectOfficial(ctx, key, def)));
  }
  await Promise.all(tasks);
  setMeta(ctx.db, 'lastCollectAt', nowIso());
}
