// Pravidla a geometrie. Bez závislosti na prohlížeči, testuje se v Node.
export const ROUND_TIME = 45, VERSION = 1, MAX_PLAYERS = 8, SPEED = 200;
export const PLAN = ["side", "half", "split", "through", "empty", "side", "split"];
export const ROUNDS = PLAN.length;

export const mulberry = a => () => {
  a |= 0; a = a + 0x6d2b79f5 | 0;
  let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

// Řez je [x1, y1, x2, y2] a platí jako nekonečná přímka
export const dist = (l, x, y) => {
  const dx = l[2] - l[0], dy = l[3] - l[1];
  return (dx * (y - l[1]) - dy * (x - l[0])) / Math.hypot(dx, dy);
};
export const cellKey = (lines, x, y) => lines.map(l => (dist(l, x, y) >= 0 ? "1" : "0")).join("");

export function clipRing(ring, line, sign) {
  const out = [], n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], da = dist(line, a[0], a[1]) * sign, db = dist(line, b[0], b[1]) * sign;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
export const area = rings => {
  let s = 0;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(s / 2);
};
// Kusy mapy po rozříznutí: [{key, rings}]
export function pieces(rings, lines) {
  let cells = [{ key: "", rings }];
  for (const l of lines) cells = cells.flatMap(c => [1, -1].map(s => ({
    key: c.key + (s > 0 ? "1" : "0"),
    rings: c.rings.map(r => clipRing(r, l, s)).filter(r => r.length > 2),
  }))).filter(c => c.rings.length);
  return cells;
}

// Podíl obyvatel a rozlohy na straně 1
export function shares(region, line) {
  let p = 0, all = 0;
  for (const [x, y, n] of region.pop) { all += n; if (dist(line, x, y) >= 0) p += n; }
  return { pop: p / all, area: area(region.rings.map(r => clipRing(r, line, 1)).filter(r => r.length > 2)) / area(region.rings) };
}

const clamp = v => Math.max(0, Math.min(1, v));

// Základ 0–1000 a čísla k vysvětlení výsledku
export function judge(task, region, lines) {
  if (!lines.length) return { base: 0, none: true };
  const l = lines[0], pt = i => region.cities[i];
  if (task.type === "split") {
    const groups = new Set(task.c.map(i => cellKey(lines, pt(i)[1], pt(i)[2]))).size;
    return { base: Math.round(1000 * (groups - 1) / (task.c.length - 1)), groups };
  }
  if (task.type === "side") {
    const s = i => dist(l, pt(i)[1], pt(i)[2]) >= 0;
    const n = task.a.length + task.b.length;
    const ok = task.a.filter(s).length + task.b.filter(i => !s(i)).length;
    const flip = ok < n - ok, good = Math.max(ok, n - ok);
    const wrong = [...task.a.filter(i => s(i) === flip), ...task.b.filter(i => s(i) !== flip)];
    return { base: Math.round(1000 * clamp((good - n / 2) / (n / 2))), good, n, wrong };
  }
  if (task.type === "through") {
    const km = task.c.map(i => Math.abs(dist(l, pt(i)[1], pt(i)[2])) * region.km);
    const mean = km.reduce((a, b) => a + b) / km.length;
    return { base: Math.round(1000 * clamp(1 - mean / (0.18 * 2000 * region.km)) ** 1.5), km };
  }
  const s = shares(region, l);
  if (task.type === "half") {
    const pop = Math.min(s.pop, 1 - s.pop), t = task.target;
    return { base: Math.round(1000 * clamp(1 - Math.abs(pop - t) / t) ** 1.3), pop: s.pop, area: s.area, small: pop };
  }
  // empty: větší volná plocha je lepší, ale nad 10 % obyvatel body rychle mizí
  const sides = [s, { pop: 1 - s.pop, area: 1 - s.area }].map(q => ({
    ...q, v: clamp(q.area / task.best) * clamp(1 - Math.max(0, q.pop - 0.1) / 0.1),
  }));
  const pick = sides[1].v > sides[0].v || (sides[0].v === sides[1].v && sides[1].pop < sides[0].pop) ? 1 : 0;
  return { base: Math.round(1000 * sides[pick].v), pop: s.pop, area: s.area, cutPop: sides[pick].pop, cutArea: sides[pick].area, side: pick ? 0 : 1 };
}

export function score(task, region, cut) {
  const r = judge(task, region, cut.l);
  const speed = Math.round(r.base / 1000 * SPEED * clamp(1 - cut.t / ROUND_TIME));
  return { ...r, speed, total: (r.base + speed) * (cut.d ? 2 : 1) };
}

export function makeGame(data, seed) {
  const rnd = mulberry(seed), used = new Set(), byId = Object.fromEntries(data.regions.map(r => [r.id, r]));
  return PLAN.map((type, i) => {
    const hard = i === ROUNDS - 1;
    const fits = t => t.type === type && (type !== "split" || (t.k === 3) === hard);
    let pool = data.tasks.filter(t => fits(t) && !used.has(t.r));
    if (!pool.length) pool = data.tasks.filter(fits);
    // nejdřív oblast, pak úkol, aby se oblasti střídaly rovnoměrně
    const regions = [...new Set(pool.map(t => t.r))], r = regions[Math.floor(rnd() * regions.length)];
    const own = pool.filter(t => t.r === r), task = own[Math.floor(rnd() * own.length)];
    used.add(r);
    return { ...task, region: byId[r] };
  });
}

export const cleanName = v => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, 16) || "Hráč";

// Řez od někoho jiného (ze sítě nebo z odkazu) projde jen v očekávaném tvaru
export function cleanCut(c, k = 3) {
  if (!c || !Array.isArray(c.l) || !Number.isFinite(c.t)) return null;
  const l = c.l.slice(0, k);
  if (!l.every(q => Array.isArray(q) && q.length === 4 && q.every(v => Number.isFinite(v) && Math.abs(v) < 20000) && Math.hypot(q[2] - q[0], q[3] - q[1]) > 1)) return null;
  return { l: l.map(q => q.map(Math.round)), t: Math.max(0, Math.min(ROUND_TIME, c.t)), d: c.d ? 1 : 0 };
}
export function cleanRun(run) {
  if (!run || !Array.isArray(run.c) || run.c.length !== ROUNDS) return null;
  let joker = false;
  const c = run.c.map((x, i) => cleanCut(x, PLAN[i] === "split" ? (i === ROUNDS - 1 ? 3 : 2) : 1) ?? { l: [], t: ROUND_TIME, d: 0 });
  for (const x of c) { if (x.d && joker) x.d = 0; if (x.d) joker = true; }
  return { n: cleanName(run.n), c };
}

const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)));
export const encodeDare = (seed, runs) => b64(JSON.stringify([VERSION, seed, runs.slice(0, 6).map(r => [r.n, r.c.map(c => [c.l.flat(), Math.round(c.t * 10), c.d])])]));
export function decodeDare(text) {
  try {
    const [v, seed, runs] = JSON.parse(unb64(text));
    if (v !== VERSION || !Number.isInteger(seed)) return null;
    const list = runs.slice(0, 6).map(([n, c]) => cleanRun({ n, c: c.map(([f, t, d]) => ({ l: Array.from({ length: f.length / 4 }, (_, i) => f.slice(i * 4, i * 4 + 4)), t: t / 10, d })) })).filter(Boolean);
    return { seed: seed >>> 0, runs: list };
  } catch { return null; }
}
const ALPHA = "ABCDEFGHJKLMNPRSTUVWXYZ";
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => ALPHA[b % ALPHA.length]).join("");
