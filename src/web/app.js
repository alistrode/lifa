const CARD_DEFS = [
  {
    key: 'taiyin', title: '太阴', role: '主', roleClass: 'main', symbols: ['太阴'],
    sub: '中转市场之镜 · OpenRouter / 中转哨塔',
    links: [
      ['OpenRouter', 'https://openrouter.ai/api/v1/models'],
      ['观澜AI', 'https://guanlanai.com/'],
      ['哈哈AI', 'https://new-sub2api.haqiuhaqiu.xyz/'],
      ['AiSpot', 'https://aispot.swj0227.icu/']
    ]
  },
  {
    key: 'taiyang', title: '太阳', role: '源', symbols: ['太阳'],
    sub: '官方一手 · 状态 / 价目 / 发布',
    links: [
      ['OpenAI 价目', 'https://platform.openai.com/docs/pricing'],
      ['Anthropic 价目', 'https://www.anthropic.com/pricing'],
      ['Google Gemini 价目', 'https://ai.google.dev/pricing'],
      ['DeepSeek 价目', 'https://api-docs.deepseek.com/quick_start/pricing']
    ]
  },
  {
    key: 'qunxing', title: '群星', role: '辅', roleClass: 'aux', symbols: ['群星'],
    sub: '比价网 · 众商之价，散作群星',
    links: [
      ['OpenPrice 渠道', 'https://www.openprice.cc/channels'],
      ['PriceAI 渠道', 'https://priceai.cc/channels']
    ]
  },
  {
    key: 'jvvshe', title: '居舍 / 水文', role: '纸飞机', roleClass: 'aux', symbols: ['居舍', '水文'],
    sub: '居舍之内，文字与目光成流',
    links: [
      ['@claudecode_cn', 'https://t.me/claudecode_cn'],
      ['@ai_news_cn', 'https://t.me/s/ai_news_cn']
    ]
  },
  {
    key: 'tiandi', title: '天地', role: '佐', roleClass: 'aux', symbols: ['天地'],
    sub: '政令、粮能、天下之时',
    links: [
      ['FRED', 'https://fred.stlouisfed.org/'],
      ['中国人民银行', 'http://www.pbc.gov.cn/'],
      ['国家统计局', 'https://www.stats.gov.cn/'],
      ['中国政府网', 'https://www.gov.cn/'],
      ['FAO 食品价格', 'https://www.fao.org/worldfoodsituation/foodpricesindex/en/'],
      ['EIA', 'https://www.eia.gov/']
    ]
  },
  {
    key: 'siji', title: '四季', role: '时', roleClass: 'aux', symbols: ['四季'],
    sub: '四时与节候',
    links: [
      ['2027 放假通知', 'https://www.gov.cn/zhengce/content/202611/content_7085101.htm'],
      ['2026 放假通知', 'https://www.gov.cn/zhengce/content/202511/content_7047090.htm']
    ]
  },
  {
    key: 'tian', title: '地块', role: '唯一之地块', roleClass: 'field', symbols: ['地块'],
    sub: '津梁 · 一地之息',
    links: [['津梁', 'https://krysuyvovnonnece.cn/']]
  }
];

const $ = (sel, root = document) => root.querySelector(sel);
const el = (id) => document.getElementById(id);
let state = null;
let timer = null;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const statusClass = (s) => ({ 实: 'st-ok', 旧: 'st-old', 断: 'st-bad', 待: 'st-wait' }[s] || 'st-wait');

function fmtNumber(n) {
  if (!Number.isFinite(n)) return '—';
  if (Number.isInteger(n)) return n.toLocaleString('zh-CN');
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 1 : abs >= 1 ? 2 : 4;
  return n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

function fmtValue(r) {
  if (r.value_num !== null && r.value_num !== undefined) return fmtNumber(r.value_num);
  if (r.value_text !== null && r.value_text !== undefined && r.value_text !== '') {
    const text = String(r.value_text);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return fmtTime(text);
    return text;
  }
  return '—';
}

function fmtTime(ts, opts = {}) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, ...opts
  }).format(d);
}

