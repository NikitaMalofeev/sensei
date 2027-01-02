// Sensei: карта-дерево и лента карточек. Данные приходят с локального сервера, обновления по SSE.
const $ = (s) => document.querySelector(s);
let S = null;

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Мини-markdown: абзацы, списки, **жирный**, `код`, [ссылка](https://...).
function md(text) {
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = []; let list = null;
  for (const line of String(text ?? '').split('\n')) {
    const li = line.match(/^\s*[-*]\s+(.*)/);
    if (li) { if (!list) { list = []; } list.push('<li>' + inline(li[1]) + '</li>'); continue; }
    if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
    if (line.trim()) out.push('<p>' + inline(line) + '</p>');
  }
  if (list) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('');
}

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Ошибка');
  return j;
}
// Сразу после ответа человека показываем "думает…", не дожидаясь сервера.
function showThinking(text) {
  if (!S) return;
  S.status = { thinking: true, text: text || 'Sensei думает', at: new Date().toISOString() };
  renderFeed();
}
const say = (text) => {
  if (S) S.feed = [...(S.feed || []), { id: 'tmp-' + Date.now(), at: new Date().toISOString(), type: 'me', body: text }];
  showThinking();
  return api('/api/answer', { kind: 'message', text });
};
const answer = (cardId, value, text) => { showThinking(); return api('/api/answer', { cardId, value, text }); };
const mapAction = (a) => api('/api/plan', a).catch((e) => alertLine(e.message));

function alertLine(msg) {
  $('#cards').insertAdjacentHTML('beforeend', `<div class="card"><div class="body"><p>${esc(msg)}</p></div></div>`);
  $('#feed').scrollTop = $('#feed').scrollHeight;
}

const checkSvg = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';
const daysWord = (n) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? 'дней' : b === 1 ? 'день' : b >= 2 && b <= 4 ? 'дня' : 'дней'; };

function renderHeader() {
  const { plan, brief } = S;
  $('#planTitle').textContent = plan ? plan.title : 'Sensei';
  $('#planMeta').textContent = plan ? `неделя ${brief.week} из ${brief.weeks} · ${plan.hoursPerWeek || '?'} ч в неделю · пройдено ${brief.done} из ${brief.total}` : 'план ещё не составлен';
  $('#progressFill').style.width = (brief?.percent || 0) + '%';
}

function renderBrief() {
  const b = S.brief, el = $('#brief');
  if (!b) { el.innerHTML = ''; return; }
  const act = b.active[0];
  const tiles = [];
  tiles.push(act
    ? `<div class="tile"><small>Сегодня</small><b>${esc(act.title)}</b><span>Урок ${act.lesson} из ${act.lessons}</span><button type="button" class="cta" data-say="продолжаем ${esc(act.id)}">Продолжить урок</button></div>`
    : `<div class="tile"><small>Сегодня</small><b>${b.thisWeek[0] ? esc(b.thisWeek[0].title) : 'Свободный день'}</b><span>${b.thisWeek[0] ? 'Модуль этой недели ещё не начат' : 'Можно повторить или забежать вперёд'}</span>${b.thisWeek[0] ? `<button type="button" class="cta" data-say="учим ${esc(b.thisWeek[0].id)}">Начать</button>` : ''}</div>`);
  const due = b.dueNow.length ? b.dueNow : b.dueSoon.slice(0, 2);
  tiles.push(`<div class="tile ${b.dueNow.length ? 'warn' : ''}"><small>Повторить</small><b>${due.length ? due.map((d) => esc(d.title)).join(', ') : 'Пока нечего'}</b><span>${b.dueNow.length ? 'Пора сегодня, 10 минут' : due.length ? `через ${due[0].days} ${daysWord(due[0].days)}` : 'Повторы появятся после первого закрытого модуля'}</span>${b.dueNow.length ? '<button type="button" class="ghost" data-say="повтор">Повторить</button>' : ''}</div>`);
  tiles.push(b.overdue.length
    ? `<div class="tile warn"><small>Отстаём</small><b>${b.overdue.length} ${b.overdue.length === 1 ? 'модуль' : 'модуля'} не успели</b><span>Сдвинь сроки, план перестроится без долгов</span><button type="button" class="ghost" data-open="shiftDialog">Сдвинуть</button></div>`
    : `<div class="tile"><small>Неделя ${b.week}</small><b>${b.thisWeek.length ? b.thisWeek.map((m) => esc(m.title)).join(', ') : 'По плану'}</b><span>Идём без долгов</span></div>`);
  el.innerHTML = tiles.join('');
}

function modStatus(m) {
  const p = S.progress[m.id] || {};
  if (p.status === 'done') return 'done';
  if (p.status === 'active') return 'active';
  const locked = (m.requires || []).some((r) => S.progress[r]?.status !== 'done');
  return locked ? 'lock' : 'todo';
}

