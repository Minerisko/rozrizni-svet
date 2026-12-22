import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { area, cleanCut, decodeDare, encodeDare, judge, makeGame, pieces, PLAN, ROUNDS, score, shares } from "../src/logic.js";
const data = JSON.parse(fs.readFileSync(new URL("../src/data.json", import.meta.url)));
const byId = Object.fromEntries(data.regions.map(r => [r.id, r]));

test("každý úkol se vzorovým řezem jde splnit skoro na plno", () => {
  for (const t of data.tasks.filter(t => t.sol)) {
    const { base } = judge(t, byId[t.r], t.sol);
    assert.ok(base >= (t.type === "empty" ? 950 : 999), `${t.type} ${t.r} ${JSON.stringify(t.c ?? t.a)}: ${base}`);
  }
});
test("půlení má dosažitelné řešení", () => {
  for (const t of data.tasks.filter(t => t.type === "half")) {
    const r = byId[t.r]; let best = 0;
    for (let a = 0; a < 36; a++) for (let o = -40; o <= 40; o++) {
      const x = r.w / 2 + o * 25 * Math.cos(a / 36 * Math.PI), y = r.h / 2 + o * 25 * Math.sin(a / 36 * Math.PI), dx = -Math.sin(a / 36 * Math.PI) * 500, dy = Math.cos(a / 36 * Math.PI) * 500;
      const p = r.pop.reduce((s, q) => s + (dx * (q[1] - y) - dy * (q[0] - x) >= 0 ? q[2] : 0), 0) / r.pop.reduce((s, q) => s + q[2], 0);
      best = Math.max(best, 1 - Math.abs(Math.min(p, 1 - p) - t.target) / t.target);
    }
    assert.ok(best > 0.93, `${t.r} ${t.target}: ${best}`);
  }
});
test("kusy dají dohromady celou mapu", () => {
  for (const r of data.regions) {
    const cut = pieces(r.rings, [[0, 0, r.w, r.h], [0, r.h, r.w, 0], [0, r.h / 2, r.w, r.h / 2 + 1]]);
    const sum = cut.reduce((s, c) => s + area(c.rings), 0);
    assert.ok(Math.abs(sum / area(r.rings) - 1) < 1e-6, r.id);
  }
});
test("strany řezu se doplňují a otočený řez dá stejné body", () => {
  const r = byId.CA, a = [100, 700, 1900, 800], b = [1900, 800, 100, 700];
  assert.ok(Math.abs(shares(r, a).pop + shares(r, b).pop - 1) < 1e-9);
  for (const t of data.tasks.filter(t => t.r === "CA" && t.k === 1)) assert.equal(judge(t, r, [a]).base, judge(t, r, [b]).base);
});
test("hra je pro stejné číslo stejná, má správné typy a střídá mapy", () => {
  for (let s = 0; s < 500; s++) {
    const g = makeGame(data, s);
    assert.deepEqual(g.map(t => t.type), PLAN); assert.equal(g.at(-1).k, 3); assert.equal(new Set(g.map(t => t.r)).size, ROUNDS);
  }
  assert.deepEqual(makeGame(data, 7), makeGame(data, 7));
});
test("body: rychlost, dvojnásobek, bez řezu nic", () => {
  const t = { ...data.tasks.find(t => t.type === "side") }, r = byId[t.r];
  assert.equal(score(t, r, { l: t.sol, t: 0, d: 0 }).total, 1200);
  assert.equal(score(t, r, { l: t.sol, t: 45, d: 1 }).total, 2000);
  assert.equal(score(t, r, { l: [], t: 0, d: 1 }).total, 0);
});
test("výzva odkazem přežije cestu tam a zpět, nesmysly neprojdou", () => {
  const g = makeGame(data, 99), c = g.map((t, i) => ({ l: t.sol ?? [[0, 10, 500, 600]], t: i + 0.5, d: i === 2 ? 1 : 0 }));
  const back = decodeDare(encodeDare(99, [{ n: "Žofka", c }]));
  assert.equal(back.seed, 99); assert.equal(back.runs[0].n, "Žofka"); assert.deepEqual(back.runs[0].c, c);
  const cheat = decodeDare(encodeDare(99, [{ n: "x", c: c.map(q => ({ ...q, d: 1 })) }]));
  assert.equal(cheat.runs[0].c.filter(q => q.d).length, 1);
  assert.equal(decodeDare("nesmysl"), null);
  assert.equal(cleanCut({ l: [[1, 2, 1, 2]], t: 1 }), null); assert.equal(cleanCut({ l: [[NaN, 2, 3, 4]], t: 1 }), null);
});
