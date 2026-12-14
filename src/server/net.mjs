import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import net from 'node:net';

const execFileP = promisify(execFile);
const CURL = process.platform === 'win32' ? 'curl.exe' : 'curl';
const proxyCache = new Map();

async function proxyReachable(proxy) {
  if (!proxy) return false;
  const hit = proxyCache.get(proxy);
  if (hit && Date.now() - hit.at < 30000) return hit.ok;
  let u;
  try { u = new URL(proxy); } catch { return false; }
  const ok = await new Promise((resolve) => {
    const socket = net.connect({ host: u.hostname, port: Number(u.port), timeout: 800 });
    const done = (value) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
  proxyCache.set(proxy, { ok, at: Date.now() });
  return ok;
}

async function direct(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'lifa/0.1 (+local observation)' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

async function viaCurl(url, proxy, timeoutMs) {
  if (!proxy) throw new Error('未配置代理');
  const args = [
    '-sS', '-L',
    '--max-time', String(Math.ceil(timeoutMs / 1000)),
    '-x', proxy,
    '-A', 'lifa/0.1 (+local observation)',
    url
  ];
  const { stdout } = await execFileP(CURL, args, {
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
    windowsHide: true
  });
  return stdout;
}

/**
 * 先按规定顺序取网页；网络失败时自动换另一条路。
 * preferProxy=true: 先走代理再直连；false: 先直连再走代理。
 */
export async function getText(url, { proxy = null, preferProxy = false, timeoutMs = 20000 } = {}) {
  const attempts = [];
  const directAttempt = () => direct(url, timeoutMs);
  const proxyAttempt = () => viaCurl(url, proxy, timeoutMs);
  const proxyOpen = proxy ? await proxyReachable(proxy) : false;
  if (preferProxy && proxy && proxyOpen) {
    attempts.push(proxyAttempt, directAttempt);
  } else if (!preferProxy) {
    attempts.push(directAttempt);
    if (proxy && proxyOpen) attempts.push(proxyAttempt);
  } else {
    attempts.push(directAttempt);
  }

  let lastError = null;
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('网络失败');
}

export async function getJson(url, opts = {}) {
  const text = await getText(url, opts);
  return JSON.parse(text);
}

export function todayShanghai(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(date);
}

export function shanghaiDateTime(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  }).format(date).replace(' ', 'T') + '+08:00';
}

export function daysBetween(isoA, isoB = new Date().toISOString()) {
  const a = new Date(isoA);
  const b = new Date(isoB);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.max(0, (b.getTime() - a.getTime()) / 86400000);
}