const codeSvg = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const lensCount = (id) => (S.lens?.links?.[id] || []).length;
function lensLinks(id) {
  const L = S.lens; if (!L) return [];
  return (L.links?.[id] || []).map((l) => {
    const pr = (L.projects || []).find((x) => x.name === l.project);
    const abs = pr ? (pr.path.replace(/\/+$/, '') + '/' + l.file.replace(/^\/+/, '')) : l.file;
    return { ...l, href: 'vscode://file/' + encodeURI(abs) + (l.line ? ':' + l.line : '') };
  });
}
function renderTree() {
  const { plan, brief } = S;
  const tree = $('#tree');
  if (!plan) {
    tree.innerHTML = (S.feed || []).length
      ? `<div class="empty"><span class="logo">SENSEI</span><h1>План собирается</h1><p>Отвечай на вопросы в чате. Когда Sensei соберёт план, здесь вырастет дерево модулей: ветки, сроки, уроки.</p></div>`
      : `<div class="empty"><span class="logo">SENSEI</span><h1>Здесь вырастет твой план</h1><p>Открой эту папку в своём агенте и напиши:</p><code>начни</code><p>Sensei задаст несколько вопросов прямо здесь, кнопками, и соберёт дерево под твою цель.</p></div>`;
    $('#lines').innerHTML = '';
    return;
  }
  const due = new Map([...brief.dueNow, ...brief.dueSoon].map((d) => [d.id, d.days]));
  const cols = plan.branches.map((b) => {
    const mods = plan.modules.filter((m) => m.branch === b.id).sort((x, y) => x.weeks[0] - y.weeks[0]);
    const cards = mods.map((m) => {
      const st = modStatus(m), p = S.progress[m.id] || {};
      let meta = '';
      if (st === 'done') {
        const d = due.get(m.id);
        meta = `<span class="ok">${checkSvg}</span>Закрыт${d !== undefined ? `<span class="rep ${d <= 0 ? 'now' : ''}">${d <= 0 ? 'повтор сегодня' : `повтор через ${d} ${daysWord(d)}`}</span>` : ''}${p.score ? `<span class="score">${p.score}/10</span>` : ''}`;
      } else if (st === 'active') {
        const pct = Math.round(((p.lesson || 1) - 1) / (m.lessons || 5) * 100);
        meta = `Урок ${p.lesson || 1} из ${m.lessons || 5}<span style="margin-left:auto">${pct}%</span></div><div class="bar2"><div style="width:${pct}%"></div>`;
      } else if (st === 'lock') {
        meta = `Откроется после ${esc((m.requires || []).filter((r) => S.progress[r]?.status !== 'done').join(', '))}`;
      } else {
        meta = `${m.lessons || 5} уроков · экзамен`;
      }
      const tag = st === 'done' || st === 'active' ? `Модуль ${esc(m.id.replace(/\D/g, '') || m.id)}` : `Модуль ${esc(m.id.replace(/\D/g, '') || m.id)} · неделя ${m.weeks[0]}`;
      return `<button type="button" class="mod ${st}" data-mod="${esc(m.id)}" style="--c:${esc(b.color)}" aria-haspopup="menu">${st === 'active' ? '<span class="nowTag">СЕЙЧАС</span>' : ''}<span class="tag">${tag}${m.draft ? ' <span class="draft">черновик</span>' : ''}</span><span class="title">${esc(m.title)}</span>${lensCount(m.id) ? `<span class="lensTag" title="Есть примеры в твоём коде">${codeSvg} в твоём коде: ${lensCount(m.id)}</span>` : ''}<div class="meta">${meta}</div></button>`;
    }).join('');
    return `<div class="col" data-branch="${esc(b.id)}" style="--c:${esc(b.color)}"><span class="branch" data-b><i style="background:${esc(b.color)}"></i>${esc(b.name)}</span>${cards}</div>`;
  }).join('');
  tree.innerHTML = `<div class="root" id="root"><div class="mark">S</div><div><b>${esc(plan.title)}</b><small>Неделя ${brief.week} из ${brief.weeks} · ${esc(plan.hoursPerWeek || '?')} ч в неделю</small></div><div class="pct"><b>${brief.percent}%</b><small>пройдено</small></div></div><div class="cols">${cols}</div>`;
  requestAnimationFrame(drawLines);
}

function drawLines() {
  const wrap = $('#treeWrap'), svg = $('#lines'), root = $('#root');
  if (!root) return;
  const W = wrap.scrollWidth, H = wrap.scrollHeight;
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  const base = wrap.getBoundingClientRect();
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left - base.left + wrap.scrollLeft, t: r.top - base.top, w: r.width, h: r.height }; };
  const r = R(root); let h = '';
  const cols = [...document.querySelectorAll('.col')];
  cols.forEach((col, i) => {
    const c = getComputedStyle(col).getPropertyValue('--c').trim();
    const b = R(col.querySelector('[data-b]'));
    const mods = [...col.querySelectorAll('.mod')];
    const started = mods.some((m) => m.classList.contains('done') || m.classList.contains('active'));
    const x1 = r.l + r.w * ((i + 1) / (cols.length + 1)), y1 = r.t + r.h, x2 = b.l + b.w / 2, y2 = b.t, my = (y1 + y2) / 2;
    h += `<path d="M${x1} ${y1} C${x1} ${my},${x2} ${my},${x2} ${y2}" fill="none" stroke="${started ? c : '#a9bdb0'}" stroke-width="3" ${started ? '' : 'stroke-dasharray="8 8"'} stroke-linecap="round"/>`;
    let prev = b;
    for (const m of mods) {
      const k = R(m), x = prev.l + prev.w / 2, live = m.classList.contains('done') || m.classList.contains('active');
      h += `<path d="M${x} ${prev.t + prev.h} L${x} ${k.t}" stroke="${live ? c : '#a9bdb0'}" stroke-width="3" ${live ? '' : 'stroke-dasharray="6 7"'} stroke-linecap="round"/><circle cx="${x}" cy="${k.t}" r="5" fill="#fff" stroke="${live ? c : '#a9bdb0'}" stroke-width="3"/>`;
      prev = k;
    }
  });
  svg.innerHTML = h;
}

