// Živá místnost: prohlížeče se spojí přímo mezi sebou (WebRTC), hostitel řídí kola.
// Veřejný server PeerJS slouží jen k tomu, aby se podle kódu našly.
import { Peer } from "peerjs";
import { cleanCut, cleanName, MAX_PLAYERS, newCode, PLAN, ROUND_TIME, ROUNDS } from "./logic.js";

const PREFIX = "rozrizni-svet-cz-", GRACE = 4000, BEAT = 3000, SILENCE = 24000;
const options = () => globalThis.PEER_OPTIONS ?? {};
const kOf = i => (PLAN[i] === "split" ? (i === ROUNDS - 1 ? 3 : 2) : 1);
// Hlídá, jestli se druhá strana ozývá. Když spal vlastní prohlížeč, měření začne znovu.
function heartbeat(beat) {
  let last = Date.now();
  const id = setInterval(() => { const now = Date.now(), slept = now - last > BEAT * 3; last = now; beat(now, slept); }, BEAT);
  return () => clearInterval(id);
}
export const ERRORS = {
  "peer-unavailable": "Místnost s tímhle kódem neexistuje. Zkontroluj kód.",
  full: `Místnost je plná, vejde se do ní ${MAX_PLAYERS} hráčů.`,
  busy: "V téhle místnosti se už hraje. Počkej, až partie skončí.",
  timeout: "Nepodařilo se spojit. Některé školní a firemní sítě přímé spojení blokují, zkuste výzvu odkazem.",
  left: "Hostitel místnost opustil.",
  other: "Spojení se nepovedlo. Zkus to znovu, nebo hrajte přes výzvu odkazem.",
};

export function hostRoom(name, on) {
  const guests = new Map(); // id -> {conn, name}
  let peer, game = null, closed = false, timer = 0, tries = 3;
  const send = m => { for (const g of guests.values()) if (g.conn.open) g.conn.send(m); };
  const all = m => { send(m); on.msg(m); };
  const lobby = () => all({ t: "lobby", players: [{ id: "host", name }, ...[...guests].map(([id, g]) => ({ id, name: g.name }))] });
  const reveal = () => {
    if (!game?.open) return;
    game.open = false; clearTimeout(timer);
    all({ t: "reveal", i: game.i, cuts: Object.fromEntries(game.cuts) });
  };
  const check = () => {
    if (!game?.open) return;
    all({ t: "done", i: game.i, ids: [...game.cuts.keys()] });
    if ([...game.ids].every(id => game.cuts.has(id))) reveal();
  };
  const take = (id, i, cut) => {
    if (!game?.open || i !== game.i || !game.ids.has(id) || game.cuts.has(id)) return;
    const c = cleanCut(cut, kOf(i)) ?? { l: [], t: ROUND_TIME, d: 0 };
    if (c.d) { if (game.jokers.has(id)) c.d = 0; else game.jokers.add(id); }
    game.cuts.set(id, c); check();
  };
  const listen = () => {
    const room = newCode(); peer = new Peer(PREFIX + room, options());
    peer.on("open", () => { on.open(room); lobby(); });
    peer.on("disconnected", () => { if (!closed && !peer.destroyed) peer.reconnect(); });
    peer.on("error", e => {
      if (closed) return;
      if (e.type === "unavailable-id" && tries-- > 0) { peer.destroy(); listen(); } else if (!guests.size && !game) on.error(ERRORS.other);
    });
    peer.on("connection", conn => {
      const id = conn.connectionId;
      const drop = () => {
        if (!guests.delete(id) || closed) return;
        game?.ids.delete(id); all({ t: "gone", id }); lobby(); check();
      };
      const refuse = why => { conn.send({ t: "no", why }); setTimeout(() => conn.close(), 500); };
      conn.on("data", m => {
        if (!m || typeof m !== "object") return;
        if (guests.has(id)) guests.get(id).seen = Date.now();
        if (m.t === "hi" && !guests.has(id)) {
          if (game) return refuse("busy");
          if (guests.size + 1 >= MAX_PLAYERS) return refuse("full");
          guests.set(id, { conn, name: cleanName(m.name), seen: Date.now(), drop }); conn.send({ t: "welcome", id }); lobby();
        }
        if (guests.has(id) && m.t === "cut") take(id, m.i, m.cut);
      });
      conn.on("close", drop); conn.on("error", drop);
    });
  };
  listen();
  const quiet = heartbeat((now, slept) => {
    send({ t: "ping" });
    for (const g of [...guests.values()]) if (slept) g.seen = now; else if (now - g.seen > SILENCE) { g.drop(); g.conn.close(); }
  });
  const bye = () => { closed = true; quiet(); clearTimeout(timer); removeEventListener("pagehide", bye); peer.destroy(); };
  addEventListener("pagehide", bye);
  return {
    host: true, id: "host",
    start(seed) { game = { i: -1, ids: new Set(["host", ...guests.keys()]), jokers: new Set(), cuts: new Map(), open: false }; all({ t: "start", seed }); this.next(); },
    next() {
      if (!game || game.open) return;
      if (++game.i >= ROUNDS) { game = null; return all({ t: "end" }); }
      game.cuts = new Map(); game.open = true; timer = setTimeout(reveal, ROUND_TIME * 1000 + GRACE);
      all({ t: "round", i: game.i });
    },
    cut: (i, c) => take("host", i, c),
    close: bye,
  };
}

