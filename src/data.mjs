// Vyrobí data.json: obrysy, města, obyvatele a předem ověřené úkoly.
// Vstup: Natural Earth (geojson ve složce natural-earth) a GeoNames (balíček all-the-cities).
import fs from "node:fs";
import { createRequire } from "node:module";
import { geoAzimuthalEqualArea, geoPath, geoArea, geoCentroid, geoContains } from "d3-geo";
import { topology } from "topojson-server";
import { merge, mesh, feature } from "topojson-client";
import { presimplify, simplify } from "topojson-simplify";
import { COUNTRIES, AREAS } from "./regions.mjs";
import { area, cellKey, clipRing, dist, mulberry, shares } from "./logic.js";
process.chdir(import.meta.dirname);
const all = createRequire(import.meta.url)("all-the-cities").filter(c => !["PPLX", "PPLH", "PPLQ"].includes(c.featureCode));
const NE = process.env.NE_DIR ?? "natural-earth";
const read = f => JSON.parse(fs.readFileSync(`${NE}/${f}`)).features;
const c10 = read("ne_10m_admin_0_countries.geojson"), c50 = read("ne_50m_admin_0_countries.geojson");
// Krym patří podle mezinárodního práva Ukrajině, proto se obě země berou z ukrajinské verze dat
const ukr = read("ne_10m_admin_0_countries_ukr.geojson");
for (const list of [c10, c50]) for (const id of ["UA", "RU"]) list[list.findIndex(f => f.properties.ADM0_A3 === (id === "UA" ? "UKR" : "RUS"))] = ukr.find(f => f.properties.ADM0_A3 === (id === "UA" ? "UKR" : "RUS"));
const places = read("ne_10m_populated_places_simple.geojson").map(f => f.properties);
const norm = s => s.replace(/[łŁ]/g, "l").replace(/[øØ]/g, "o").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const iso = f => (f.properties.ISO_A2_EH !== "-99" ? f.properties.ISO_A2_EH : f.properties.ISO_A2);
const rewind = g => { // d3 chce vnější obvod po směru hodin
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return { type: "MultiPolygon", coordinates: polys.map(p => geoArea({ type: "Polygon", coordinates: p }) > 2 * Math.PI ? p.map(r => [...r].reverse()) : p) };
};
function find(name, cc) {
  const n = norm(name);
  const g = all.filter(c => c.country === cc && norm(c.name) === n).sort((a, b) => b.population - a.population)[0];
  const p = places.filter(q => q.iso_a2 === cc && [q.name, q.nameascii, q.namealt].some(x => x && norm(x) === n)).sort((a, b) => b.pop_max - a.pop_max)[0];
  if (p) return [p.longitude, p.latitude];
  if (g) return g.loc.coordinates;
  console.warn("NENALEZENO", name, cc); process.exitCode = 1; return [0, 0];
}
const SIZE = 2000;

// Promítnutá geometrie → kroužky v celých číslech
function collect(object, proj) {
  const rings = []; let cur;
  const ctx = { moveTo(x, y) { cur = [[x, y]]; rings.push(cur); }, lineTo(x, y) { cur.push([x, y]); }, closePath() {}, arc() {} };
  geoPath(proj, ctx)(object);
  return rings;
}
const round = r => r.map(p => p.map(Math.round)).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
const box = ext => { const [a, b, c, d] = ext, pts = []; for (let i = 0; i <= 20; i++) for (const y of [b, d]) pts.push([a + (c - a) * i / 20, y]); for (let i = 0; i <= 20; i++) for (const x of [a, c]) pts.push([x, b + (d - b) * i / 20]); return { type: "MultiPoint", coordinates: pts }; };