function renderRadar() {
  const data = S.radar || [], el = $('#radar');
  if (data.length < 3) { el.innerHTML = '<p class="muted">Радар появится, когда в плане будет хотя бы три ветки.</p>'; return; }
  const N = data.length, cx = 210, cy = 150, R = 88;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i / N) * 2 * Math.PI; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  let g = '';
  for (const lv of [0.25, 0.5, 0.75, 1]) g += `<polygon points="${data.map((_, i) => pt(i, lv).join(',')).join(' ')}" fill="none" stroke="#dbe7df"/>`;
  data.forEach((d, i) => { const [x, y] = pt(i, 1); g += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e3ece6"/>`; const [lx, ly] = pt(i, 1.16);
    // подпись целиком, в две строки по словам; сторона выравнивания зависит от положения точки
    const words = d.name.split(' '); let l1 = '', l2 = '';
    for (const w of words) { if (!l2 && (l1 + ' ' + w).trim().length <= 14) l1 = (l1 + ' ' + w).trim(); else l2 = (l2 + ' ' + w).trim(); }
    const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end';
    const y0 = l2 ? ly - 8 : ly;
    g += `<text x="${lx}" y="${y0}" text-anchor="${anchor}" dominant-baseline="middle" font-size="15" font-weight="600" fill="#5d6762"><tspan x="${lx}">${esc(l1)}</tspan>${l2 ? `<tspan x="${lx}" dy="17">${esc(l2)}</tspan>` : ''}</text>`; });
  const poly = data.map((d, i) => pt(i, Math.max(0.04, d.score / 10)).join(',')).join(' ');
  g += `<polygon points="${poly}" fill="rgba(29,138,58,.2)" stroke="#1d8a3a" stroke-width="2.5"/>`;
  data.forEach((d, i) => { if (d.count) { const [x, y] = pt(i, d.score / 10); g += `<circle cx="${x}" cy="${y}" r="4.5" fill="${esc(d.color)}" stroke="#fff" stroke-width="2"><title>${esc(d.name)}: ${d.score}/10</title></circle>`; } });
  el.innerHTML = `<svg viewBox="0 0 420 300" width="100%" style="max-width:420px" role="img" aria-label="Радар навыков по веткам">${g}</svg><div class="radarList">${data.map((d) => `<span><i style="background:${esc(d.color)}"></i>${esc(d.name)}: ${d.count ? d.score + '/10' : 'нет оценок'}</span>`).join('')}</div>`;
}

function renderPortfolio() {
  const pf = S.portfolio, el = $('#portfolio');
  if (!pf || !pf.repo) { el.innerHTML = '<p class="muted">Каждое задание можно складывать в свой репозиторий на GitHub. К концу плана будет готовое портфолио для резюме.</p><button type="button" class="ghost" data-say="заведём портфолио" style="margin-top:10px">Завести портфолио</button>'; return; }
  el.innerHTML = `<p class="muted"><a href="${esc(pf.repo)}" target="_blank" rel="noopener">${esc(pf.repo.replace(/^https?:\/\//, ''))}</a> · работ: ${pf.items.length}</p>${pf.items.slice(-5).reverse().map((it) => `<div class="pfItem"><span>${esc(it.title || it.path)}</span><span class="muted">${esc(it.module)}</span></div>`).join('')}`;
}

