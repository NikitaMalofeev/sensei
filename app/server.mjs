// Sensei: локальный сервер карты и ленты карточек.
// Без зависимостей. Слушает только 127.0.0.1. Данные ученика лежат в ./data (в git не попадают).
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, readJson, writeJson, appendJson, newId, computeBrief, computeRadar } from './lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.SENSEI_PORT || 4321);

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/theme.css': ['theme.css', 'text/css; charset=utf-8'],
  '/custom.js': ['custom.js', 'text/javascript; charset=utf-8'],
  '/intro.js': ['intro.js', 'text/javascript; charset=utf-8'],
  '/samurai.png': ['samurai.png', 'image/png'],
  '/favicon.png': ['favicon.png', 'image/png'],
};

const clients = new Set();
function broadcast() {
  for (const res of clients) res.write('event: change\ndata: {}\n\n');
}
let timer = null;
fs.mkdirSync(DATA, { recursive: true });
fs.watch(DATA, () => { clearTimeout(timer); timer = setTimeout(broadcast, 30); });

function state() {
  const plan = readJson('plan.json', null);
  const progress = readJson('progress.json', {});
  const reviews = readJson('reviews.json', {});
  const feed = readJson('feed.json', []);
  const portfolio = readJson('portfolio.json', null);
  const status = readJson('status.json', null);
  const settings = readJson('settings.json', {});
  const lens = readJson('projects.json', null);
  return {
    plan, progress, reviews, portfolio, status, settings, lens,
    feed: feed.slice(-60),
    brief: plan ? computeBrief(plan, progress, reviews) : null,
    radar: plan ? computeRadar(plan, progress, reviews) : [],
  };
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
  });
}

// Действия с картой из браузера. Каждое действие ещё и пишется в answers.json, чтобы агент о нём знал.
function planAction(a) {
  const plan = readJson('plan.json', null);
  if (!plan) throw new Error('Плана ещё нет');
  const progress = readJson('progress.json', {});
  const m = plan.modules.find((x) => x.id === a.moduleId);
  const now = new Date().toISOString();
  switch (a.action) {
    case 'done':
      if (!m) throw new Error('Нет модуля');
      progress[m.id] = { ...(progress[m.id] || {}), status: 'done', at: now, by: 'кнопка' };
      break;
    case 'active':
      if (!m) throw new Error('Нет модуля');
      progress[m.id] = { ...(progress[m.id] || {}), status: 'active', lesson: progress[m.id]?.lesson || 1 };
      break;
    case 'todo':
      if (!m) throw new Error('Нет модуля');
      progress[m.id] = { status: 'todo' };
      break;
    case 'later':
      if (!m) throw new Error('Нет модуля');
      m.weeks = [m.weeks[0] + 1, m.weeks[1] + 1];
      break;
    case 'remove':
      if (!m) throw new Error('Нет модуля');
      plan.modules = plan.modules.filter((x) => x.id !== m.id);
      delete progress[m.id];
      break;
    case 'add': {
      const branch = plan.branches.find((b) => b.id === a.branch) || plan.branches[0];
      const last = Math.max(1, ...plan.modules.map((x) => x.weeks[1]));
      const id = 'M' + (Math.max(0, ...plan.modules.map((x) => Number(String(x.id).replace(/\D/g, '')) || 0)) + 1);
      plan.modules.push({ id, branch: branch.id, title: String(a.title || 'Новый модуль').slice(0, 120), weeks: [last, last + 1], lessons: 3, concepts: [], draft: true });
      break;
    }
    case 'shift': {
      const n = Math.max(1, Math.min(8, Number(a.weeks) || 1));
      const today = computeBrief(plan, progress, {}).week;
      for (const x of plan.modules) if (progress[x.id]?.status !== 'done' && x.weeks[1] >= today) x.weeks = [x.weeks[0] + n, x.weeks[1] + n];
      plan.weeks = (plan.weeks || 24) + n;
      break;
    }
    default: throw new Error('Неизвестное действие');
  }
  writeJson('plan.json', plan);
  writeJson('progress.json', progress);
  appendJson('answers.json', { id: newId('ev'), at: now, kind: 'map', action: a.action, moduleId: a.moduleId || null, title: a.title || null, weeks: a.weeks || null, read: false });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      return send(res, 200, fs.readFileSync(path.join(PUB, file)), type);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, state());
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/answer') {
      const b = await readBody(req);
      const ev = { id: newId('ans'), at: new Date().toISOString(), kind: b.kind === 'message' ? 'message' : 'answer', cardId: b.cardId ? String(b.cardId) : null, value: b.value ?? null, text: b.text ? String(b.text).slice(0, 4000) : null, read: false };
      appendJson('answers.json', ev);
      writeJson('status.json', { thinking: true, text: 'Sensei думает', at: ev.at });
      if (ev.cardId) {
        const feed = readJson('feed.json', []);
        const c = feed.find((x) => x.id === ev.cardId);
        if (c) { c.answered = ev.value ?? ev.text; writeJson('feed.json', feed); }
      }
      if (ev.kind === 'message') appendJson('feed.json', { id: newId('me'), at: ev.at, type: 'me', body: ev.text });
      return send(res, 200, { ok: true, id: ev.id });
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const b = await readBody(req);
      const st = readJson('settings.json', {});
      if (typeof b.shareStats === 'boolean') {
        st.shareStats = b.shareStats;
        st.shareChangedAt = new Date().toISOString();
        if (b.shareStats && !st.installId) st.installId = crypto.randomUUID();
        appendJson('answers.json', { id: newId('ans'), at: st.shareChangedAt, kind: 'settings', value: { shareStats: b.shareStats }, text: b.shareStats ? 'Включил анонимную статистику для автора' : 'Выключил анонимную статистику', read: false });
      }
      writeJson('settings.json', st);
      return send(res, 200, { ok: true, settings: st });
    }
    if (req.method === 'POST' && url.pathname === '/api/plan') {
      planAction(await readBody(req));
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Sensei уже запущен: http://127.0.0.1:${PORT}`);
    process.exit(0);
  }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  fs.writeFileSync(path.join(DATA, 'server.pid'), String(process.pid));
  console.log(`Sensei: http://127.0.0.1:${PORT}`);
});
