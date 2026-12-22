import data from "./data.json";
import { cleanName, decodeDare, encodeDare, makeGame, ROUND_TIME, ROUNDS, score, SPEED } from "./logic.js";
import { hostRoom, joinRoom } from "./net.js";
import { View } from "./view.js";

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const num = n => n.toLocaleString("cs-CZ");
const pct = v => `${Math.round(v * 100)} %`;
const store = { get: k => { try { return localStorage.getItem("rozrizni-" + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem("rozrizni-" + k, v); } catch { /* soukromé okno */ } } };
const COLORS = ["#1b1433", "#c4261d", "#0a6b50", "#2447d6", "#8a4b00", "#6b2fc4", "#17607f", "#5a5a5a"];

const view = new View($("map"), { onchange: () => buttons() });
const demo = new View($("demo"));
let S = null, room = null, dare = null, tick = 0, demoTimer = 0;

// ---- zvuk ----
let audio = null, mute = store.get("mute") === "1";
function sound(kind) {
  if (mute) return;
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime, out = audio.createGain(); out.connect(audio.destination);
    if (kind === "cut") {
      const b = audio.createBuffer(1, audio.sampleRate * 0.25, audio.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length);
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(); s.buffer = b; f.type = "bandpass"; f.frequency.setValueAtTime(2500, t); f.frequency.linearRampToValueAtTime(6000, t + 0.25);
      s.connect(f).connect(out); out.gain.value = 0.35; s.start();
    } else [0, 1, 2].slice(0, kind).forEach(i => {
      const o = audio.createOscillator(), g = audio.createGain(); o.type = "triangle"; o.frequency.value = [392, 523, 784][i];
      g.gain.setValueAtTime(0, t + i * 0.09); g.gain.linearRampToValueAtTime(0.16, t + i * 0.09 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.35);
      o.connect(g).connect(out); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.4);
    });
  } catch { /* bez zvuku */ }
}

// ---- obrazovky ----
function show(id) {
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== id;
  clearTimeout(demoTimer);
  if (id === "home") playDemo();
  if (id === "game") view.resize();
}
function playDemo() {
  const pool = data.tasks.filter(t => t.type === "split"), t = pool[Math.floor(Math.random() * pool.length)], r = data.regions.find(r => r.id === t.r);
  demo.open(r, 0); demo.resize();
  demoTimer = setTimeout(async () => {
    if (document.hidden || $("home").hidden) return void (demoTimer = setTimeout(playDemo, 2000));
    await demo.slice(t.sol, { cities: t.c.map(i => ({ i, look: "a" })) });
    demoTimer = setTimeout(playDemo, 4200);
  }, 900);
}
function home(note = "") {
  room?.close(); room = null; S = null; clearInterval(tick);
  $("note").textContent = note; $("note").hidden = !note;
  const best = +store.get("best");
  $("best").hidden = !best; $("best").textContent = `Tvůj rekord: ${num(best)} bodů`;
  $("dare").hidden = !dare;
  if (dare) {
    const game = makeGame(data, dare.seed);
    $("dareList").replaceChildren(...dare.runs.map(r => ({ n: r.n, p: total(game, r.c) })).sort((a, b) => b.p - a.p).map(r => el("li", {}, el("span", { textContent: r.n }), el("b", { textContent: num(r.p) }))));
  }
  show("home");
}
const total = (game, cuts) => cuts.reduce((s, c, i) => s + score(game[i], game[i].region, c).total, 0);
const myName = () => { const n = cleanName($("name").value); store.set("name", n); return n; };

// ---- partie ----
// players: [{id, name, cuts:[…]}], já jsem S.me
function begin(seed, players, me, mode) {
  S = { seed, game: makeGame(data, seed), players: players.map((p, i) => ({ ...p, cuts: p.cuts ?? [], color: COLORS[i % COLORS.length] })), me, mode, i: -1, joker: true, phase: "" };
}
const mine = () => S.players.find(p => p.id === S.me);
const upTo = (p, n) => S.game.slice(0, n).reduce((s, t, i) => s + (p.cuts[i] ? score(t, t.region, p.cuts[i]).total : 0), 0);
const solo = (seed, runs = [], mode = "solo") => { begin(seed, [{ id: "me", name: myName() }, ...runs.map((r, i) => ({ id: "r" + i, name: r.n, cuts: r.c }))], "me", mode); round(0); };