function cardHtml(c) {
  const time = c.at ? new Date(c.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const head = (c.kicker ? `<span class="kicker">${esc(c.kicker)}</span>` : '') + (c.title ? `<h3>${esc(c.title)}</h3>` : '');
  const body = c.body ? `<div class="body">${md(c.body)}</div>` : '';
  const answered = c.answered !== undefined && c.answered !== null;
  const stale = !answered && c.stale;
  const opts = (list) => `<div class="opts">${list.map((o) => { const v = typeof o === 'string' ? o : (o.value ?? o.label), l = typeof o === 'string' ? o : o.label; const chosen = answered && (String(c.answered) === String(v) || (Array.isArray(c.answered) && c.answered.map(String).includes(String(v)))); return `<button type="button" class="opt ${chosen ? 'chosen' : ''}" ${c.multi ? 'data-multi="1" aria-pressed="false"' : ''} data-card="${esc(c.id)}" data-value="${esc(v)}" ${answered || stale ? 'disabled' : ''}>${esc(l)}</button>`; }).join('')}${stale ? '<span class="staleNote">Вопрос задан заново ниже</span>' : ''}${c.multi && !answered && !stale ? `<button type="button" class="cta" data-done="${esc(c.id)}">Готово</button>` : ''}</div>`;
  let extra = '';
  switch (c.type) {
    case 'me': return `<div class="card me"><div class="body">${md(c.body)}</div><span class="cardTime">${time}</span></div>`;
    case 'question': extra = opts(c.options || []); break;
    case 'lesson': extra = opts(c.actions || [{ label: 'Проще', value: 'проще' }, { label: 'Глубже', value: 'глубже' }, { label: 'Понял, дальше', value: 'дальше' }]); break;
    case 'task': extra = `<div>${(c.checklist || []).map((it, i) => `<label class="check"><input type="checkbox" data-cl="${esc(c.id)}-${i}">${esc(it)}</label>`).join('')}</div>` + opts(c.actions || [{ label: 'Сделал, проверь', value: 'сдал' }, { label: 'Застрял', value: 'застрял' }]); break;
    case 'score': extra = `<div class="bigScore">${esc(c.score)}<span style="font-size:20px">/10</span></div>${c.weak ? `<div class="body"><p><b>Слабо:</b> ${esc(c.weak)}</p></div>` : ''}`; break;
    case 'report': extra = c.post ? `<div class="kicker" style="color:var(--orange-ink)">Готовый пост</div><div class="post">${esc(c.post)}</div><div class="opts"><button type="button" class="opt" data-copy="${esc(c.id)}">Скопировать пост</button></div>` : ''; break;
    case 'plan': extra = opts(c.actions || [{ label: 'Принимаю план', value: 'принять' }, { label: 'Хочу поправить', value: 'поправить' }]); break;
    case 'review': extra = c.options ? opts(c.options) : ''; break;
    default: extra = c.options ? opts(c.options) : '';
  }
  return `<div class="card ${esc(c.type)}">${head}${body}${extra}<span class="cardTime">${time}</span></div>`;
}

let lastFeedLen = 0, firstFeed = true;
const seen = new Set();

// --- Ожидание ответа: бонсай, фразы, советы, листья ---
const PHRASES = ['Завариваю чай', 'Листаю документацию', 'Ищу пример попроще', 'Спорю сам с собой, какой пример лучше', 'Проверяю даты у ссылок', 'Поливаю бонсай', 'Раскладываю мысли по веткам', 'Вычёркиваю лишнее', 'Подбираю вопрос с подвохом', 'Точу катану', 'Сверяюсь с твоим планом', 'Убираю воду из объяснения'];
const TIPS = [
  'Вспомнить своими словами полезнее, чем перечитать конспект.',
  'Повторы через 7, 21 и 56 дней держат знание дольше, чем зубрёжка за вечер.',
  'Ошибка в тесте до теории помогает потом лучше запомнить правильный ответ.',
  'Смешивай темы: так мозг учится понимать, когда что применять.',
  'Объясни тему вслух, будто новичку: пробелы в понимании сразу видны.',
  'Конкретный пример запоминается лучше, чем определение.',
  'Схема плюс текст запоминаются лучше, чем только текст.',
  'Короткий перерыв после сложного куска помогает, а не мешает.',
];
let phraseI = Math.floor(Math.random() * PHRASES.length), tipI = Math.floor(Math.random() * TIPS.length), thinkKey = '';
const caught = () => Number(localStorage.getItem('sensei.leaves') || 0);
const leafSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19C5 10 11 4 20 4c0 9-6 15-15 15z" fill="#4fae5f"/><path d="M5 19L15 9" stroke="#2c7a3c" stroke-width="1.6" stroke-linecap="round"/></svg>';
const bonsaiSvg = `<svg class="bonsai" viewBox="0 0 64 64" aria-hidden="true">
  <path d="M32 47c0-7-5-9-3-16 1-4 5-6 7-10" stroke="#6b4a2b" stroke-width="3.6" fill="none" stroke-linecap="round"/>
  <path d="M30 34c-5-1-8-4-10-7M35 25c4 0 7 1 9-2" stroke="#6b4a2b" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <circle class="leaf" cx="19" cy="25" r="6.5" fill="#5dbb6b"/>
  <circle class="leaf" cx="27" cy="17" r="7.5" fill="#3f9e52"/>
  <circle class="leaf" cx="37" cy="13" r="7.5" fill="#5dbb6b"/>
  <circle class="leaf" cx="46" cy="21" r="6.5" fill="#3f9e52"/>
  <circle class="leaf" cx="33" cy="25" r="5" fill="#7fd08a"/>
  <path d="M17 50h30l-4 10H21z" fill="#e3531e"/><rect x="15" y="46" width="34" height="5" rx="2.5" fill="#b93d10"/>
</svg>`;
function renderThinking() {
  const box = $('#thinking'), st = S.status;
  const on = st?.thinking && Date.now() - new Date(st.at) < 10 * 60 * 1000;
  const key = on ? (st.text || '') + st.at : '';
  if (key === thinkKey) return;          // не пересоздаём, чтобы анимация не прыгала
  thinkKey = key;
  if (!on) { stopGame(); box.innerHTML = ''; return; }
  const p = prefs();
  if (!p.anim) { box.innerHTML = `<div class="card typing small" role="status"><b>${esc(st.text || 'Sensei думает')}</b> <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></div>`; return; }
  const n = caught();
  box.innerHTML = `<div class="card typing" role="status">
    ${bonsaiSvg}
    <div class="tText">
      <b>${esc(st.text || 'Sensei думает')} <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></b>
      <span class="tPhrase" id="tPhrase">${esc(PHRASES[phraseI % PHRASES.length])}</span>
      ${p.tips ? `<p class="tTip" id="tTip" hidden>Пока ждём: ${esc(TIPS[tipI % TIPS.length])}</p>` : ''}
      ${recallHtml(p)}
      ${p.leaves ? `<span class="tScore" id="tScore">${n ? `Поймано листьев: ${n}` : 'Можно ловить падающие листья'}</span>` : ''}
    </div>
    ${p.leaves ? `<button type="button" class="fleaf" data-leaf aria-label="Поймать листок">${leafSvg}</button>`.repeat(3) : ''}
  </div>${p.game && games[p.game] ? '<div class="card gameBox" id="gameBox"></div>' : ''}`;
  tipI++;
  if (p.game && games[p.game]) { stopGame(); try { gameStop = games[p.game].render($('#gameBox')) || null; } catch (e) { $('#gameBox').textContent = 'Игра сломалась: ' + e.message; } }
}
let gameStop = null;
function stopGame() { try { gameStop?.(); } catch {} gameStop = null; }
// Мини-вопрос по пройденному: название закрытого модуля и его понятие, вспомнить своими словами.
function recallHtml(p) {
  if (!p.recall || !S.plan) return '';
  const done = S.plan.modules.filter((m) => S.progress[m.id]?.status === 'done' && (m.concepts || []).length);
  if (!done.length) return '<p class="tTip">Мини-вопросы появятся, когда закроешь первый модуль.</p>';
  const m = done[Math.floor(Math.random() * done.length)], c = m.concepts[Math.floor(Math.random() * m.concepts.length)];
  return `<p class="tTip">Вспомни за 10 секунд: <b>${esc(c)}</b> (${esc(m.title)}). Объясни себе одной фразой.</p>`;
}
setInterval(() => {
  const ph = $('#tPhrase');
  if (ph) { ph.classList.add('fade'); setTimeout(() => { phraseI++; ph.textContent = PHRASES[phraseI % PHRASES.length]; ph.classList.remove('fade'); }, 300); }
  const tip = $('#tTip');
  if (tip && S?.status?.at && Date.now() - new Date(S.status.at) > 6000) tip.hidden = false;
}, 2600);

function renderFeed() {
  const f = $('#feed'), feed = S.feed || [];
  const atBottom = f.scrollHeight - f.scrollTop - f.clientHeight < 80;
  const fresh = [];
  const asks = (c) => ['question', 'lesson', 'task', 'plan', 'review'].includes(c.type);
  let laterAsk = false;
  for (let i = feed.length - 1; i >= 0; i--) { const c = feed[i]; if (asks(c)) { c.stale = laterAsk && c.type === 'question'; laterAsk = true; } }
  const cards = feed.map((c) => {
    const html = cardHtml(c);
    const isNew = !firstFeed && !seen.has(c.id) && !String(c.id).startsWith('tmp-');
    if (isNew && c.type !== 'me') fresh.push(c);
    seen.add(c.id);
    return isNew ? html.replace('<div class="card ', '<div class="card new ') : html;
  });
  firstFeed = false;
  $('#cards').innerHTML = feed.length ? cards.join('') : '<div class="card"><div class="body"><p>Пока тихо. Напиши агенту в терминале <b>начни</b>, и первые вопросы появятся здесь.</p></div></div>';
  renderThinking();
  if (atBottom || feed.length !== lastFeedLen) f.scrollTop = f.scrollHeight;
  lastFeedLen = feed.length;
  if (fresh.length && $('#layout').dataset.view === 'map') $('#fabDot').hidden = false;
}

// --- Вид: урок, урок и карта, карта ---
function setView(v) {
  if (!['chat', 'split', 'map'].includes(v)) v = 'split';
  $('#layout').dataset.view = v;
  document.querySelectorAll('.views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  $('#chatFab').hidden = v !== 'map';
  if (v !== 'map') $('#fabDot').hidden = true;
  localStorage.setItem('sensei.view', v);
  requestAnimationFrame(drawLines);
}
setView(localStorage.getItem('sensei.view') || (innerWidth < 1000 ? 'chat' : 'split'));

function renderBranchesSelect() {
  const bs = S.plan?.branches || [];
  if (!bs.some((b) => b.id === $('#addBranch').value)) $('#addBranch').value = bs[0]?.id || '';
  $('#addBranchChips').innerHTML = bs.map((b) => `<button type="button" class="chip" role="radio" aria-checked="${b.id === $('#addBranch').value}" data-chip="addBranch" data-val="${esc(b.id)}"><i style="background:${esc(b.color)}"></i>${esc(b.name)}</button>`).join('');
}
// Кнопки-чипсы вместо выпадающих списков: значение лежит в скрытом поле.
function pickChip(btn) {
  const group = btn.parentElement;
  group.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-checked', String(c === btn)));
  $('#' + btn.dataset.chip).value = btn.dataset.val;
}

async function load() {
  S = await api('/api/state');
  renderHeader(); renderBrief(); renderTree(); renderRadar(); renderPortfolio(); renderFeed(); renderBranchesSelect();
  if (!tourAuto) { tourAuto = true; if (!localStorage.getItem('sensei.tourDone')) (window.senseiIntroDone || Promise.resolve()).then(() => setTimeout(startTour, 300)); }
}
let tourAuto = false;

function openMenu(btn) {
  const id = btn.dataset.mod, m = S.plan.modules.find((x) => x.id === id), st = modStatus(m);
  const items = [];
  if (st !== 'done') items.push(['say', `учим ${id}`, st === 'active' ? 'Продолжить урок' : 'Начать урок']);
  if (st === 'done') items.push(['say', `повтор ${id}`, 'Повторить сейчас']);
  items.push(['say', `проверь меня по ${id}`, 'Экзамен']);
  if (st !== 'done') items.push(['act', 'done', 'Уже знаю: отметить пройденным']);
  if (st === 'done') items.push(['act', 'active', 'Вернуть в работу']);
  if (st !== 'done') items.push(['act', 'later', 'Позже на неделю']);
  const links = lensLinks(id);
  items.push(['say', links.length ? `разбери ${id} на моём коде` : `привяжи ${id} к моим проектам`, links.length ? 'Разобрать на моём коде' : 'Привязать к моему проекту']);
  items.push(['act', 'remove', 'Убрать из плана', 'danger']);
  const menu = $('#menu');
  const linksHtml = links.length ? `<div class="mLens"><div class="mLensHead">В твоём коде</div>${links.slice(0, 5).map((l) => `<a role="menuitem" class="mLink ${l.kind === 'weak' ? 'weak' : ''}" href="${esc(l.href)}" title="Открыть в VS Code"><span class="mLinkPath">${l.kind === 'weak' ? '⚠ ' : ''}${esc(l.project)} · ${esc(l.file.split('/').pop())}${l.line ? ':' + l.line : ''}</span><span class="mLinkNote">${esc(l.note)}</span></a>`).join('')}</div>` : '';
  menu.innerHTML = `<div class="mTitle">${esc(m.title)}</div>` + linksHtml + items.map(([k, v, l, cls]) => `<button type="button" role="menuitem" class="${cls || ''}" data-k="${k}" data-v="${esc(v)}" data-id="${esc(id)}">${esc(l)}</button>`).join('');
  const r = btn.getBoundingClientRect();
  menu.hidden = false;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.left)) + 'px';
  menu.style.top = (r.bottom + mh + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - mh - 6)) + 'px';
  menu.querySelector('button')?.focus();
}
const closeMenu = () => { $('#menu').hidden = true; };

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-open]');
  if (!e.target.closest('#menu') && !e.target.closest('.mod')) closeMenu();
  if (!t) return;
  if (t.dataset.mod) { e.stopPropagation(); return openMenu(t); }
  if (t.closest('#menu')) {
    closeMenu();
    if (t.dataset.k === 'say') return say(t.dataset.v);
    if (t.dataset.v === 'remove' && !confirm('Убрать модуль из плана?')) return;
    return mapAction({ action: t.dataset.v, moduleId: t.dataset.id });
  }
  if (t.dataset.open) { renderBranchesSelect(); resetAddErr(); return $('#' + t.dataset.open).showModal(); }
  if (t.dataset.close) { const d = $('#' + t.dataset.close); d.returnValue = 'cancel'; return d.close(); }
  if (t.dataset.view) return setView(t.dataset.view);
  if (t.dataset.chip) return pickChip(t);
  if (t.dataset.settings !== undefined) return openSettings(true);
  if (t.dataset.settingsClose !== undefined) return openSettings(false);
  if (t.dataset.themeSet) return setTheme(t.dataset.themeSet);
  if (t.dataset.askAgent) return askAgent(t.dataset.askAgent);
  if (t.dataset.tour !== undefined) { openSettings(false); return startTour(); }
  if (t.dataset.intro !== undefined) { openSettings(false); return window.senseiPlayIntro && window.senseiPlayIntro(); }
  if (t.dataset.tourNext !== undefined) return tourGo(tourI + 1);
  if (t.dataset.tourBack !== undefined) return tourGo(tourI - 1);
  if (t.dataset.tourSkip !== undefined) return endTour();
  if (t.id === 'mapFull') return toggleFull();
  if (t.dataset.leaf !== undefined && !t.classList.contains('caught')) {
    t.classList.add('caught');
    const n = caught() + 1; localStorage.setItem('sensei.leaves', n);
    const sc = $('#tScore'); if (sc) sc.textContent = `Поймано листьев: ${n}`;
    setTimeout(() => t.classList.remove('caught'), 400);
    return;
  }
  if (t.dataset.say) return say(t.dataset.say);
  if (t.dataset.multi && !t.disabled) {
    t.classList.toggle('chosen');
    t.setAttribute('aria-pressed', t.classList.contains('chosen'));
    return;
  }
  if (t.dataset.done) {
    const box = t.parentElement, picked = [...box.querySelectorAll('.opt.chosen')];
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const c = S.feed.find((x) => x.id === t.dataset.done);
    return answer(t.dataset.done, picked.map((b) => b.dataset.value), `${c?.title || 'Выбор'}: ${picked.map((b) => b.textContent).join(', ') || 'ничего'}`);
  }
  if (t.dataset.card && !t.disabled) {
    const c = S.feed.find((x) => x.id === t.dataset.card);
    t.classList.add('chosen');
    t.parentElement.querySelectorAll('.opt').forEach((b) => { b.disabled = true; });
    return answer(t.dataset.card, t.dataset.value, c ? `${c.title || c.type}: ${t.textContent}` : t.textContent);
  }
  if (t.dataset.copy) {
    const c = S.feed.find((x) => x.id === t.dataset.copy);
    if (c?.post) { await navigator.clipboard.writeText(c.post); t.textContent = 'Скопировано'; }
  }
});

