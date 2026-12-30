// Общие функции сервера и CLI.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');

export function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return fallback; }
}

// Запись через временный файл, чтобы браузер и агент не прочитали половину.
export function writeJson(name, value) {
  fs.mkdirSync(DATA, { recursive: true });
  const file = path.join(DATA, name);
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

export function appendJson(name, item) {
  const list = readJson(name, []);
  list.push(item);
  writeJson(name, list.slice(-500));
  return item;
}

export function newId(prefix) {
  return prefix + '-' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
}

const DAY = 86400000;
export const REVIEW_STEPS = [7, 21, 56];

export function weekOf(plan, date = new Date()) {
  const start = new Date(plan.start + 'T00:00:00');
  return Math.max(1, Math.floor((date - start) / (7 * DAY)) + 1);
}

// Когда модулю пора на повтор: +7, +21, +56 дней от закрытия или последнего повтора.
export function nextReview(progressItem, reviewList = []) {
  if (!progressItem || progressItem.status !== 'done' || !progressItem.at) return null;
  const n = reviewList.length;
  if (n >= REVIEW_STEPS.length && reviewList.slice(-3).every((r) => r.score >= 8)) return null;
  const last = n ? reviewList[n - 1].at : progressItem.at;
  const step = REVIEW_STEPS[Math.min(n, REVIEW_STEPS.length - 1)];
  return new Date(new Date(last).getTime() + step * DAY);
}

export function computeBrief(plan, progress, reviews, date = new Date()) {
  const week = weekOf(plan, date);
  const mods = plan.modules || [];
  const active = mods.filter((m) => progress[m.id]?.status === 'active');
  const due = [];
  for (const m of mods) {
    const at = nextReview(progress[m.id], reviews[m.id]);
    if (at) due.push({ id: m.id, title: m.title, at: at.toISOString(), days: Math.ceil((at - date) / DAY) });
  }
  due.sort((a, b) => a.days - b.days);
  const overdue = mods.filter((m) => progress[m.id]?.status !== 'done' && m.weeks[1] < week);
  const thisWeek = mods.filter((m) => m.weeks[0] <= week && m.weeks[1] >= week && progress[m.id]?.status !== 'done');
  const done = mods.filter((m) => progress[m.id]?.status === 'done').length;
  return {
    week,
    weeks: plan.weeks || Math.max(1, ...mods.map((m) => m.weeks[1])),
    done, total: mods.length,
    percent: mods.length ? Math.round((done / mods.length) * 100) : 0,
    active: active.map((m) => ({ id: m.id, title: m.title, lesson: progress[m.id].lesson || 1, lessons: m.lessons || 5 })),
    dueNow: due.filter((d) => d.days <= 0),
    dueSoon: due.filter((d) => d.days > 0 && d.days <= 7),
    overdue: overdue.map((m) => ({ id: m.id, title: m.title, week: m.weeks[1] })),
    thisWeek: thisWeek.map((m) => ({ id: m.id, title: m.title })),
  };
}

// Радар: средняя последняя оценка по каждой ветке (экзамен или повтор), 0 если оценок нет.
export function computeRadar(plan, progress, reviews) {
  return (plan.branches || []).map((b) => {
    const scores = [];
    for (const m of plan.modules.filter((x) => x.branch === b.id)) {
      const r = reviews[m.id];
      if (r && r.length) scores.push(r[r.length - 1].score);
      else if (progress[m.id]?.score) scores.push(progress[m.id].score);
    }
    return { id: b.id, name: b.name, color: b.color, score: scores.length ? Math.round((scores.reduce((a, c) => a + c, 0) / scores.length) * 10) / 10 : 0, count: scores.length };
  });
}