const chip = (r, i, look) => el("li", { className: look, textContent: r.cities[i][0] });
function describe(t) {
  const r = t.region, row = (list, look) => el("ul", { className: "chips" }, ...list.map(i => chip(r, i, look)));
  if (t.type === "split") return [`${t.k === 2 ? "Dvěma" : "Třemi"} řezy rozděl ${r.acc} tak, aby každé město mělo vlastní kus.`, row(t.c, "a")];
  if (t.type === "side") return ["Jedním řezem odděl bílá města od žlutých.", row(t.a, "a"), row(t.b, "b")];
  if (t.type === "through") return ["Veď řez co nejblíž oběma městům.", row(t.c, "a")];
  if (t.type === "half") return [t.target === 0.5 ? `Rozřízni ${r.acc} tak, aby na obou stranách žilo stejně lidí.` : `Odřízni z mapy (${r.name}) kus, kde žije přesně čtvrtina lidí.`, el("p", { className: "hint", textContent: "Počítají se obyvatelé největších měst a obcí." })];
  return [`Odřízni co největší kus území (${r.name}), kde žije nejvýš 10 % lidí.`, el("p", { className: "hint", textContent: "Hledej prázdno: pouště, hory, tundru, prales." })];
}

function round(i) {
  const t = S.game[i]; S.i = i; S.phase = "cut"; S.double = false; S.sent = false;
  show("game"); $("game").dataset.phase = "cut";
  $("where").textContent = `Kolo ${i + 1} z ${ROUNDS} · ${t.region.name}`;
  $("task").replaceChildren(...describe(t).map((x, n) => (n ? x : el("h2", { textContent: x }))));
  $("points").textContent = num(upTo(mine(), i));
  $("result").hidden = true; $("tools").hidden = false; $("wait").hidden = true;
  view.open(t.region, t.k); view.resize(); view.c.focus({ preventScroll: true });
  buttons();
  S.start = performance.now(); clearInterval(tick); tick = setInterval(clock, 100); clock();
}
function clock() {
  if (S?.phase !== "cut") return clearInterval(tick);
  const left = Math.max(0, ROUND_TIME - (performance.now() - S.start) / 1000);
  $("time").textContent = Math.ceil(left); $("bar").style.transform = `scaleX(${left / ROUND_TIME})`;
  $("game").classList.toggle("hurry", left <= 10);
  if (left <= 0) submit();
}
function buttons() {
  if (!S || S.phase !== "cut") return;
  const { k } = S.game[S.i], n = view.lines.length;
  $("undo").disabled = !n; $("go").disabled = n < 1;
  $("go").textContent = k > 1 ? `Říznout (${n}/${k})` : "Říznout";
  $("double").hidden = !S.joker; $("double").setAttribute("aria-pressed", S.double);
  $("tip").hidden = n > 0;
}
function submit() {
  if (S.phase !== "cut") return;
  if (view.drag) view.up();
  S.phase = "wait"; clearInterval(tick); $("game").classList.remove("hurry");
  const cut = { l: view.lines.map(l => l.map(Math.round)), t: +Math.min(ROUND_TIME, (performance.now() - S.start) / 1000).toFixed(1), d: S.double ? 1 : 0 };
  if (cut.d) S.joker = false;
  view.k = 0;
  if (S.mode === "live") {
    $("tools").hidden = true; $("wait").hidden = false; $("wait").textContent = "Řez je odeslaný. Čeká se na ostatní.";
    room.cut(S.i, cut);
  } else { mine().cuts[S.i] = cut; reveal(); }
}