function toggleFull(force) {
  const w = $('#treeWrap'), on = force ?? !w.classList.contains('full');
  w.classList.toggle('full', on);
  document.body.classList.toggle('noScroll', on);
  $('#mapFull').textContent = on ? 'Свернуть' : 'Развернуть';
  $('#mapFull').setAttribute('aria-pressed', String(on));
  requestAnimationFrame(drawLines);
}
// ---------- Настройки: Pro, цвета, свой дизайн, ожидание, игры ----------
const PREFS_DEF = { anim: true, tips: true, leaves: true, recall: false, game: '' };
const prefs = () => ({ ...PREFS_DEF, ...JSON.parse(localStorage.getItem('sensei.prefs') || '{}') });
const setPref = (k, v) => { localStorage.setItem('sensei.prefs', JSON.stringify({ ...prefs(), [k]: v })); thinkKey = ''; if (S) renderThinking(); };
function openSettings(on) {
  $('#settings').hidden = !on; $('#scrim').hidden = !on;
  if (on) {
    const p = prefs();
    document.querySelectorAll('[data-pref]').forEach((i) => { i.checked = !!p[i.dataset.pref]; });
    const sh = $('[data-share]'); if (sh) sh.checked = !!S?.settings?.shareStats;
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeSet === (localStorage.getItem('sensei.theme') || 'matcha'))));
    renderGamesList();
    $('#settings').querySelector('h2').focus?.();
  }
}
function setTheme(name) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem('sensei.theme', name);
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeSet === name)));
  requestAnimationFrame(drawLines);
}
document.documentElement.dataset.theme = localStorage.getItem('sensei.theme') || 'matcha';
function askAgent(kind) {
  const box = kind === 'design' ? $('#refText') : $('#gameText');
  const v = box.value.trim();
  if (!v) { box.setAttribute('aria-invalid', 'true'); box.placeholder = kind === 'design' ? 'Сначала опиши дизайн или вставь ссылку' : 'Сначала опиши игру'; box.focus(); return; }
  box.removeAttribute('aria-invalid');
  say(kind === 'design' ? `Переделай дизайн Sensei по скиллу customize. Референс и пожелания: ${v}` : `Сделай мини-игру на время ожидания по скиллу customize: ${v}`);
  box.value = ''; openSettings(false); setView($('#layout').dataset.view === 'map' ? 'split' : $('#layout').dataset.view);
}
document.addEventListener('change', (e) => {
  const i = e.target.closest('[data-pref]'); if (i) setPref(i.dataset.pref, i.checked);
  const g = e.target.closest('[data-game]'); if (g) setPref('game', g.value);
  const sh = e.target.closest('[data-share]'); if (sh) api('/api/settings', { shareStats: sh.checked });
});
$('#scrim').addEventListener('click', () => openSettings(false));
// Свои игры от агента (custom.js)
const games = {};
window.Sensei = { registerWaitGame(id, name, render) { games[id] = { name, render }; } };
function renderGamesList() {
  const ids = Object.keys(games); let el = $('#gamesList');
  if (!ids.length) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'gamesList'; el.className = 'chips'; $('#gameText').before(el); }
  const cur = prefs().game;
  el.innerHTML = `<label class="toggle"><input type="radio" name="game" data-game value="" ${!cur ? 'checked' : ''}><span>Без своей игры</span></label>` + ids.map((id) => `<label class="toggle"><input type="radio" name="game" data-game value="${esc(id)}" ${cur === id ? 'checked' : ''}><span>${esc(games[id].name)}</span></label>`).join('');
}

