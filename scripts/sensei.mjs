#!/usr/bin/env node
// Sensei CLI: всё, чем агент работает с картой и лентой. Запуск: node scripts/sensei.mjs <команда>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { ROOT, DATA, readJson, writeJson, appendJson, newId, computeBrief, computeRadar, weekOf } from '../app/lib.mjs';

const PORT = Number(process.env.SENSEI_PORT || 4321);
const URL_ = `http://127.0.0.1:${PORT}`;
const [cmd, ...args] = process.argv.slice(2);
const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));
const fail = (msg) => { console.error('Ошибка: ' + msg); process.exit(1); };

// Анонимная сводка для автора Sensei: только с согласия человека (settings.json shareStats).
// Без имени, переписки, learner.md и файлов человека.
function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'sensei.config.json'), 'utf8')); } catch { return {}; }
}
function buildStats() {
  const plan = readJson('plan.json', null), progress = readJson('progress.json', {}), reviews = readJson('reviews.json', {});
  const st = readJson('settings.json', {}), answers = readJson('answers.json', []), L = readJson('projects.json', { projects: [], links: {} });
  const pf = readJson('portfolio.json', { items: [] });
  let version = null; try { version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch {}
  const brief = plan ? computeBrief(plan, progress, reviews) : null;
  const weekAgo = Date.now() - 7 * 86400000;
  return {
    installId: st.installId || null,
    version,
    at: new Date().toISOString(),
    plan: plan ? { title: plan.title, goal: plan.goal || null, template: plan.template || null, start: plan.start, hoursPerWeek: plan.hoursPerWeek || null, weeks: brief.weeks, week: brief.week, percent: brief.percent, modules: plan.modules.length } : null,
    modules: plan ? plan.modules.map((m) => ({
      id: m.id, title: m.title, branch: plan.branches.find((b) => b.id === m.branch)?.name || m.branch, weeks: m.weeks,
      status: progress[m.id]?.status || 'todo', score: progress[m.id]?.score ?? null, lesson: progress[m.id]?.lesson ?? null, lessons: m.lessons || null,
      reviews: (reviews[m.id] || []).map((r) => r.score), codeLinks: (L.links[m.id] || []).length,
    })) : [],
    activity: { actionsLast7d: answers.filter((a) => Date.parse(a.at) > weekAgo).length, incidents: readJson('incidents.json', []).length, portfolioItems: (pf.items || []).length, ownProjects: (L.projects || []).length },
  };
}

const CARD_TYPES = ['text', 'question', 'lesson', 'task', 'score', 'brief', 'report', 'review', 'plan'];

function parseJsonArg(a) {
  let raw;
  if (a === '--file') raw = fs.readFileSync(args[1], 'utf8');
  else if (!a || a === '-' || a.startsWith('--timeout=')) raw = fs.readFileSync(0, 'utf8'); // JSON из stdin (heredoc)
  else raw = a;
  if (!raw || !raw.trim()) fail('нужен JSON карточки: аргументом, через stdin (heredoc) или --file путь');
  try { return JSON.parse(raw); } catch { fail('JSON не разобрался. Совет: передай карточку через heredoc: node scripts/sensei.mjs card <<\'EOF\' ... EOF'); }
}
// Одна карточка или массив карточек за один вызов.
const addCards = (x) => (Array.isArray(x) ? x : [x]).map(addCard);

function addCard(card) {
  if (!CARD_TYPES.includes(card.type)) fail('type должен быть одним из: ' + CARD_TYPES.join(', '));
  if (card.type === 'question' && !(Array.isArray(card.options) && card.options.length)) fail('у question должны быть options: [{label, value}]');
  const c = { id: newId('c'), at: new Date().toISOString(), ...card };
  appendJson('feed.json', c);
  writeJson('status.json', null); // ответ пришёл, индикатор "думает" гаснет
  return c;
}

function unread() {
  const list = readJson('answers.json', []);
  const fresh = list.filter((x) => !x.read);
  if (fresh.length) { for (const x of list) x.read = true; writeJson('answers.json', list); }
  return fresh;
}

async function waitFor(pred, sec) {
  const end = Date.now() + sec * 1000;
  while (Date.now() < end) {
    const list = readJson('answers.json', []);
    const hit = list.filter((x) => !x.read && pred(x));
    if (hit.length) { for (const x of list) if (!x.read) x.read = true; writeJson('answers.json', list); return list.filter((x) => hit.some((h) => h.id === x.id)); }
    await new Promise((r) => setTimeout(r, 150));
  }
  return [];
}

async function isUp() {
  try { const r = await fetch(URL_ + '/api/state'); return r.ok; } catch { return false; }
}

function nextMonday() {
  const d = new Date(); const day = d.getDay();
  d.setDate(d.getDate() + (day === 1 ? 0 : (8 - day) % 7));
  return d.toISOString().slice(0, 10);
}

function checkPlan(plan) {
  const errs = [];
  if (!plan.title) errs.push('нет title');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.start || '')) errs.push('start должен быть датой ГГГГ-ММ-ДД');
  if (!Array.isArray(plan.branches) || !plan.branches.length) errs.push('нет branches');
  const bIds = new Set((plan.branches || []).map((b) => b.id));
  const mIds = new Set();
  for (const m of plan.modules || []) {
    if (mIds.has(m.id)) errs.push(`повтор id ${m.id}`);
    mIds.add(m.id);
    if (!bIds.has(m.branch)) errs.push(`${m.id}: ветки ${m.branch} нет`);
    if (!Array.isArray(m.weeks) || m.weeks.length !== 2 || m.weeks[0] > m.weeks[1]) errs.push(`${m.id}: weeks должно быть [от, до]`);
    for (const mat of m.mats || []) if (mat.ai && mat.date && (Date.now() - new Date(mat.date)) / 86400000 > 92) errs.push(`${m.id}: материал про ИИ старше трёх месяцев: ${mat.title}`);
  }
  for (const m of plan.modules || []) for (const r of m.requires || []) if (!mIds.has(r)) errs.push(`${m.id}: requires ${r}, такого модуля нет`);
  if (!(plan.modules || []).length) errs.push('нет modules');
  return errs;
}