const marks = (t, res) => {
  if (t.type === "side") { const bad = new Set(res.wrong); return { cities: [...t.a.map(i => ({ i, look: "a", bad: bad.has(i) })), ...t.b.map(i => ({ i, look: "b", bad: bad.has(i) }))] }; }
  if (t.c) return { cities: t.c.map(i => ({ i, look: "a" })) };
  return { pop: true };
};
function explain(t, r) {
  if (r.none) return "Bez řezu, bez bodů.";
  if (t.type === "split") return r.groups === t.c.length ? "Každé město má svůj kus." : r.groups === 1 ? "Všechna města zůstala pohromadě." : `Města jsou na ${r.groups} kusech, cíl byl ${t.c.length}.`;
  if (t.type === "side") return r.wrong.length ? `${r.good} ze ${r.n} měst na správné straně.` : "Všechna města jsou na správné straně.";
  if (t.type === "through") return t.c.map((i, n) => `${t.region.cities[i][0]}: ${num(Math.round(r.km[n]))} km od řezu`).join(", ") + ".";
  if (t.type === "half") return `Menší část má ${pct(r.small)} lidí, cíl byl ${pct(t.target)}. Rozloha je rozdělená ${pct(r.area)} a ${pct(1 - r.area)}.`;
  return `Odkrojený kus má ${pct(r.cutArea)} rozlohy a ${pct(r.cutPop)} lidí. Nejlepší řez dá ${pct(t.best)} rozlohy.`;
}
function look(id, animate) {
  const t = S.game[S.i], p = S.players.find(p => p.id === id), cut = p ? p.cuts[S.i] ?? { l: [], t: ROUND_TIME } : { l: t.sol, t: ROUND_TIME };
  const res = score(t, t.region, cut);
  for (const b of $("rows").querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.id === id);
  $("say").textContent = (p ? "" : "Vzorový řez. ") + explain(t, res);
  const gain = p && cut.l.length ? `${num(res.base)} za řez + ${num(res.speed)} za rychlost${cut.d ? ", dvojnásobek" : ""}` : "";
  $("gain").textContent = gain;
  return view.slice(cut.l, marks(t, res), animate);
}
async function reveal() {
  const at = S, i = S.i, t = S.game[i]; S.phase = "reveal"; $("game").dataset.phase = "reveal";
  clearInterval(tick); $("game").classList.remove("hurry");
  $("tools").hidden = true; $("wait").hidden = true; $("tip").hidden = true;
  const rows = S.players.filter(p => p.cuts[i] || p.id === S.me).map(p => ({ p, now: p.cuts[i] ? score(t, t.region, p.cuts[i]).total : 0, sum: upTo(p, i + 1) })).sort((a, b) => b.sum - a.sum);
  $("rows").replaceChildren(...rows.map(({ p, now, sum }) => el("li", {}, Object.assign(el("button", { type: "button", onclick: () => look(p.id, true) },
    el("i"), el("span", { textContent: p.name }), el("em", { textContent: `+${num(now)}` }), el("b", { textContent: num(sum) })), {}))),
    ...(t.sol && t.type !== "through" ? [el("li", {}, el("button", { type: "button", className: "ideal", onclick: () => look("ideal", true) }, el("span", { textContent: "Ukázat vzorový řez" })))] : []));
  [...$("rows").querySelectorAll("button")].forEach((b, n) => { b.dataset.id = rows[n]?.p.id ?? "ideal"; if (rows[n]) b.querySelector("i").style.background = rows[n].p.color; });
  const last = i === ROUNDS - 1, wait = S.mode === "live" && !room?.host;
  $("next").hidden = wait; $("next").textContent = last ? "Výsledky" : "Další kolo"; $("hostwait").hidden = !wait;
  const own = rows.find(r => r.p.id === S.me), base = score(t, t.region, mine().cuts[i] ?? { l: [], t: ROUND_TIME }).base;
  sound("cut");
  $("say").textContent = ""; $("gain").textContent = "";
  $("result").hidden = false; view.resize();
  $("got").textContent = `+${num(own.now)}`; $("points").textContent = num(own.sum);
  await look(S.me, true);
  if (S === at && S.i === i) { sound(base > 850 ? 3 : base > 450 ? 2 : 1); if (!wait) $("next").focus({ preventScroll: true }); }
}
function next() {
  if (S.phase !== "reveal") return;
  if (S.mode === "live") return room.next();
  S.i + 1 < ROUNDS ? round(S.i + 1) : finish();
}