// ---------- Знакомство: подсветка разделов по шагам ----------
const TOUR = [
  { title: 'Добро пожаловать в Sensei', text: 'Это твой личный учитель на ИИ-агенте. За минуту покажу, где что. Пропустить можно в любой момент, вернуться к знакомству можно из настроек.' },
  { sel: '.chatCol', title: 'Чат с учителем', text: 'Сюда агент присылает уроки, вопросы и оценки. Отвечай кнопками на карточках или пиши в поле внизу. Писать в терминале тоже можно.' },
  { sel: '.views', title: 'Режимы экрана', text: '«Урок»: только чат. «Урок и карта»: всё сразу. «Карта»: дерево на весь экран, а новое сообщение подсветится кнопкой в углу.' },
  { sel: '#brief', view: 'split', title: 'Что сегодня', text: 'Текущий модуль, повторы, которые пора сделать, и отставание по неделям. «Продолжить урок» сразу зовёт агента.' },
  { sel: '#treeWrap', view: 'split', title: 'Карта плана', text: 'Твой план деревом: ветки, модули, сроки. Нажми на модуль: урок, экзамен, «уже знаю», отложить, привязать к своему проекту.' },
  { sel: '#mapFull', view: 'split', title: 'Вся карта сразу', text: 'Разворачивает дерево на весь экран. Esc сворачивает обратно.' },
  { sel: '.barActions', title: 'Быстрые действия', text: 'Добавить модуль, сдвинуть сроки, если неделя не задалась, и итоги недели с готовым постом для соцсетей.' },
  { sel: '.under', view: 'split', title: 'Радар и портфолио', text: 'Радар показывает сильные и слабые ветки по оценкам. Портфолио собирает твои задания в репозиторий для резюме.' },
  { sel: '[data-settings]', title: 'Настройки', text: 'Цвета, свой дизайн по референсу, игры на время ожидания и Sensei Pro.' },
  { final: true, title: 'Последний шаг', text: 'Помоги сделать Sensei лучше. С галочкой агент раз в неделю отправит автору анонимную сводку: какой план, какие модули пройдены, оценки. Имя, переписка и твои файлы не отправляются. Выключить можно в настройках.' },
];
let tourI = -1, tourView = null;
function startTour() { tourView = $('#layout').dataset.view; $('#tourMask').hidden = false; tourGo(0); }
function endTour() {
  const share = $('#tourShare');
  if (share && share.checked !== !!S?.settings?.shareStats) api('/api/settings', { shareStats: share.checked });
  localStorage.setItem('sensei.tourDone', '1');
  ['#tourMask', '#tourSpot', '#tourPop'].forEach((s) => { $(s).hidden = true; });
  if (tourView && tourView !== $('#layout').dataset.view) setView(tourView);
  tourI = -1;
  if (!S?.plan && !(S?.feed || []).length) alertLine('Теперь напиши агенту в терминале: начни');
}
function tourGo(i) {
  if (i < 0) return;
  if (i >= TOUR.length) return endTour();
  tourI = i;
  const st = TOUR[i];
  if (st.view && $('#layout').dataset.view !== st.view) setView(st.view);
  const el = st.sel ? document.querySelector(st.sel) : null;
  const pop = $('#tourPop'), spot = $('#tourSpot');
  const dots = TOUR.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
  pop.innerHTML = `<div class="tourStep">${i + 1} из ${TOUR.length}</div><h3 id="tourTitle">${esc(st.title)}</h3><p>${esc(st.text)}</p>`
    + (st.final ? `<label class="toggle tourShare"><input type="checkbox" id="tourShare" ${S?.settings?.shareStats ? 'checked' : ''}><span>Отправлять анонимную статистику автору</span></label>` : '')
    + `<div class="tourFoot"><div class="tourDots" aria-hidden="true">${dots}</div>${i > 0 ? '<button type="button" class="ghost" data-tour-back>Назад</button>' : '<button type="button" class="ghost" data-tour-skip>Пропустить</button>'}<button type="button" class="cta" data-tour-next>${st.final ? 'Начать учиться' : 'Далее'}</button></div>`;
  pop.hidden = false;
  const place = () => {
    if (!el) { spot.hidden = true; $('#tourMask').classList.add('dim'); pop.classList.add('center'); pop.style.left = pop.style.top = ''; return; }
    pop.classList.remove('center'); $('#tourMask').classList.remove('dim');
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const r = el.getBoundingClientRect(), pad = 8;
    const top = Math.max(6, r.top - pad), left = Math.max(6, r.left - pad);
    const h = Math.min(window.innerHeight - 12, r.height + pad * 2), w = Math.min(window.innerWidth - 12, r.width + pad * 2);
    Object.assign(spot.style, { top: top + 'px', left: left + 'px', width: w + 'px', height: h + 'px' });
    spot.hidden = false;
    const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 14;
    let pt, pl;
    if (top + h + gap + ph < window.innerHeight) { pt = top + h + gap; pl = left; }
    else if (top - gap - ph > 0) { pt = top - gap - ph; pl = left; }
    else if (left + w + gap + pw < window.innerWidth) { pt = top + 20; pl = left + w + gap; }
    else if (left - gap - pw > 0) { pt = top + 20; pl = left - gap - pw; }
    else { pt = window.innerHeight - ph - 16; pl = (window.innerWidth - pw) / 2; }
    pop.style.top = Math.max(8, Math.min(window.innerHeight - ph - 8, pt)) + 'px';
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, pl)) + 'px';
  };
  requestAnimationFrame(() => { place(); pop.querySelector('[data-tour-next]')?.focus(); });
}
window.addEventListener('resize', () => { if (tourI >= 0) tourGo(tourI); });
document.addEventListener('keydown', (e) => {
  if (tourI < 0) return;
  if (e.key === 'Escape') { e.stopImmediatePropagation(); endTour(); }
  else if (e.key === 'ArrowRight') tourGo(tourI + 1);
  else if (e.key === 'ArrowLeft') tourGo(tourI - 1);
}, true);

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#settings').hidden) openSettings(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); if ($('#treeWrap').classList.contains('full')) toggleFull(false); } });

