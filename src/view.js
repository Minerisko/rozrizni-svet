// Kreslení mapy na podložce: řezy, rozestoupení kusů, města a obyvatelé
import { cellKey, dist, pieces, shares } from "./logic.js";

const PAPERS = ["#2447d6", "#0a6b50", "#6b2fc4", "#c4261d", "#17607f"];
const INK = "#1b1433", WHITE = "#ffffff", YELLOW = "#ffd92e";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = t => 1 - (1 - t) ** 3;

export class View {
  constructor(canvas, { onchange = () => {}, font = "Archivo" } = {}) {
    this.c = canvas; this.g = canvas.getContext("2d"); this.font = font; this.onchange = onchange;
    this.lines = []; this.k = 0; this.cut = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener("pointerdown", e => this.down(e));
    canvas.addEventListener("pointermove", e => this.move(e));
    for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, () => this.up());
    canvas.addEventListener("keydown", e => this.key(e));
    this.resize();
  }
  resize() {
    const r = this.c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    this.W = r.width; this.H = r.height;
    this.c.width = Math.round(r.width * d); this.c.height = Math.round(r.height * d);
    this.g.setTransform(d, 0, 0, d, 0, 0);
    this.fit(); this.draw();
  }
  fit() {
    if (!this.r) return;
    const p = Math.min(44, this.W * 0.07);
    this.s = Math.max(0.01, Math.min((this.W - 2 * p) / this.r.w, (this.H - 2 * p) / this.r.h));
    this.ox = (this.W - this.r.w * this.s) / 2; this.oy = (this.H - this.r.h * this.s) / 2;
  }
  px(x, y) { return [this.ox + x * this.s, this.oy + y * this.s]; }
  un(x, y) { return [(x - this.ox) / this.s, (y - this.oy) / this.s]; }

  // Nový úkol. k = kolik řezů se smí udělat
  open(region, k) {
    this.r = region; this.k = k; this.lines = []; this.cut = null; this.drag = null;
    cancelAnimationFrame(this.raf);
    this.color = PAPERS[[...region.id].reduce((a, c) => a + c.charCodeAt(0), 0) % PAPERS.length];
    this.fit(); this.draw();
  }
  undo() { this.lines.pop(); this.onchange(); this.draw(); }

  pos(e) { const r = this.c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  down(e) {
    if (!this.k || this.cut) return;
    const [x, y] = this.pos(e); let hit = null, best = 26;
    this.lines.forEach((l, i) => [0, 2].forEach(o => {
      const [hx, hy] = this.px(l[o], l[o + 1]), d = Math.hypot(hx - x, hy - y);
      if (d < best) { best = d; hit = [i, o]; }
    }));
    if (!hit) {
      const u = this.un(x, y), full = this.lines.length === this.k;
      this.before = full ? this.lines.at(-1) : null;
      if (full) this.lines.pop();
      this.lines.push([...u, ...u]); hit = [this.lines.length - 1, 2];
    } else this.before = [...this.lines[hit[0]]];
    this.drag = hit; this.c.setPointerCapture(e.pointerId); this.c.focus({ preventScroll: true }); this.draw();
  }
  move(e) {
    if (!this.drag) return;
    const [x, y] = this.pos(e), [i, o] = this.drag;
    const u = this.un(Math.max(8, Math.min(this.W - 8, x)), Math.max(8, Math.min(this.H - 8, y)));
    this.lines[i][o] = u[0]; this.lines[i][o + 1] = u[1];
    this.draw();
  }
  up() {
    if (!this.drag) return;
    const [i] = this.drag, l = this.lines[i];
    if (Math.hypot(l[2] - l[0], l[3] - l[1]) * this.s < 24) { this.lines.splice(i, 1); if (this.before) this.lines.splice(i, 0, this.before); }
    this.drag = null; this.onchange(); this.draw();
  }
  // Klávesnice: N nový řez, šipky posun, Shift + šipky otočení
  key(e) {
    if (!this.k || this.cut) return;
    if (e.key.toLowerCase() === "n" && this.lines.length < this.k) {
      const { w, h } = this.r; this.lines.push([w * 0.15, h / 2, w * 0.85, h / 2]);
    } else if (e.key.startsWith("Arrow") && this.lines.length) {
      const l = this.lines.at(-1), a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.shiftKey) {
        const t = (a[0] + a[1]) * 0.03, mx = (l[0] + l[2]) / 2, my = (l[1] + l[3]) / 2, c = Math.cos(t), s = Math.sin(t);
        for (const o of [0, 2]) { const x = l[o] - mx, y = l[o + 1] - my; l[o] = mx + x * c - y * s; l[o + 1] = my + x * s + y * c; }
      } else for (const o of [0, 2]) { l[o] += a[0] * 14; l[o + 1] += a[1] * 14; }
      e.preventDefault();
    } else return;
    this.onchange(); this.draw();
  }

  // Rozřízne mapu a ukáže výsledek. marks: {cities:[{i, look, bad}], pop}
  slice(lines, marks = {}, animate = true) {
    this.k = 0;
    const cells = pieces(this.r.rings, lines).map(c => {
      const path = new Path2D();
      for (const r of c.rings) { r.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]))); path.closePath(); }
      return { key: c.key, path };
    });
    const gap = Math.min(20, this.W * 0.03) / this.s;
    const shift = key => lines.reduce((o, l, i) => {
      const n = Math.hypot(l[2] - l[0], l[3] - l[1]), s = key[i] === "1" ? 1 : -1;
      return [o[0] - (l[3] - l[1]) / n * s * gap, o[1] + (l[2] - l[0]) / n * s * gap];
    }, [0, 0]);
    this.cut = { lines, cells, shift, marks, t: 1 };
    cancelAnimationFrame(this.raf);
    if (!animate || still()) return Promise.resolve(this.draw());
    return new Promise(done => {
      const t0 = performance.now(), blade = 260 * lines.length, total = blade + 650;
      const step = now => {
        const e = Math.max(0, now - t0);
        this.cut.blade = Math.min(lines.length, e / 260);
        this.cut.t = ease(Math.max(0, Math.min(1, (e - blade) / 650)));
        this.draw();
        if (e < total) this.raf = requestAnimationFrame(step); else done();
      };
      this.cut.t = 0; this.cut.blade = 0; this.raf = requestAnimationFrame(step);
    });
  }

  paper(path, dx, dy) {
    const g = this.g, k = this.s * (g.getTransform().a || 1);
    g.save(); g.translate(this.ox + dx * this.s, this.oy + dy * this.s); g.scale(this.s, this.s);
    g.shadowColor = "rgba(60,10,45,.45)"; g.shadowBlur = 10; g.shadowOffsetY = 5; g.shadowOffsetX = 0;
    g.fillStyle = this.color; g.fill(path);
    g.shadowColor = "transparent"; g.clip(path);
    g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 1 / this.s; g.stroke(this.borders()); g.restore();
    return k;
  }
  borders() {
    if (this.r.path) return this.r.path;
    const p = new Path2D();
    for (const l of this.r.lines) l.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])));
    return (this.r.path = p);
  }
  land() {
    if (this.r.land) return this.r.land;
    const p = new Path2D();
    for (const r of this.r.rings) { r.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); }
    return (this.r.land = p);
  }
  line(l, part = 1) { // přímka přes celou podložku
    const g = this.g, [ax, ay] = this.px(l[0], l[1]), [bx, by] = this.px(l[2], l[3]), n = Math.hypot(bx - ax, by - ay);
    if (n < 1) return;
    const ux = (bx - ax) / n, uy = (by - ay) / n, mx = (ax + bx) / 2, my = (ay + by) / 2, R = this.W + this.H;
    // jen viditelná část, aby čepel nejela zbytečně mimo obraz
    let lo = -R, hi = R;
    for (const [p, u, m] of [[mx, ux, this.W], [my, uy, this.H]]) if (Math.abs(u) > 1e-6) { const a = -p / u, b = (m - p) / u; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); }
    const end = lo + (hi - lo) * part;
    g.beginPath(); g.moveTo(mx + ux * lo, my + uy * lo); g.lineTo(mx + ux * end, my + uy * end); g.stroke();
  }

  draw() {
    const g = this.g; if (!this.r || !this.W) return;
    g.clearRect(0, 0, this.W, this.H);
    if (!this.cut) {
      this.paper(this.land(), 0, 0);
      for (const l of this.lines) {
        g.strokeStyle = INK; g.lineWidth = 5; this.line(l); g.strokeStyle = WHITE; g.lineWidth = 2; this.line(l);
        for (const o of [0, 2]) { const [x, y] = this.px(l[o], l[o + 1]); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = WHITE; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke(); }
      }
      return;
    }
    const { cells, shift, lines, marks, t, blade } = this.cut;
    if (t === 0) {
      this.paper(this.land(), 0, 0);
      lines.forEach((l, i) => { const p = Math.max(0, Math.min(1, blade - i)); if (p) { g.strokeStyle = WHITE; g.lineWidth = 3; this.line(l, p); } });
      return;
    }
    const off = key => shift(key).map(v => v * t);
    for (const c of cells) this.paper(c.path, ...off(c.key));
    if (t < 0.35) return;
    g.globalAlpha = Math.min(1, (t - 0.35) / 0.4);
    if (marks.pop) this.people(off);
    this.cities(off, marks.cities ?? []);
    g.globalAlpha = 1;
  }
  people(off) {
    const g = this.g, { lines } = this.cut, a = g.globalAlpha; g.fillStyle = YELLOW; g.globalAlpha = a * 0.75;
    const sum = this.r.pop.reduce((s, p) => s + p[2], 0), k = Math.min(this.W, this.H) * 0.16;
    for (const [x, y, n] of this.r.pop) {
      const [dx, dy] = off(cellKey(lines, x, y)), [cx, cy] = this.px(x + dx, y + dy);
      g.beginPath(); g.arc(cx, cy, Math.max(1.3, Math.sqrt(n / sum) * k), 0, 7); g.fill();
    }
    g.globalAlpha = a;
    if (lines.length !== 1) return;
    // popisek podílu na každé straně, co nejdál od řezu
    const p = shares(this.r, lines[0]).pop;
    for (const s of [1, -1]) {
      let sx = 0, sy = 0, n = 0;
      for (const r of this.r.rings) for (const [x, y] of r) if (dist(lines[0], x, y) * s > 0) { sx += x; sy += y; n++; }
      if (!n) continue;
      const [dx, dy] = off(s > 0 ? "1" : "0"), [cx, cy] = this.px(sx / n + dx, sy / n + dy);
      this.tag(`${Math.round((s > 0 ? p : 1 - p) * 100)} % lidí`, cx, cy, { bg: INK, fg: WHITE, size: 19, center: true, placed: [] });
    }
  }
  tag(text, x, y, { bg, fg, size, center, placed, edge }) {
    const g = this.g; g.font = `700 ${size}px "${this.font}", sans-serif`; g.textBaseline = "middle";
    const w = g.measureText(text).width + 12, h = size + 9;
    const spots = center ? [[x - w / 2, y - h / 2]] : [[x + 10, y - h / 2], [x - 10 - w, y - h / 2], [x - w / 2, y - h - 10], [x - w / 2, y + 10], [x + 8, y - h - 6], [x + 8, y + 6], [x - w - 8, y - h - 6], [x - w - 8, y + 6]];
    const cost = ([a, b]) => placed.reduce((s, q) => s + Math.max(0, Math.min(a + w, q[0] + q[2]) - Math.max(a, q[0])) * Math.max(0, Math.min(b + h, q[1] + q[3]) - Math.max(b, q[1])), 0)
      + 50 * (Math.max(0, 2 - a) + Math.max(0, a + w - this.W + 2) + Math.max(0, 2 - b) + Math.max(0, b + h - this.H + 2));
    let [a, b] = spots.reduce((m, s) => (cost(s) < cost(m) ? s : m));
    a = Math.max(2, Math.min(this.W - w - 2, a)); b = Math.max(2, Math.min(this.H - h - 2, b));
    placed.push([a, b, w, h]);
    g.fillStyle = bg; g.beginPath(); g.roundRect(a, b, w, h, 4); g.fill();
    if (edge) { g.strokeStyle = edge; g.lineWidth = 3; g.stroke(); }
    g.fillStyle = fg; g.fillText(text, a + 6, b + h / 2 + 1);
  }
  cities(off, list) {
    const g = this.g, { lines } = this.cut, small = this.W < 600;
    const at = list.map(({ i }) => { const [, x, y] = this.r.cities[i], [dx, dy] = off(cellKey(lines, x, y)); return this.px(x + dx, y + dy); });
    const placed = at.map(([x, y]) => [x - 7, y - 7, 14, 14]);
    list.forEach(({ i, look, bad }, n) => {
      const [x, y] = at[n], bg = look === "b" ? YELLOW : WHITE;
      g.beginPath(); look === "b" ? g.rect(x - 6, y - 6, 12, 12) : g.arc(x, y, 6.5, 0, 7);
      g.fillStyle = bg; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
      this.tag((bad ? "✕ " : "") + this.r.cities[i][0], x, y, { bg: bad ? INK : bg, fg: bad ? WHITE : INK, size: small ? 13 : 15, placed, edge: bad ? bg : null });
    });
  }
}