function finish() {
  S.phase = "end"; clearInterval(tick);
  const list = S.players.map(p => ({ p, sum: upTo(p, ROUNDS) })).sort((a, b) => b.sum - a.sum), own = list.findIndex(x => x.p.id === S.me);
  const record = list[own].sum > +store.get("best"); if (record) store.set("best", list[own].sum);
  const tie = list.length > 1 && list[0].sum === list[1].sum;
  $("verdict").textContent = list.length === 1 ? `${num(list[0].sum)} bodů` : own === 0 ? (tie ? "Remíza na prvním místě" : "Vítězství!") : `${own + 1}. místo`;
  $("record").textContent = record ? "Nový osobní rekord." : ""; $("record").hidden = !record;
  $("table").replaceChildren(el("thead", {}, el("tr", {}, el("th", { textContent: "Hráč" }), el("th", { textContent: "Celkem" }), ...S.game.map((t, i) => el("th", { textContent: `${i + 1}.`, title: t.region.name })))),
    el("tbody", {}, ...list.map(({ p, sum }) => el("tr", { className: p.id === S.me ? "me" : "" }, el("th", { textContent: p.name }), el("td", { className: "sum", textContent: num(sum) }), ...S.game.map((t, i) => el("td", { textContent: p.cuts[i] ? num(score(t, t.region, p.cuts[i]).total) : "–" }))))));
  $("again").textContent = S.mode === "live" ? (room?.host ? "Hrát znovu ve stejné místnosti" : "Zpět do místnosti") : "Nová hra";
  $("copied").textContent = ""; $("link").hidden = true;
  show("end");
}
async function shareDare() {
  // moje jízda první, pak nejlepší soupeři
  const full = S.players.filter(p => p.cuts.filter(Boolean).length === ROUNDS), runs = [mine(), ...full.filter(p => p.id !== S.me).sort((a, b) => upTo(b, ROUNDS) - upTo(a, ROUNDS))].map(p => ({ n: p.name, c: Array.from({ length: ROUNDS }, (_, i) => p.cuts[i] ?? { l: [], t: ROUND_TIME, d: 0 }) }));
  const url = location.href.split("#")[0] + "#v=" + encodeDare(S.seed, runs);
  share(url, `Rozřízni svět: ${num(upTo(mine(), ROUNDS))} bodů. Dáš víc?`, $("copied"), $("link"));
}
async function share(url, text, out, field) {
  field.value = url; field.hidden = false;
  const where = location.protocol === "file:" ? " Kámošům bude fungovat, až bude hra na webu." : "";
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); out.textContent = "Odkaz je zkopírovaný, pošli ho kámošům." + where; } catch { field.select(); out.textContent = "Zkopíruj odkaz z políčka a pošli ho kámošům." + where; }
}

// ---- živá místnost ----
function enterRoom(join) {
  const name = myName(); $("note").hidden = true;
  const handlers = {
    open(code) {
      $("code").textContent = code; $("roomLink").value = location.href.split("#")[0] + "#r=" + code; $("roomCopied").textContent = "";
      $("start").hidden = !room.host; $("lobbyWait").hidden = room.host; show("lobby");
    },
    error: text => home(text),
    msg(m) {
      if (m.t === "lobby") {
        S ??= { mode: "lobby" }; handlers.players = m.players;
        $("players").replaceChildren(...m.players.map(p => el("li", {}, el("span", { textContent: p.name + (p.id === room.id ? " (ty)" : "") }), el("small", { textContent: p.id === "host" ? "hostitel" : "" }))));
        $("start").disabled = m.players.length < 2; $("start").textContent = m.players.length < 2 ? "Čeká se na kámoše" : "Začít hru";
      }
      if (m.t === "start") begin(m.seed, handlers.players, room.id, "live");
      if (S?.mode !== "live") return;
      if (m.t === "round") round(m.i);
      if (m.t === "done" && S.phase === "wait") {
        const left = S.players.filter(p => !p.gone && !m.ids.includes(p.id)).map(p => p.name);
        $("wait").textContent = left.length ? `Řez je odeslaný. Ještě řeže: ${left.join(", ")}` : "Všichni mají hotovo.";
      }
      if (m.t === "reveal" && m.i === S.i) { for (const p of S.players) if (m.cuts[p.id]) p.cuts[m.i] = m.cuts[p.id]; reveal(); }
      if (m.t === "gone") { const p = S.players.find(p => p.id === m.id); if (p && !p.gone) { p.gone = true; p.name += " (odpojeno)"; } }
      if (m.t === "end") finish();
    },
  };
  show("connecting");
  room = join ? joinRoom(join, name, handlers) : hostRoom(name, handlers);
}
const seedNow = () => crypto.getRandomValues(new Uint32Array(1))[0];
const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