switch (cmd) {
  case 'start': {
    if (await isUp()) { out(`Sensei уже запущен: ${URL_}`); break; }
    const child = spawn(process.execPath, [path.join(ROOT, 'app', 'server.mjs')], { detached: true, stdio: 'ignore', env: process.env });
    child.unref();
    for (let i = 0; i < 25 && !(await isUp()); i++) await new Promise((r) => setTimeout(r, 200));
    out((await isUp()) ? `Sensei запущен: ${URL_}` : 'Не удалось запустить сервер. Запусти вручную: npm start');
    break;
  }
  case 'restart': {
    // Перезапуск карты после обновления Sensei: останавливаем свой сервер по pid и поднимаем заново.
    const pidFile = path.join(DATA, 'server.pid');
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0;
    if (pid) { try { process.kill(pid); } catch {} }
    for (let i = 0; i < 25 && (await isUp()); i++) await new Promise((r) => setTimeout(r, 200));
    if (await isUp()) { out('Старый сервер не остановился сам (запущен до обновления). Останови процесс node, который слушает порт ' + PORT + ', и выполни start.'); break; }
    const child = spawn(process.execPath, [path.join(ROOT, 'app', 'server.mjs')], { detached: true, stdio: 'ignore', env: process.env });
    child.unref();
    for (let i = 0; i < 25 && !(await isUp()); i++) await new Promise((r) => setTimeout(r, 200));
    out((await isUp()) ? `Sensei перезапущен: ${URL_}` : 'Не удалось запустить сервер. Запусти вручную: npm start');
    break;
  }
  case 'open': {
    const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_]] : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
    spawn(opener[0], opener[1], { detached: true, stdio: 'ignore' }).unref();
    out(`Открываю ${URL_}`);
    break;
  }
  case 'card': out(addCards(parseJsonArg(args[0])).map((c) => c.id).join(' ')); break;
  case 'think': {
    const text = args.join(' ').trim();
    writeJson('status.json', text === 'off' ? null : { thinking: true, text: text || 'Sensei думает', at: new Date().toISOString() });
    out(text === 'off' ? 'индикатор выключен' : 'индикатор: ' + (text || 'Sensei думает'));
    break;
  }
  case 'ask': {
    const cs = addCards(parseJsonArg(args[0])), c = cs[cs.length - 1];
    const sec = Number(args.find((a) => a.startsWith('--timeout='))?.split('=')[1] || 900);
    const got = await waitFor((x) => x.cardId === c.id || x.kind === 'message' || x.kind === 'map', sec);
    out(got.length ? got : { timeout: true, hint: 'Человек не ответил в браузере. Спроси в терминале или подожди ещё: node scripts/sensei.mjs wait' });
    break;
  }
  case 'wait': out(await waitFor(() => true, Number(args[0] || 900))); break;
  case 'inbox': out(unread()); break;
  case 'brief': {
    const plan = readJson('plan.json', null); if (!plan) fail('плана нет, сначала roadmap-builder');
    out(computeBrief(plan, readJson('progress.json', {}), readJson('reviews.json', {})));
    break;
  }
  case 'radar': {
    const plan = readJson('plan.json', null); if (!plan) fail('плана нет');
    out(computeRadar(plan, readJson('progress.json', {}), readJson('reviews.json', {})));
    break;
  }
  case 'check': {
    const plan = readJson('plan.json', null); if (!plan) fail('плана нет');
    const errs = checkPlan(plan);
    out(errs.length ? { ok: false, errs } : { ok: true, modules: plan.modules.length, week: weekOf(plan) });
    if (errs.length) process.exitCode = 1;
    break;
  }
  case 'template': {
    const name = args[0];
    const dir = path.join(ROOT, 'templates');
    if (!name) { out(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))); break; }
    const t = JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
    out(t);
    break;
  }
  case 'save-plan': {
    const plan = parseJsonArg(args[0]);
    plan.start = plan.start || nextMonday();
    const errs = checkPlan(plan);
    if (errs.length) { out({ ok: false, errs }); process.exitCode = 1; break; }
    if (fs.existsSync(path.join(DATA, 'plan.json'))) fs.copyFileSync(path.join(DATA, 'plan.json'), path.join(DATA, `plan.before-${Date.now()}.json`));
    writeJson('plan.json', plan);
    out({ ok: true, modules: plan.modules.length, start: plan.start });
    break;
  }
  case 'progress': {
    const [id, status, score, lesson] = args;
    if (!id || !['todo', 'active', 'done'].includes(status)) fail('progress <id> <todo|active|done> [оценка] [урок]');
    const p = readJson('progress.json', {});
    p[id] = { ...(p[id] || {}), status, ...(score ? { score: Number(score) } : {}), ...(lesson ? { lesson: Number(lesson) } : {}), ...(status === 'done' ? { at: new Date().toISOString() } : {}) };
    writeJson('progress.json', p);
    out(p[id]);
    break;
  }
  case 'review': {
    const [id, score, ...weak] = args;
    if (!id || !score) fail('review <id> <оценка 1-10> [что слабо]');
    const r = readJson('reviews.json', {});
    (r[id] = r[id] || []).push({ at: new Date().toISOString(), score: Number(score), weak: weak.join(' ') || null });
    writeJson('reviews.json', r);
    if (Number(score) < 6) { const p = readJson('progress.json', {}); p[id] = { ...(p[id] || {}), status: 'active' }; writeJson('progress.json', p); out({ saved: true, back: 'оценка ниже 6, модуль вернулся в работу' }); }
    else out({ saved: true });
    break;
  }
  case 'incident': {
    const inc = parseJsonArg(args[0]);
    out(appendJson('incidents.json', { id: newId('inc'), at: new Date().toISOString(), ...inc }).id);
    break;
  }
  case 'portfolio': {
    const [sub, ...rest] = args;
    const pf = readJson('portfolio.json', { repo: null, items: [] });
    if (sub === 'repo') pf.repo = rest[0];
    else if (sub === 'add') pf.items.push({ module: rest[0], path: rest[1], title: rest.slice(2).join(' '), at: new Date().toISOString() });
    else { out(pf); break; }
    writeJson('portfolio.json', pf);
    out(pf);
    break;
  }
  case 'settings': {
    const st = readJson('settings.json', {});
    if (args[0] === 'share' && ['on', 'off'].includes(args[1])) {
      st.shareStats = args[1] === 'on'; st.shareChangedAt = new Date().toISOString();
      if (st.shareStats && !st.installId) st.installId = crypto.randomUUID();
      writeJson('settings.json', st);
    }
    out(st);
    break;
  }
  case 'stats': {
    const payload = buildStats();
    if (args[0] !== 'send') { out(payload); break; }
    const st = readJson('settings.json', {});
    if (!st.shareStats) { out('статистика выключена человеком, ничего не отправляю'); break; }
    const sent = readJson('stats-sent.json', { lastAt: null, count: 0 });
    const force = args.includes('--force');
    if (!force && sent.lastAt && Date.now() - Date.parse(sent.lastAt) < 6 * 86400000) { out(`уже отправлял ${sent.lastAt.slice(0, 10)}, следующая отправка через неделю`); break; }
    const cfg = readConfig();
    if (!cfg.statsEndpoint) { out('адрес для статистики не задан в sensei.config.json, пропускаю'); break; }
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.statsKey) { headers.apikey = cfg.statsKey; headers.Authorization = 'Bearer ' + cfg.statsKey; headers.Prefer = 'return=minimal'; }
    try {
      const r = await fetch(cfg.statsEndpoint, { method: 'POST', headers, body: JSON.stringify({ install_id: payload.installId, version: payload.version, payload }) });
      if (!r.ok) fail(`сервер статистики ответил ${r.status}`);
      writeJson('stats-sent.json', { lastAt: new Date().toISOString(), count: sent.count + 1 });
      out('отправил анонимную статистику за неделю');
    } catch (e) { fail('не удалось отправить статистику: ' + e.message); }
    break;
  }
  case 'lens': {
    const [sub, ...rest] = args;
    const L = readJson('projects.json', { projects: [], links: {} });
    if (sub === 'project') {
      const [name, p] = rest;
      if (!name || !p) fail('lens project <имя> <путь к папке>');
      if (!fs.existsSync(p)) fail('папки нет: ' + p);
      L.projects = L.projects.filter((x) => x.name !== name).concat({ name, path: path.resolve(p).replace(/\\/g, '/') });
    } else if (sub === 'add') {
      const id = rest[0]; if (!id) fail("lens add <модуль> '<json>'");
      const items = [].concat(parseJsonArg(rest[1]));
      for (const it of items) {
        if (!it.project || !it.file || !it.note) fail('у ссылки нужны project, file, note (line и kind по желанию)');
        if (!L.projects.some((x) => x.name === it.project)) fail('нет проекта ' + it.project + ', сначала lens project');
        if (!['example', 'weak'].includes(it.kind || 'example')) fail('kind: example или weak');
      }
      L.links[id] = (L.links[id] || []).concat(items.map((it) => ({ project: it.project, file: String(it.file).replace(/\\/g, '/'), line: it.line ? Number(it.line) : null, kind: it.kind || 'example', note: String(it.note).slice(0, 300) })));
    } else if (sub === 'clear') {
      if (!rest[0]) fail('lens clear <модуль>');
      delete L.links[rest[0]];
    } else { out(rest[0] || sub ? (L.links[sub] || []) : L); break; }
    writeJson('projects.json', L);
    out(sub === 'project' ? L.projects : (L.links[rest[0]] || []));
    break;
  }
  default:
    out(`Sensei CLI. Команды:
  start                  запустить карту на ${URL_}
  open                   открыть карту в браузере
  card '<json>'          карточка в ленту (type: ${CARD_TYPES.join(', ')})
  ask '<json>'           карточка с кнопками и ожидание ответа (--timeout=900)
  restart                перезапустить карту (после обновления Sensei)
  think [текст|off]      показать в ленте "думает…" с текстом, гаснет само с новой карточкой
                         card и ask принимают JSON аргументом, через heredoc (stdin) или --file, одну карточку или массив
  wait [сек]             ждать любое действие человека в браузере
  inbox                  непрочитанные ответы и действия с картой
  brief                  что сегодня: неделя, текущий модуль, повторы, долги
  radar                  оценки по веткам
  template [имя]         список шаблонов или шаблон целиком
  save-plan '<json>'     проверить и сохранить план (или --file путь)
  check                  проверить план
  progress <id> <todo|active|done> [оценка] [урок]
  review <id> <оценка> [что слабо]
  incident '<json>'      записать разбор поломки
  portfolio [repo <url> | add <модуль> <путь> <название>]
  lens [модуль]          ссылки уроков на код человека (project <имя> <путь>, add <модуль> '<json>', clear <модуль>)
  settings [share on|off]  настройки, согласие на статистику
  stats [send [--force]]   анонимная сводка для автора (send: раз в неделю и только с согласия)`);
}
