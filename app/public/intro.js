// Заставка при первом входе: буквы и темы слетаются в силуэт самурая, потом надпись SENSEI,
// и самурай улетает в логотип в шапке. Canvas 2D, спрайты букв кешируются, один кадр = один проход.
(() => {
  const WORDS = ['Python', 'English', 'SQL', 'Гитара', 'Дизайн', 'ML', 'Экзамен', 'План', 'Повтор', 'Код', 'React', 'Математика', 'Урок', 'Цель'];
  const CHARS = 'SENSEIУЧИСЬПЛАНКОДУРОКAIMLЦЕЛЬПОВТОРЭКЗАМЕН'.split('');
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let done, resolved = false;
  const fresh = () => { resolved = false; window.senseiIntroDone = new Promise((r) => { done = () => { resolved = true; r(); }; }); };
  fresh();

  function markSvg(color) {
    const sym = document.getElementById('samurai');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400"><g fill="${color}">${sym.querySelector('g').innerHTML}</g></svg>`;
  }
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

  // Точки внутри силуэта: рисуем svg в маленький холст и берём закрашенные клетки сетки.
  async function samplePoints(step) {
    const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markSvg('#000')));
    const c = document.createElement('canvas'); c.width = c.height = 400;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, 400, 400);
    const d = x.getImageData(0, 0, 400, 400).data, pts = [];
    for (let y = 0; y < 400; y += step) for (let xx = 0; xx < 400; xx += step) {
      const jx = xx + (Math.random() - 0.5) * step * 0.6, jy = y + (Math.random() - 0.5) * step * 0.6;
      const px = Math.max(0, Math.min(399, Math.round(jx))), py = Math.max(0, Math.min(399, Math.round(jy)));
      if (d[(py * 400 + px) * 4 + 3] > 128) pts.push([px / 400, py / 400]);
    }
    return pts;
  }

  function sprite(cache, ch, size, color, weight) {
    const k = ch + size + color + weight;
    if (cache[k]) return cache[k];
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = `${weight} ${size}px Onest, system-ui, sans-serif`;
    const w = Math.ceil(x.measureText(ch).width) + 4, h = Math.ceil(size * 1.3);
    c.width = w; c.height = h;
    x.font = `${weight} ${size}px Onest, system-ui, sans-serif`; x.fillStyle = color; x.textBaseline = 'middle'; x.textAlign = 'center';
    x.fillText(ch, w / 2, h / 2);
    return (cache[k] = c);
  }

  async function play() {
    const root = document.getElementById('intro'), cv = document.getElementById('introCanvas');
    const stage = root.querySelector('.introStage'), mark = root.querySelector('.introMark'), title = root.querySelector('.introTitle');
    root.hidden = false; root.classList.remove('out', 'fly', 'show');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let finished = false;
    const finish = () => {
      if (finished) return; finished = true;
      localStorage.setItem('sensei.introDone', '1');
      root.classList.add('out');
      setTimeout(() => { root.hidden = true; root.classList.remove('out', 'fly', 'show'); stage.style.transform = ''; done(); }, 450);
    };
    root.querySelector('.introSkip').onclick = finish;
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { removeEventListener('keydown', onKey); finish(); } };
    addEventListener('keydown', onKey);

    if (reduce) { root.classList.add('show'); setTimeout(finish, 1400); return; }

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Размер и место силуэта совпадают с .introMark, чтобы буквы легли ровно под svg.
    const box = mark.getBoundingClientRect();
    const S = box.width, ox = box.left, oy = box.top;
    const step = S > 300 ? 9 : 8;
    const pts = await samplePoints(step);
    const glyph = Math.max(9, Math.round(S / 400 * step * 1.9));
    const cache = {};
    const parts = pts.map(([u, v]) => {
      const a = Math.random() * Math.PI * 2, r = Math.max(W, H) * (0.42 + Math.random() * 0.4);
      return {
        sx: W / 2 + Math.cos(a) * r, sy: H / 2 + Math.sin(a) * r,
        tx: ox + u * S, ty: oy + v * S,
        rot: (Math.random() - 0.5) * 6,
        delay: 0.05 + v * 0.45 + Math.random() * 0.25,
        dur: 0.9 + Math.random() * 0.35,
        img: sprite(cache, CHARS[(Math.random() * CHARS.length) | 0], glyph, 'rgba(255,255,255,.92)', 700),
      };
    });
    const words = WORDS.map((w, i) => {
      const a = (i / WORDS.length) * Math.PI * 2 + Math.random() * 0.4;
      return {
        img: sprite(cache, w, 15 + (Math.random() * 10 | 0), 'rgba(255,255,255,.75)', 600),
        sx: W / 2 + Math.cos(a) * W * 0.62, sy: H / 2 + Math.sin(a) * H * 0.62,
        tx: ox + S / 2 + (Math.random() - 0.5) * S * 0.3, ty: oy + S * (0.35 + Math.random() * 0.35),
        delay: Math.random() * 0.25, dur: 1.1 + Math.random() * 0.3,
      };
    });

    const T_ASSEMBLE = 1.75, T_SOLID = 1.95, T_FLY = 3.05, T_END = 3.6;
    let t0 = 0, stageShown = false, flying = false;
    const frame = (now) => {
      if (finished) return;
      if (!t0) { t0 = now; window.__introT0 = now; }
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      const glyphFade = 1 - clamp((t - T_SOLID) / 0.45);
      if (glyphFade > 0) {
        ctx.globalAlpha = glyphFade;
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i], k = ease(clamp((t - p.delay) / p.dur));
          const x = p.sx + (p.tx - p.sx) * k, y = p.sy + (p.ty - p.sy) * k;
          const r = p.rot * (1 - k);
          const iw = p.img.width, ih = p.img.height;
          if (r > 0.02 || r < -0.02) {
            const c = Math.cos(r), s = Math.sin(r);
            ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, x * dpr, y * dpr);
            ctx.drawImage(p.img, -iw / 2, -ih / 2);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          } else ctx.drawImage(p.img, x - iw / 2, y - ih / 2);
        }
        for (const w of words) {
          const k = clamp((t - w.delay) / w.dur), e = easeIO(k);
          const a = k < 0.15 ? k / 0.15 : 1 - clamp((k - 0.55) / 0.45);
          if (a <= 0) continue;
          ctx.globalAlpha = a * glyphFade;
          const sc = 1 - e * 0.7;
          const x = w.sx + (w.tx - w.sx) * e, y = w.sy + (w.ty - w.sy) * e;
          ctx.drawImage(w.img, x - w.img.width * sc / 2, y - w.img.height * sc / 2, w.img.width * sc, w.img.height * sc);
        }
        ctx.globalAlpha = 1;
      }
      if (!stageShown && t >= T_ASSEMBLE) { stageShown = true; root.classList.add('show'); }
      if (!flying && t >= T_FLY) {
        flying = true;
        const logo = document.querySelector('.logoMark');
        if (logo) {
          const to = logo.getBoundingClientRect(), from = mark.getBoundingClientRect();
          const sc = to.width / from.width;
          const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
          stage.style.transformOrigin = `${from.left + from.width / 2 - stage.getBoundingClientRect().left}px ${from.top + from.height / 2 - stage.getBoundingClientRect().top}px`;
          stage.style.transform = `translate(${dx}px, ${dy}px) scale(${sc})`;
        }
        root.classList.add('fly');
      }
      if (t >= T_END) { removeEventListener('keydown', onKey); finish(); return; }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  window.senseiPlayIntro = () => {
    if (resolved) fresh();
    const root = document.getElementById('intro'); if (root) root.hidden = false;
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
    Promise.race([fonts, new Promise((r) => setTimeout(r, 700))]).then(play);
    return window.senseiIntroDone;
  };
  const start = () => {
    if (localStorage.getItem('sensei.introDone')) { done(); return; }
    window.senseiPlayIntro();
  };
  if (document.getElementById('intro')) start(); else document.addEventListener('DOMContentLoaded', start);
})();