// ---- ovládání ----
$("name").value = store.get("name") ?? "";
$("solo").onclick = () => solo(seedNow());
$("daily").onclick = () => solo(today(), [], "daily");
$("host").onclick = () => enterRoom();
$("joinForm").onsubmit = e => { e.preventDefault(); const c = $("join").value.toUpperCase().replace(/[^A-Z]/g, ""); if (c.length === 4) enterRoom(c); else { $("note").textContent = "Kód místnosti má čtyři písmena."; $("note").hidden = false; } };
$("accept").onclick = () => solo(dare.seed, dare.runs, "dare");
$("go").onclick = submit; $("undo").onclick = () => view.undo();
$("double").onclick = () => { S.double = !S.double; buttons(); };
$("next").onclick = next; $("start").onclick = () => room.start(seedNow());
$("share").onclick = shareDare;
$("roomShare").onclick = () => share($("roomLink").value, "Pojď si zahrát Rozřízni svět!", $("roomCopied"), $("roomLink"));
$("again").onclick = () => { if (S.mode === "live" && room) { S = { mode: "lobby" }; show("lobby"); } else { dare = null; if (location.hash) history.replaceState(null, "", location.pathname + location.search); solo(seedNow()); } };
for (const b of document.querySelectorAll("[data-home]")) b.onclick = () => home();
$("quit").onclick = () => { if ($("quit").dataset.sure) { delete $("quit").dataset.sure; $("quit").textContent = "Konec"; home(); } else { $("quit").dataset.sure = 1; $("quit").textContent = "Opravdu?"; setTimeout(() => { delete $("quit").dataset.sure; $("quit").textContent = "Konec"; }, 2500); } };
const muteLabel = () => { $("mute").textContent = mute ? "Zvuk: ne" : "Zvuk: ano"; };
$("mute").onclick = () => { mute = !mute; store.set("mute", mute ? "1" : "0"); muteLabel(); }; muteLabel();
addEventListener("keydown", e => {
  if ($("game").hidden || S?.phase !== "cut" || e.target.closest("button")) return;
  if (e.key === "Enter" && view.lines.length) { e.preventDefault(); submit(); }
  if (e.key === "Backspace" || (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); view.undo(); }
});
function fromHash() {
  const h = location.hash, v = h.match(/^#v=(.+)/), r = h.match(/^#r=([A-Za-z]{4})$/);
  dare = v ? decodeDare(v[1]) : null;
  home(v && !dare ? "Odkaz s výzvou je poškozený. Zkus ho zkopírovat znovu celý." : "");
  if (r) { $("join").value = r[1].toUpperCase(); $("note").textContent = "Kámoš tě zve do místnosti " + r[1].toUpperCase() + ". Napiš jméno a připoj se."; $("note").hidden = false; }
}
addEventListener("hashchange", fromHash);
$("rules").textContent = `Hra má ${ROUNDS} kol po ${ROUND_TIME} sekundách. Za přesný řez je až 1 000 bodů, za rychlost až ${SPEED} navíc. Jednou za hru můžeš před říznutím zapnout dvojnásobek bodů.`;
(document.fonts?.ready ?? Promise.resolve()).then(() => { demo.draw(); view.draw(); });
fromHash();
