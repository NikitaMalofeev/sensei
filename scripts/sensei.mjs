#!/usr/bin/env node
// Sensei CLI: всё, чем агент работает с картой и лентой. Запуск: node scripts/sensei.mjs <команда>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, DATA, readJson, writeJson, appendJson, newId, computeBrief, computeRadar, weekOf } from '../app/lib.mjs';

const PORT = Number(process.env.SENSEI_PORT || 4321);
const URL_ = `http://127.0.0.1:${PORT}`;
const [cmd, ...args] = process.argv.slice(2);
const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));
const fail = (msg) => { console.error('Ошибка: ' + msg); process.exit(1); };

const CARD_TYPES = ['text', 'question', 'lesson', 'task', 'score', 'brief', 'report', 'review', 'plan'];

function parseJsonArg(a) {
  if (!a) fail('нужен JSON карточки или --file путь');
  if (a === '--file') return JSON.parse(fs.readFileSync(args[1], 'utf8'));
  try { return JSON.parse(a); } catch { fail('JSON не разобрался. Совет: положи карточку в файл и передай --file путь'); }
}

function addCard(card) {
  if (!CARD_TYPES.includes(card.type)) fail('type должен быть одним из: ' + CARD_TYPES.join(', '));
  if (card.type === 'question' && !(Array.isArray(card.options) && card.options.length)) fail('у question должны быть options: [{label, value}]');
  const c = { id: newId('c'), at: new Date().toISOString(), ...card };
  appendJson('feed.json', c);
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
    await new Promise((r) => setTimeout(r, 800));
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
  case 'open': {
    const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_]] : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
    spawn(opener[0], opener[1], { detached: true, stdio: 'ignore' }).unref();
    out(`Открываю ${URL_}`);
    break;
  }
  case 'card': out(addCard(parseJsonArg(args[0])).id); break;
  case 'ask': {
    const c = addCard(parseJsonArg(args[0]));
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
  default:
    out(`Sensei CLI. Команды:
  start                  запустить карту на ${URL_}
  open                   открыть карту в браузере
  card '<json>'          карточка в ленту (type: ${CARD_TYPES.join(', ')})
  ask '<json>'           карточка с кнопками и ожидание ответа (--timeout=900)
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
  portfolio [repo <url> | add <модуль> <путь> <название>]`);
}
