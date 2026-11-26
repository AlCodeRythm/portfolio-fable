// Split-flap characters. Each cell is two fixed halves plus two hinged halves
// that rotate in 3D, the way a station departure board turns over.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

class Cell {
  constructor(parent, opts) {
    this.opts = opts;
    this.cur = ' ';
    this.target = ' ';
    this.steps = 0;
    this.busy = false;
    const el = document.createElement('span');
    el.className = 'fc';
    for (const k of ['t', 'b', 'ft', 'fb']) {
      const s = (this[k] = document.createElement('span'));
      s.className = k;
      el.appendChild(s);
    }
    parent.appendChild(el);
  }

  paint(ch) {
    this.cur = ch;
    this.t.textContent = this.b.textContent = this.ft.textContent = this.fb.textContent = ch;
  }

  flipTo(ch, delay, force) {
    clearTimeout(this.timer);
    this.target = ch;
    if (this.opts.instant()) { this.paint(ch); return; }
    if (!force && !this.busy && ch === this.cur) return;
    this.steps = ch === ' ' && !force ? 1 : 2 + ((Math.random() * 3) | 0);
    this.timer = setTimeout(() => { if (!this.busy) this.next(); }, delay);
  }

  next() {
    if (this.steps <= 0 && this.cur === this.target) { this.busy = false; return; }
    this.busy = true;
    const pool = this.opts.pool;
    const ch = this.steps > 1 ? pool[(Math.random() * pool.length) | 0] : this.target;
    this.steps--;
    this.turn(ch);
  }

  turn(ch) {
    const half = this.opts.ms / 2;
    this.t.textContent = ch;
    this.fb.textContent = ch;
    const a1 = this.ft.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: half, easing: 'ease-in', fill: 'forwards' });
    const a2 = this.fb.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: half, delay: half, easing: 'ease-out', fill: 'both' });
    a2.onfinish = () => {
      this.paint(ch);
      a1.cancel();
      a2.cancel();
      this.next();
    };
  }
}

export class Flap {
  constructor(el, { instant = () => false } = {}) {
    this.el = el;
    const d = el.dataset;
    this.texts = d.flap.split('|');
    this.len = Number(d.len || Math.max(...this.texts.map((t) => t.length)));
    this.index = 0;
    const opts = { instant, ms: Number(d.ms || 84), pool: d.pool || LETTERS };

    const sr = document.createElement('span');
    sr.className = 'sr';
    sr.textContent = el.textContent;
    const cells = document.createElement('span');
    cells.className = 'cells';
    cells.setAttribute('aria-hidden', 'true');
    this.cells = Array.from({ length: this.len }, () => new Cell(cells, opts));
    el.textContent = '';
    el.append(sr, cells);
    el.classList.add('is-flap');
  }

  set(text, { delay = 0, stagger = 14, force = false } = {}) {
    const s = text.toUpperCase().padEnd(this.len).slice(0, this.len);
    this.cells.forEach((c, i) => c.flipTo(s[i], delay + i * stagger, force && s[i] !== ' '));
  }

  show(i = 0, o) { this.index = i % this.texts.length; this.set(this.texts[this.index], o); }
  advance(o) { if (this.texts.length > 1) this.show(this.index + 1, o); }
  spin(o) { this.set(this.texts[this.index], { ...o, force: true }); }
}
