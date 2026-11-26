import { Riso } from './riso.js';
import { Flap } from './flap.js';

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrowMq = matchMedia('(max-width: 820px)');
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

/* ---------- pictures: three-ink halftone ---------- */
const risos = $$('[data-riso]').map((el) => new Riso(el, { reducedMotion: reduced.matches, narrow: narrowMq.matches })).filter((r) => r.ok);
if (!risos.length) root.classList.add('no-gl');

const byEl = new Map(risos.map((r) => [r.el, r]));
const near = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && byEl.get(e.target).wake()), { rootMargin: '700px 0px' });
const seen = new IntersectionObserver((es) => es.forEach((e) => byEl.get(e.target).setVisible(e.isIntersecting)), { threshold: 0.12 });
risos.forEach((r) => { near.observe(r.el); seen.observe(r.el); });
narrowMq.addEventListener('change', (e) => risos.forEach((r) => r.setNarrow(e.matches)));

let lastY = scrollY, vel = 0, lastNow = 0, slow = 0;
const tick = (now) => {
  const y = scrollY;
  vel += (y - lastY - vel) * 0.25;
  if (Math.abs(vel) < 0.02) vel = 0;
  lastY = y;
  const v = reduced.matches ? 0 : vel;
  let drew = false;
  for (const r of risos) drew = r.frame(now, v) || drew;

  // Two seconds of sustained sub-25fps printing: drop the canvas resolution a step.
  const dt = now - lastNow;
  lastNow = now;
  if (drew && dt > 40 && dt < 400) slow += dt; else if (drew) slow = Math.max(0, slow - dt * 2);
  if (slow > 2000) {
    slow = 0;
    if (Riso.degrade()) risos.forEach((r) => r.resize());
  }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

/* ---------- portrait: painted <-> photographed ---------- */
const sitter = document.querySelector('[data-sitter]');
if (sitter) {
  const riso = byEl.get(document.querySelector(sitter.dataset.sitter));
  const label = sitter.querySelector('[data-flap]');
  const painted = riso ? riso.img : document.querySelector(`${sitter.dataset.sitter} img`);
  const photo = new Image();
  let showingPhoto = false;
  sitter.addEventListener('click', () => {
    showingPhoto = !showingPhoto;
    if (!photo.src) photo.src = sitter.dataset.photo;
    sitter.setAttribute('aria-pressed', String(showingPhoto));
    if (riso) riso.swap(showingPhoto ? photo : painted);
    else painted.src = showingPhoto ? sitter.dataset.photo : sitter.dataset.painted;
    label.flap?.show(showingPhoto ? 1 : 0);
  });
}

/* ---------- split-flap board, metrics, clock ---------- */
const instant = () => reduced.matches || document.hidden;
$$('[data-flap]').forEach((el) => { el.flap = new Flap(el, { instant }); });

const once = (els, fn, opts = { threshold: 0.35 }) => {
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    fn(e.target);
  }), opts);
  els.forEach((el) => io.observe(el));
};

const board = document.querySelector('.board');
if (board) {
  const rows = $$('.row', board).map((row) => $$('[data-flap]', row).map((el) => el.flap));
  let live = false, turn = 0;
  once([board], () => {
    rows.forEach((fields, r) => fields.forEach((f, i) => f.show(0, { delay: r * 140 + i * 90 })));
  }, { threshold: 0.2 });
  new IntersectionObserver(([e]) => { live = e.isIntersecting; }).observe(board);
  setInterval(() => {
    if (!live || document.hidden || reduced.matches) return;
    const fields = rows[turn++ % rows.length];
    fields[fields.length - 1].advance({ stagger: 22 });
  }, 3200);
  $$('.row', board).forEach((row, r) => row.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') rows[r][1].spin({ stagger: 10 });
  }));
}

once($$('.metric [data-flap], .sitter [data-flap]'), (el) => el.flap.show(0, { stagger: 90 }), { threshold: 0.6 });

const clocks = $$('[data-clock]');
if (clocks.length) {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false });
  const paint = () => {
    const t = fmt.format(new Date());
    clocks.forEach((el) => (el.flap ? el.flap.set(t, { stagger: 60 }) : (el.textContent = t)));
  };
  paint();
  setInterval(paint, 5000);
}

/* ---------- headings drop like flaps ---------- */
once($$('[data-flip]'), (el) => el.classList.add('in'), { threshold: 0.2, rootMargin: '0px 0px -6% 0px' });

/* ---------- route line fills as you travel it ---------- */
const stops = document.querySelector('.stops');
if (stops) {
  const items = $$('.stop', stops);
  const update = () => {
    const r = stops.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight * 0.62 - r.top) / r.height));
    stops.style.setProperty('--p', p.toFixed(4));
    items.forEach((li) => li.classList.toggle('reached', li.getBoundingClientRect().top < innerHeight * 0.62));
  };
  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  update();
}