function region(id, name, acc, feats, ext, cityList, crop) {
  // jen části ležící ve výřezu
  const geo = feats.map(f => { const m = rewind(f.geometry); if (ext && !crop) m.coordinates = m.coordinates.filter(p => { const [x, y] = geoCentroid({ type: "Polygon", coordinates: p }); return x >= ext[0] && x <= ext[2] && y >= ext[1] && y <= ext[3]; }); return { type: "Feature", properties: {}, geometry: m }; }).filter(f => f.geometry.coordinates.length);
  const fc = { type: "FeatureCollection", features: geo };
  const [lon, lat] = ext && (crop || geo.length > 1 || id === "RU") ? [(ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2] : geoCentroid(fc);
  const proj = geoAzimuthalEqualArea().rotate([-lon, -lat]).precision(0).fitSize([SIZE, SIZE], crop ? box(ext) : fc);
  const b = geoPath(proj).bounds(crop ? box(ext) : fc);
  proj.translate([proj.translate()[0] - b[0][0], proj.translate()[1] - b[0][1]]);
  let w = b[1][0] - b[0][0], h = b[1][1] - b[0][1];
  if (crop) { // obdélník uvnitř zakřiveného výřezu
    const c = x => proj(x), m = (ext[0] + ext[2]) / 2, top = c([m, ext[3]])[1], bot = c([m, ext[1]])[1];
    proj.translate([proj.translate()[0], proj.translate()[1] - top]); h = bot - top;
  }
  const project = f => { const g = structuredClone(f); g.geometry.coordinates = g.geometry.coordinates.map(p => p.map(r => r.map(q => proj(q)))); return g; };
  const topo = topology({ c: { type: "FeatureCollection", features: geo.map(project) } });
  const simple = simplify(presimplify(topo), 9);
  const cliprect = (r) => { for (const l of [[0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]) { r = clipRing(r, l, 1); if (r.length < 3) return r; } return r; };
  const land = merge(simple, simple.objects.c.geometries);
  let rings = (id === "KZ" ? land.coordinates.map(p => p.slice(0, 1)) : land.coordinates).flat().map(r => r.slice(0, -1));
  if (crop) rings = rings.map(cliprect);
  rings = rings.map(round).filter(r => r.length > 2 && area([r]) > 14);
  const lines = mesh(simple, simple.objects.c, (a, b) => a !== b).coordinates.map(round).filter(l => l.length > 1 && l.some(p => p[0] >= 0 && p[0] <= w && p[1] >= 0 && p[1] <= h));
  const cities = cityList.map(([cs, en, cc]) => { const [x, y] = proj(find(en, cc)); return [cs, Math.round(x), Math.round(y)]; });
  for (const c of cities) if (c[1] < -5 || c[2] < -5 || c[1] > w + 5 || c[2] > h + 5) console.warn("mimo mapu", id, c);
  const out = { id, name, acc, w: Math.round(w), h: Math.round(h), km: +(6371 / proj.scale()).toFixed(3), rings, lines, cities, crop: crop ? 1 : 0 };
  if (cityList[0][2] === id) {
    out.pop = all.filter(c => c.country === id && c.population > 0 && (!ext || (([x, y]) => x >= ext[0] && x <= ext[2] && y >= ext[1] && y <= ext[3])(c.loc.coordinates))).sort((a, b) => b.population - a.population).slice(0, 450).map(c => [...proj(c.loc.coordinates).map(Math.round), Math.max(1, Math.round(c.population / 1000))]);
  }
  return out;
}

const regions = [];
for (const [id, name, acc, ext, cities] of COUNTRIES) {
  const f = c10.filter(f => iso(f) === id && f.properties.TYPE !== "Dependency");
  regions.push(region(id, name, acc, f, ext, cities.split(",").map(s => { const [cs, en = cs] = s.split("|"); return [cs, en, id]; }), false));
}
for (const a of AREAS) {
  const cities = a.cities.split(",").map(s => { const [cs, en, cc] = s.split("|"); return [cs, en || cs, cc]; });
  const f = c50.filter(f => a.all ? f.properties.NAME !== "Antarctica" : f.properties.CONTINENT === a.cont);
  // u výřezů vezmi jen to, co je poblíž, jinak promítání protistrany zeměkoule kazí obrys
  const near = a.all ? f.map(q => ({ ...q, geometry: { type: "MultiPolygon", coordinates: rewind(q.geometry).coordinates.filter(p => p[0].some(([x, y]) => x > a.ext[0] - 5 && x < a.ext[2] + 5 && y > a.ext[1] - 5 && y < a.ext[3] + 5)) } })).filter(q => q.geometry.coordinates.length) : f;
  regions.push(region(a.id, a.name, a.acc, near, a.ext, cities, !!a.all));
}

// ---- úkoly ----
const rnd = mulberry(20261222), pick = (arr, n) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const R = l => l.map(Math.round);
const lineAt = (ang, off, r) => { const c = Math.cos(ang), s = Math.sin(ang), cx = r.w / 2 - s * off, cy = r.h / 2 + c * off; return [cx - c * 1500, cy - s * 1500, cx + c * 1500, cy + s * 1500]; };
const tasks = [], GAP = 45; // nejmenší odstup řešení od měst, 2000 = celá mapa

function solveSplit(r, c, k) {
  const pts = c.map(i => r.cities[i]), cand = new Map();
  for (let a = 0; a < 60; a++) { // nejširší mezera pro každé rozdělení měst přímkou
    const ang = Math.PI * a / 60, base = lineAt(ang, 0, r), d = pts.map(p => dist(base, p[1], p[2])).sort((x, y) => x - y);
    for (let i = 1; i < d.length; i++) {
      const m = (d[i] - d[i - 1]) / 2; if (m < GAP) continue;
      const l = lineAt(ang, (d[i] + d[i - 1]) / 2, r); let key = pts.map(p => dist(l, p[1], p[2]) >= 0 ? 1 : 0); if (key[0]) key = key.map(x => 1 - x);
      key = key.join(""); if (!cand.has(key) || cand.get(key).m < m) cand.set(key, { l, m });
    }
  }
  const L = [...cand.values()]; let best = null;
  const go = (s, set, m) => {
    if (set.length === k) { if (new Set(pts.map(p => cellKey(set, p[1], p[2]))).size === pts.length && (!best || m > best.m)) best = { m, set: [...set] }; return; }
    for (let i = s; i < L.length; i++) go(i + 1, [...set, L[i].l], Math.min(m, L[i].m));
  };
  go(0, [], 1e9);
  return best?.set.map(R);
}
for (const r of regions) {
  const idx = r.cities.map((_, i) => i), big = !r.pop, far = (a, b) => Math.hypot(r.cities[a][1] - r.cities[b][1], r.cities[a][2] - r.cities[b][2]);
  const seen = new Set(), add = (t, key) => { if (seen.has(key)) return false; seen.add(key); tasks.push({ ...t, r: r.id }); return true; };
  for (const [n, k, want] of [[4, 2, 5], [6, 3, big ? 8 : 4]]) {
    if (r.cities.length < n) continue;
    for (let got = 0, i = 0; got < want && i < 60; i++) {
      const c = pick(idx, n).sort((a, b) => a - b); if (c.some((a, i) => c.some((b, j) => j > i && far(a, b) < 2 * GAP))) continue;
      const sol = solveSplit(r, c, k); if (sol && add({ type: "split", k, c, sol }, "s" + c)) got++;
    }
  }
  if (r.cities.length >= 7) for (let got = 0, i = 0; got < (big ? 18 : 3) && i < 400; i++) {
    const l = lineAt(rnd() * Math.PI, (rnd() - 0.5) * Math.min(r.w, r.h) * 0.5, r);
    const d = idx.map(i => [i, dist(l, r.cities[i][1], r.cities[i][2])]), lim = big ? 420 : 900;
    const a = pick(d.filter(q => q[1] > 40 && q[1] < lim), 3), b = pick(d.filter(q => q[1] < -40 && q[1] > -lim), 3);
    if (a.length < 3 || b.length < 3) continue;
    // aby to nešlo vyřešit pouhým vodorovným nebo svislým řezem od oka vždycky stejně, stačí různost sestav
    const A = a.map(q => q[0]).sort((x, y) => x - y), B = b.map(q => q[0]).sort((x, y) => x - y);
    if (add({ type: "side", k: 1, a: A, b: B, sol: [R(l)] }, "d" + A + "|" + B)) got++;
  }
  for (let got = 0, i = 0; got < (big ? 6 : 3) && i < 200; i++) {
    const c = pick(idx, 2).sort((a, b) => a - b); if (far(...c) < 600) continue;
    const [p, q] = c.map(i => r.cities[i]);
    if (add({ type: "through", k: 1, c, sol: [[p[1], p[2], q[1], q[2]]] }, "t" + c)) got++;
  }
  if (r.pop) {
    const popLine = target => { let best; for (let a = 0; a < 180; a += 3) for (const s of [1, -1]) {
      const ang = Math.PI * a / 180, base = lineAt(ang, 0, r), q = r.pop.map(p => [dist(base, p[0], p[1]) * s, p[2]]).sort((x, y) => x[0] - y[0]);
      const tot = q.reduce((x, y) => x + y[1], 0); let sum = 0, off = q[0][0];
      for (let i = 0; i < q.length && (sum + q[i][1]) / tot <= target; i++) { sum += q[i][1]; off = i + 1 < q.length ? (q[i][0] + q[i + 1][0]) / 2 : q[i][0]; }
      const l = lineAt(ang, off * s, r), sh = shares(r, l), ar = s > 0 ? 1 - sh.area : sh.area, po = s > 0 ? 1 - sh.pop : sh.pop;
      if (po <= target + 1e-9 && (!best || ar > best.ar)) best = { ar, po, l };
    } return best; };
    const top = Math.max(...r.pop.map(p => p[2])) / r.pop.reduce((a, p) => a + p[2], 0);
    if (top < 0.33) for (const target of [0.5, 0.25]) add({ type: "half", k: 1, target }, "h" + target);
    const line = R(popLine(0.096).l), one = shares(r, line), free = one.pop < 0.5 ? one.area : 1 - one.area; // rezerva na zaokrouhlení
    if (free > 0.38) add({ type: "empty", k: 1, best: +free.toFixed(4), sol: [line] }, "e");
  }
}
fs.writeFileSync("data.json", JSON.stringify({ regions, tasks }));
const count = {}; for (const t of tasks) count[t.type + t.k] = (count[t.type + t.k] ?? 0) + 1;
console.log("data.json", Math.round(fs.statSync("data.json").size / 1024), "kB", regions.length, "map", count, "bodů", regions.reduce((a, r) => a + r.rings.flat().length, 0));