export function joinRoom(room, name, on) {
  const peer = new Peer(options()); let conn, closed = false, joined = false, seen = Date.now();
  const bye = () => { closed = true; clearTimeout(timer); quiet(); removeEventListener("pagehide", bye); peer.destroy(); };
  const fail = text => { if (closed) return; bye(); on.error(text); };
  const quiet = heartbeat((now, slept) => {
    if (!joined) return;
    if (conn?.open) conn.send({ t: "ping" });
    if (slept) seen = now; else if (now - seen > SILENCE) fail(ERRORS.left);
  });
  addEventListener("pagehide", bye);
  const timer = setTimeout(() => fail(ERRORS.timeout), 15000);
  const round = i => Number.isInteger(i) && i >= 0 && i < ROUNDS;
  const api = {
    host: false, id: null,
    cut: (i, cut) => conn?.open && conn.send({ t: "cut", i, cut }),
    close: bye,
  };
  peer.on("open", () => {
    conn = peer.connect(PREFIX + room, { reliable: true });
    conn.on("open", () => conn.send({ t: "hi", name }));
    conn.on("close", () => fail(ERRORS.left));
    conn.on("data", m => { // od hostitele bereme jen zprávy v očekávaném tvaru
      if (closed || !m || typeof m !== "object") return;
      seen = Date.now();
      if (m.t === "no") return fail(ERRORS[m.why] ?? ERRORS.other);
      if (m.t === "welcome") { joined = true; clearTimeout(timer); api.id = String(m.id); on.open(room); }
      if (!joined) return;
      if (m.t === "lobby" && Array.isArray(m.players)) on.msg({ t: "lobby", players: m.players.slice(0, MAX_PLAYERS).map(p => ({ id: String(p?.id), name: cleanName(p?.name) })) });
      if (m.t === "start" && Number.isInteger(m.seed)) on.msg({ t: "start", seed: m.seed >>> 0 });
      if (m.t === "round" && round(m.i)) on.msg({ t: "round", i: m.i });
      if (m.t === "done" && round(m.i) && Array.isArray(m.ids)) on.msg({ t: "done", i: m.i, ids: m.ids.map(String) });
      if (m.t === "reveal" && round(m.i) && m.cuts && typeof m.cuts === "object") on.msg({ t: "reveal", i: m.i, cuts: Object.fromEntries(Object.entries(m.cuts).slice(0, MAX_PLAYERS).map(([id, c]) => [id, cleanCut(c, kOf(m.i)) ?? { l: [], t: ROUND_TIME, d: 0 }])) });
      if (m.t === "gone") on.msg({ t: "gone", id: String(m.id) });
      if (m.t === "end") on.msg({ t: "end" });
    });
  });
  peer.on("disconnected", () => { if (!closed && joined && !peer.destroyed) peer.reconnect(); });
  peer.on("error", e => { if (!joined) fail(ERRORS[e.type] ?? ERRORS.other); });
  return api;
}