function table(headers, rows, emptyText = '无') {
  if (!rows.length) return `<div class="detail-note">${esc(emptyText)}</div>`;
  return `<div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function linksHtml(def) {
  return def.links?.length
    ? `<div class="links">${def.links.map(([label, href]) => `<a href="${esc(href)}" target="_blank" rel="noreferrer">${esc(label)} ↗</a>`).join('')}</div>`
    : '';
}

function detailRowsFor(def, state) {
  const rows = [];
  for (const [key, payload] of Object.entries(state.details || {})) {
    const [symbol, source] = key.split('|');
    if (def.symbols.includes(symbol)) rows.push({ symbol, source, payload });
  }
  return rows;
}

function detailBlock(def, items) {
  const multiple = items.length > 1;
  return items.map(({ symbol, source, payload }) => {
    if (!payload) return '';
    const p = payload;
    const head = multiple ? `<h4>${esc(source)}</h4>` : '';
    let body = '';
    const note = p.note ? `<div class="detail-note">${esc(p.note)}</div>` : '';

    if (def.key === 'taiyin') {
      body += note;
      if (source === 'OpenRouter') {
        if (p.vendors?.length) {
          body += `<div class="chips">${p.vendors.map((v) => `<span>${esc(v.vendor)} · ${esc(v.count)}</span>`).join('')}</div>`;
        }
        if (p.newest?.length) {
          body += `<h4>最新模型</h4>` + table(['模型', '输入 USD/百万', '输出 USD/百万', 'ctx token'], p.newest.map((m) => [
            esc(m.name || m.model_id),
            esc(m.prompt_usd_per_mtok == null ? '—' : fmtNumber(m.prompt_usd_per_mtok)),
            esc(m.completion_usd_per_mtok == null ? '—' : fmtNumber(m.completion_usd_per_mtok)),
            esc(m.context_length == null ? '—' : m.context_length)
          ]));
        }
        if (p.priceChanges?.length) {
          body += `<h4>价变</h4>` + table(['模型', '字段', '旧', '新', '变化'], p.priceChanges.map((c) => [
            esc(c.name || c.model_id), esc(c.field), esc(fmtNumber(c.old)), esc(fmtNumber(c.new)), esc(`${c.pct.toFixed(1)}%`)
          ]));
        }
      } else if (source === '中转哨塔') {
        body += `<h4>站点</h4>` + table(['站点', '入口', '正常', '组', '请求', '消耗', '数据'], (p.sites || []).map((s) => [
          esc(s.site), esc(s.base), esc(s.ok ? '是' : '否'), esc(s.groupCount ?? '—'), esc(s.today_requests ?? '—'), esc(s.today_cost ?? '—'), esc(s.ts || '—')
        ]));
        if (p.changes?.length) {
          body += `<h4>倍率变动</h4>` + table(['时间', '站点', '分组', '旧', '新'], p.changes.map((c) => [
            esc(c.ts), esc(c.site), esc(c.group), esc(c.old), esc(c.new)
          ]));
        }
        if (p.groups?.length) {
          body += `<h4>分组倍率</h4>` + table(['站点', '分组', '倍率', '平台', '状态'], p.groups.map((g) => [
            esc(g.site), esc(g.group), esc(g.ratio), esc(g.platform || '—'), esc(g.status || '—')
          ]));
        }
      }
    } else if (def.key === 'taiyang') {
      body += `${note}<div class="detail-note">状态：${esc(p.status || '—')}${p.description ? ' — ' + esc(p.description) : ''}</div>`;
      const links = [];
      if (p.statusUrl) links.push(['状态页', p.statusUrl]);
      if (p.pricingUrl) links.push(['价目', p.pricingUrl]);
      if (p.newsUrl) links.push(['发布', p.newsUrl]);
      if (links.length) {
        body += `<div class="links">${links.map(([label, href]) => `<a href="${esc(href)}" target="_blank" rel="noreferrer">${esc(label)} ↗</a>`).join('')}</div>`;
      }
    } else if (def.key === 'qunxing') {
      body += note;
      if (p.recentChanges?.length) {
        body += table(['时间', '商品', '商家', '旧价', '新价', '变化'], p.recentChanges.map((c) => [
          esc(fmtTime(c.ts)), esc(c.product), esc(c.merchant), esc(c.oldPrice), esc(c.newPrice), esc(`${c.deltaPct?.toFixed(1) ?? '—'}%`)
        ]));
      }
    } else if (def.key === 'jvvshe') {
      body += note;
      const g = p.group || {};
      const c = p.channel || {};
      body += `<div class="detail-note">群：${esc(g.handle || '—')} · ${esc(g.title || '—')} · 成员 ${esc(g.members ?? '—')} · 在线 ${esc(g.online ?? '—')}</div>`;
      body += `<div class="detail-note">频道：${esc(c.handle || '—')} · 订阅 ${esc(c.subscribers ?? '—')} · 近期消息 ${esc(c.messageCount ?? '—')} · 最新 ${esc(c.latestTime || '—')}</div>`;
      if (p.bot?.exists) {
        body += `<div class="detail-note">纸飞机机器人库：用户 ${esc(p.bot.users ?? '—')} · 群 ${esc(p.bot.chats ?? '—')} · 订单 ${esc(p.bot.orders ?? '—')}</div>`;
      }
      if (c.recentMessages?.length) {
        body += `<h4>最近公开消息</h4>` + table(['时间', '文本', '浏览'], c.recentMessages.map((m) => [
          esc(m.datetime ? fmtTime(m.datetime) : '—'), esc(m.text || ''), esc(m.views ?? '—')
        ]));
      }
      if (p.errors?.length) body += `<div class="detail-note">缺口：${esc(p.errors.join('；'))}</div>`;
    } else if (def.key === 'tiandi') {
      body += note;
      if (p.series?.length) {
        body += table(['指标', '值', '单位', '数据日期', '变换'], p.series.map((s) => [
          esc(s.label), esc(fmtNumber(s.value)), esc(s.unit), esc(s.latestDate), esc(s.transform === 'yoy' ? '同比' : '最新值')
        ]));
      }
      if (p.errors?.length) body += `<div class="detail-note">缺口：${esc(p.errors.join('；'))}</div>`;
    } else if (def.key === 'siji') {
      body += note;
      body += `<div class="detail-note">今日：${esc(p.today || '—')} · ${esc(p.season || '—')} · Q${esc(p.quarter ?? '—')} · ${esc(p.weekday || '—')}</div>`;
      body += `<div class="detail-note">今日节假日：${esc(p.active?.name || '工作日')}${p.next ? ` · 下一节假日：${esc(p.next.start)} ${esc(p.next.name)}（${esc(p.daysToNext)} 天）` : ''}</div>`;
      body += `<div class="detail-note">已公布年份：${esc((p.years || []).join('、') || '无')}</div>`;
    } else if (def.key === 'tian') {
      body += note;
      body += `<div class="links"><a href="${esc(p.siteUrl || 'https://krysuyvovnonnece.cn/')}" target="_blank" rel="noreferrer">津梁 ↗</a></div>`;
      if (p.probes?.length) {
        body += table(['端点', '可读', '返回'], p.probes.map((x) => [
          esc(x.endpoint), esc(x.ok ? '是' : '否'), esc(x.ok ? `可读 ${x.length} 字` : x.error)
        ]));
      }
    } else {
      body += `<pre>${esc(JSON.stringify(p, null, 2))}</pre>`;
    }

    return `<div class="detail-block">${head}${body}</div>`;
  }).join('');
}

function detailHtml(def, state) {
  const items = detailRowsFor(def, state);
  const blocks = detailBlock(def, items);
  if (!blocks) return '';
  return `<details class="card-details" data-key="${esc(def.key)}"><summary>明细</summary><div class="detail-block">${blocks}</div></details>`;
}

function readingsFor(def, state) {
  return state.readings.filter((r) => def.symbols.includes(r.symbol))
    .filter((r) => !(def.key === 'tian' && r.source === '津梁' && String(r.metric).startsWith('/')));
}

function renderMetricRows(def, state) {
  const rows = readingsFor(def, state);
  if (!rows.length) return `<div class="empty">${def.key === 'tian' ? '此地尚未落笔；暂借手记，或待津梁后台。' : '暂无读数。'}</div>`;
  const counts = {};
  for (const r of rows) counts[r.metric] = (counts[r.metric] || 0) + 1;
  return `<div class="metrics">${rows.map((r) => {
    const label = counts[r.metric] > 1 ? `${r.metric} · ${r.source}` : r.metric;
    const isText = r.value_num === null || r.value_num === undefined;
    return `<div class="metric"><div class="metric-label">${esc(label)}<span class="metric-nature">${esc(r.nature || '')}</span></div><div class="metric-value ${isText ? 'text' : ''}">${esc(fmtValue(r))}${r.unit ? `<span class="metric-unit">${esc(r.unit)}</span>` : ''}</div></div>`;
  }).join('')}</div>`;
}

function renderSources(def, state) {
  const runs = state.runs.filter((r) => def.symbols.includes(r.symbol));
  const manual = state.readings.some((r) => def.symbols.includes(r.symbol) && r.source === '手记');
  const rows = runs.map((r) => `<div class="source-line"><span class="status ${statusClass(r.status)}">${esc(r.status)}</span><span class="source-name">${esc(r.source)}</span><span class="source-msg">${esc(r.message || '')}</span><span class="source-time">${esc(fmtTime(r.ts))}</span></div>`);
  if (manual) rows.push(`<div class="source-line"><span class="status st-note">手记</span><span class="source-name">手记</span><span class="source-msg">人工补入</span></div>`);
  if (!rows.length) rows.push(`<div class="source-line"><span class="status st-wait">待</span><span class="source-msg">尚未观得</span></div>`);
  return `<div class="sources">${rows.join('')}</div>`;
}

function renderCards(state) {
  const openKeys = new Set([...document.querySelectorAll('#cards details.card-details[open]')].map((d) => d.dataset.key));
  const html = CARD_DEFS.map((def) => {
    const detail = detailHtml(def, state);
    return `<article class="card ${def.roleClass === 'main' ? 'primary' : ''} ${def.key === 'tian' ? 'field' : ''}">
      <div class="card-head"><span class="symbol">${esc(def.title)}</span><span class="badge ${def.roleClass || ''}">${esc(def.role)}</span></div>
      <div class="card-sub">${esc(def.sub)}</div>
      ${renderMetricRows(def, state)}
      ${renderSources(def, state)}
      ${linksHtml(def)}
      ${detail}
    </article>`;
  }).join('');
  const container = el('cards');
  container.innerHTML = html;
  for (const d of container.querySelectorAll('details.card-details')) {
    if (openKeys.has(d.dataset.key)) d.setAttribute('open', '');
  }
}

function renderJieqi(state) {
  const items = state.jieqi || [];
  if (!items.length) {
    el('jieqi-list').innerHTML = `<div class="empty">尚无节气。风未起，候未至。</div>`;
    return;
  }
  el('jieqi-list').innerHTML = items.map((j) => `<div class="jieqi-item sev-${esc(j.severity ?? 1)}">
    <div class="jieqi-top"><span class="jieqi-title">${esc(j.title)}</span><span class="jieqi-symbol">${esc(j.symbol || '')}</span><span class="jieqi-time">${esc(fmtTime(j.ts))}</span></div>
    <div class="jieqi-detail">${esc(j.detail || '')}</div>
  </div>`).join('');
}

function renderProduction(state) {
  const items = state.production || [];
  if (!items.length) {
    el('production-list').innerHTML = `<div class="empty">尚无一笔。抱之事，于此落墨。</div>`;
    return;
  }
  el('production-list').innerHTML = items.map((p) => `<div class="prod-item">
    <div class="prod-top"><span>${esc(p.date)}</span>${p.channel ? `<span>${esc(p.channel)}</span>` : ''}${p.ref_code ? `<span>凭码 ${esc(p.ref_code)}</span>` : ''}</div>
    <div class="prod-action">${esc(p.action)}</div>
    <div class="prod-meta">${p.use_value ? `使用价值：${esc(p.use_value)}` : ''}${p.exchange_value != null ? `　交换价值：¥${esc(fmtNumber(p.exchange_value))}` : ''}${p.note ? `　${esc(p.note)}` : ''}</div>
  </div>`).join('');
}

function render(state) {
  const collect = el('collect-state');
  collect.className = 'collect-state' + (state.collecting ? ' busy' : '');
  if (state.collecting) {
    collect.innerHTML = '<span class="dot"></span>观象中……';
  } else {
    const counts = {};
    for (const r of state.runs) counts[r.status] = (counts[r.status] || 0) + 1;
    collect.innerHTML = `<span class="dot"></span>已观 · ${esc(Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' / ') || '尚无观得')}`;
  }
  el('last-collect').textContent = state.lastCollectAt ? `上一观 ${fmtTime(state.lastCollectAt)}` : '尚未观';
  el('refresh-btn').disabled = Boolean(state.collecting);
  el('refresh-btn').textContent = state.collecting ? '观象中…' : '再观';
  if (!el('prod-date').value && state.today) el('prod-date').value = state.today;
  renderCards(state);
  renderJieqi(state);
  renderProduction(state);
}

async function load() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    state = await res.json();
    render(state);
    clearTimeout(timer);
    timer = setTimeout(load, state.collecting ? 1500 : 30000);
  } catch (e) {
    console.error(e);
    el('collect-state').innerHTML = `<span class="dot" style="background:var(--bad)"></span>未得消息：${esc(e.message || e)}`;
    clearTimeout(timer);
    timer = setTimeout(load, 5000);
  }
}

function tick() {
  const now = new Date();
  el('clock').textContent = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(now);
}

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}

function wireForms() {
  el('refresh-btn').addEventListener('click', async () => {
    try {
      el('refresh-btn').disabled = true;
      el('refresh-btn').textContent = '观象中…';
      await postJson('/api/refresh', {});
      await load();
    } catch (e) {
      el('collect-state').innerHTML = `<span class="dot" style="background:var(--bad)"></span>再观未成：${esc(e.message || e)}`;
    }
  });

  el('production-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = el('production-msg');
    msg.textContent = '';
    msg.classList.remove('error');
    const body = {
      date: el('prod-date').value,
      channel: el('prod-channel').value,
      action: el('prod-action').value,
      useValue: el('prod-use').value,
      exchangeValue: el('prod-exchange').value,
      refCode: el('prod-ref').value,
      note: el('prod-note').value
    };
    try {
      await postJson('/api/production', body);
      el('prod-action').value = '';
      el('prod-use').value = '';
      el('prod-exchange').value = '';
      el('prod-ref').value = '';
      el('prod-note').value = '';
      msg.textContent = '已记入。';
      await load();
    } catch (e) {
      msg.textContent = e.message || '写入失败';
      msg.classList.add('error');
    }
  });

  el('manual-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = el('manual-msg');
    msg.textContent = '';
    msg.classList.remove('error');
    const body = {
      symbol: el('manual-symbol').value,
      metric: el('manual-metric').value,
      value: el('manual-value').value,
      unit: el('manual-unit').value,
      nature: el('manual-nature').value,
      detail: el('manual-detail').value
    };
    try {
      await postJson('/api/manual', body);
      el('manual-metric').value = '';
      el('manual-value').value = '';
      el('manual-detail').value = '';
      msg.textContent = '已记入手记。';
      await load();
    } catch (e) {
      msg.textContent = e.message || '写入失败';
      msg.classList.add('error');
    }
  });
}

function initStarfield() {
  const canvas = document.getElementById('starfield');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const palette = ['231,212,162', '226,236,238', '159,196,207', '246,235,198'];
  let width = 0;
  let height = 0;
  let stars = [];
  let raf = null;

  function build() {
    const count = Math.min(280, Math.max(90, Math.floor((width * height) / 9000)));
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.25 + 0.25,
      base: Math.random() * 0.42 + 0.18,
      amp: Math.random() * 0.32 + 0.08,
      speed: Math.random() * 0.0014 + 0.0005,
      drift: Math.random() * 0.00018 + 0.00005,
      phase: Math.random() * Math.PI * 2,
      color: palette[Math.floor(Math.random() * palette.length)]
    }));
  }

  function draw(t = 0) {
    ctx.clearRect(0, 0, width, height);
    for (const s of stars) {
      const alpha = Math.max(0.06, Math.min(0.92, s.base + Math.sin(t * s.speed + s.phase) * s.amp));
      const x = s.x + Math.sin(t * s.drift + s.phase) * 2.2;
      const y = s.y + Math.cos(t * s.drift * 0.7 + s.phase) * 1.8;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${s.color},${alpha})`;
      ctx.fill();
      if (s.r > 1.1) {
        ctx.beginPath();
        ctx.arc(x, y, s.r * 2.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.color},${alpha * 0.08})`;
        ctx.fill();
      }
    }
  }

  function loop(t) {
    draw(t);
    raf = requestAnimationFrame(loop);
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
    if (reduce) draw(0);
  }

  resize();
  if (!reduce) {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    resize();
    if (!reduce) raf = requestAnimationFrame(loop);
  });
}

tick();
setInterval(tick, 1000);
initStarfield();
wireForms();
load();