$('#sayForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('#sayInput').value.trim();
  if (!v) return;
  $('#sayInput').value = '';
  await say(v);
});
$('#sayInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#sayForm').requestSubmit(); } });

// Своя валидация вместо браузерной подсказки: пустое название, ошибка под полем, окно не закрывается.
function resetAddErr() { $('#addErr').hidden = true; $('#addTitle').removeAttribute('aria-invalid'); }
$('#addForm').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'ok' && !$('#addTitle').value.trim()) {
    e.preventDefault();
    $('#addErr').hidden = false;
    $('#addTitle').setAttribute('aria-invalid', 'true');
    $('#addTitle').focus();
  }
});
$('#addTitle').addEventListener('input', () => { if ($('#addTitle').value.trim()) resetAddErr(); });
$('#addDialog').addEventListener('close', () => {
  if ($('#addDialog').returnValue === 'ok' && $('#addTitle').value.trim()) mapAction({ action: 'add', title: $('#addTitle').value.trim(), branch: $('#addBranch').value });
  $('#addTitle').value = '';
});
$('#shiftDialog').addEventListener('close', () => {
  if ($('#shiftDialog').returnValue !== 'ok') return;
  mapAction({ action: 'shift', weeks: Number($('#shiftWeeks').value) }).then(() => say(`Сдвинул план на ${$('#shiftWeeks').value} нед.${$('#shiftWhy').value ? ' Причина: ' + $('#shiftWhy').value : ''}`));
  $('#shiftWhy').value = '';
});

window.addEventListener('resize', () => requestAnimationFrame(drawLines));
$('#treeWrap').addEventListener('scroll', () => requestAnimationFrame(drawLines));

function connect() {
  const es = new EventSource('/api/events');
  es.addEventListener('change', load);
  es.onopen = () => { $('#live').classList.remove('off'); $('#live').lastChild.textContent = 'подключено'; };
  es.onerror = () => { $('#live').classList.add('off'); $('#live').lastChild.textContent = 'сервер выключен'; };
}

document.fonts.ready.then(() => requestAnimationFrame(drawLines));
load().then(connect).catch(() => { $('#live').classList.add('off'); });
