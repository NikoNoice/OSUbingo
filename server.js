// osu! bingo server: serves the site and keeps live rooms in sync over Socket.IO.
import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { POOL, generate, ctxFor, fill, randomSeed } from "./shared/pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = path.join(__dirname, "data", "rooms.json");
const ROOM_TTL = 14 * 24 * 3600 * 1000; // rooms idle for 14 days are removed
const SIDES = ["red", "blue"];
const MODES = ["line", "lockout", "blackout"];
const PRESETS = ["chill", "balanced", "sweaty"];

const app = express();
app.disable("x-powered-by");
// HTML, CSS and JS are revalidated on every load so updates show up straight away; media is cached for a day.
const staticOpts = {
  setHeaders(res, file) {
    if (/\.(html|css|js)$/.test(file)) res.setHeader("Cache-Control", "no-cache");
    else res.setHeader("Cache-Control", "public, max-age=86400");
  },
};
app.use(express.static(path.join(__dirname, "public"), staticOpts));
app.use("/shared", express.static(path.join(__dirname, "shared"), staticOpts));
app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size, osuApi: !!(OSU_ID && OSU_SECRET) }));

/* ---------------- osu! profile lookup ----------------
   Uses the official osu! API v2 when OSU_CLIENT_ID and OSU_CLIENT_SECRET are set (recommended).
   Without them it falls back to reading the public profile page, which can break if osu! changes its site. */
const OSU_ID = process.env.OSU_CLIENT_ID, OSU_SECRET = process.env.OSU_CLIENT_SECRET;
let osuToken = null, osuTokenExp = 0;
const userCache = new Map();

function parseUserInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const m = s.match(/osu\.ppy\.sh\/(?:users|u)\/([^/?#\s]+)/i);
  const v = decodeURIComponent(m ? m[1] : s).trim();
  if (!/^[A-Za-z0-9 _\-\[\]]{1,32}$/.test(v)) return null;
  return v;
}
async function getToken() {
  if (osuToken && Date.now() < osuTokenExp) return osuToken;
  const r = await fetch("https://osu.ppy.sh/oauth/token", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: Number(OSU_ID) || OSU_ID, client_secret: OSU_SECRET, grant_type: "client_credentials", scope: "public" }),
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error("osu! API login failed (" + r.status + "). Check OSU_CLIENT_ID and OSU_CLIENT_SECRET.");
  const j = await r.json();
  osuToken = j.access_token; osuTokenExp = Date.now() + (j.expires_in - 120) * 1000;
  return osuToken;
}
function shapeUser(u) {
  const st = u.statistics || {};
  const avatar = typeof u.avatar_url === "string" && /^https:\/\/a\.ppy\.sh\//.test(u.avatar_url) ? u.avatar_url : null;
  return { id: u.id, username: u.username, avatar, rank: st.global_rank || 0, countryRank: st.country_rank || 0, pp: Math.round(st.pp || 0), country: u.country_code || "" };
}
async function lookupApi(v) {
  const token = await getToken();
  const key = /^\d+$/.test(v) ? v : "@" + v;
  const r = await fetch(`https://osu.ppy.sh/api/v2/users/${encodeURIComponent(key)}/osu`, { headers: { Authorization: "Bearer " + token, Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (r.status === 404) throw new Error("No osu! player found with that name or link.");
  if (!r.ok) throw new Error("osu! API error " + r.status);
  return shapeUser(await r.json());
}
async function lookupPage(v) {
  const r = await fetch(`https://osu.ppy.sh/users/${encodeURIComponent(v)}/osu`, { headers: { "User-Agent": "osu-bingo (private game)", Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
  if (r.status === 404) throw new Error("No osu! player found with that name or link.");
  if (!r.ok) throw new Error("Couldn't read the profile page (" + r.status + ").");
  const html = (await r.text()).replace(/&quot;/g, '"').replace(/\\\//g, "/");
  const m = html.match(/"avatar_url":"(https:[^"]+)"[^]*?"id":(\d+)[^]*?"username":"([^"]+)"/);
  const rank = html.match(/"global_rank":(\d+)/), pp = html.match(/"pp":([\d.]+)/), cr = html.match(/"country_rank":(\d+)/), cc = html.match(/"country_code":"([A-Z]{2})"/);
  if (!m) throw new Error("Couldn't read that profile. Ask the site owner to add osu! API keys.");
  return shapeUser({ avatar_url: m[1], id: +m[2], username: m[3], country_code: cc?.[1], statistics: { global_rank: rank ? +rank[1] : 0, pp: pp ? +pp[1] : 0, country_rank: cr ? +cr[1] : 0 } });
}
async function lookupUser(raw, fresh = false) {
  const v = parseUserInput(raw);
  if (!v) throw new Error("Paste a profile link like osu.ppy.sh/users/12345, or a username.");
  const key = v.toLowerCase(), hit = userCache.get(key);
  if (!fresh && hit && Date.now() - hit.t < 5 * 60000) return hit.u;
  const u = OSU_ID && OSU_SECRET ? await lookupApi(v) : await lookupPage(v);
  userCache.set(key, { t: Date.now(), u }); userCache.set(String(u.id), { t: Date.now(), u });
  if (userCache.size > 500) userCache.delete(userCache.keys().next().value);
  return u;
}
const lookupHits = new Map();
app.get("/api/osu-user", async (req, res) => {
  const ip = req.ip || "x", now = Date.now(), h = (lookupHits.get(ip) || []).filter((t) => now - t < 60000);
  if (h.length > 20) return res.status(429).json({ error: "Too many lookups. Wait a minute." });
  h.push(now); lookupHits.set(ip, h);
  try { res.json({ ok: true, user: await lookupUser(req.query.u) }); }
  catch (e) { res.status(400).json({ error: e.message || "Lookup failed" }); }
});
app.get("/r/:code", (_req, res) => { res.setHeader("Cache-Control", "no-cache"); res.sendFile(path.join(__dirname, "public", "index.html")); });

const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 1e5 });

/* ---------------- rooms ---------------- */
const rooms = new Map();
const LINES = [];
for (let i = 0; i < 5; i++) {
  LINES.push([0, 1, 2, 3, 4].map((k) => i * 5 + k));
  LINES.push([0, 1, 2, 3, 4].map((k) => k * 5 + i));
}
LINES.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);

const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
const rankOf = (v) => Math.max(0, Math.min(1e7, parseInt(String(v ?? "").replace(/[^0-9]/g, "")) || 0));
const avatarOf = (v) => (typeof v === "string" && /^https:\/\/a\.ppy\.sh\/[\w./?=-]{1,200}$/.test(v) ? v : null);
const osuIdOf = (v) => { const n = parseInt(v); return n > 0 && n < 1e9 ? n : null; };
const ppOf = (v) => Math.max(0, Math.min(1e5, Math.round(Number(v) || 0)));
function applyOsu(pl, p) {
  if ("osuId" in p) { pl.osuId = osuIdOf(p.osuId); pl.avatar = pl.osuId ? avatarOf(p.avatar) : null; pl.pp = pl.osuId ? ppOf(p.pp) : 0; }
}
const idOf = (v) => (/^[a-zA-Z0-9_-]{8,64}$/.test(String(v)) ? String(v) : null);
const proofOf = (v) => {
  const s = str(v, 300);
  try { const u = new URL(s); return u.protocol === "https:" ? u.href : null; } catch { return null; }
};

function newCode() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let c;
  do { c = Array.from({ length: 5 }, () => A[(Math.random() * A.length) | 0]).join(""); } while (rooms.has(c));
  return c;
}

function boardRank(room) {
  const rs = SIDES.map((s) => room.players[s]?.rank).filter((r) => r > 0);
  return rs.length ? Math.round(Math.exp(rs.reduce((a, r) => a + Math.log(r), 0) / rs.length)) : 0;
}

function makeBoard(room, opts = {}) {
  const preset = PRESETS.includes(opts.preset) ? opts.preset : "balanced";
  const mode = MODES.includes(opts.mode) ? opts.mode : "line";
  const adj = [-0.5, 0, 0.5, 1].includes(Number(opts.adj)) ? Number(opts.adj) : 0;
  const seed = str(opts.seed, 32) || randomSeed();
  const limit = [0, 30, 45, 60, 90, 120, 180].includes(Number(opts.limit)) ? Number(opts.limit) : 0;
  const rank = boardRank(room) || 40000;
  const now = Date.now();
  room.board = {
    id: now.toString(36) + Math.random().toString(36).slice(2, 6),
    seed, preset, mode, adj, rank, limit,
    started: now,
    endsAt: limit ? now + limit * 60000 : null,
    cells: generate(seed, preset, ctxFor(rank, adj)),
  };
  room.claims = {};
  room.winner = null;
}

function status(room) {
  const cl = room.claims, cnt = { red: 0, blue: 0 }, lines = { red: [], blue: [] }, best = { red: 0, blue: 0 };
  Object.values(cl).forEach((v) => cnt[v.side]++);
  for (const L of LINES) for (const s of SIDES) {
    const mine = L.filter((i) => cl[i]?.side === s).length;
    const blocked = L.some((i) => cl[i] && cl[i].side !== s);
    if (!blocked) best[s] = Math.max(best[s], mine);
    if (mine === 5) lines[s].push(L);
  }
  return { cnt, lines, best };
}

function checkWinner(room) {
  if (room.winner || !room.board) return null;
  const { cnt, lines } = status(room);
  const mode = room.board.mode;
  let w = null;
  if (mode === "line") {
    const r = lines.red.length, b = lines.blue.length;
    if (r || b) {
      if (r && b) {
        const t = (s) => Math.min(...lines[s].map((L) => Math.max(...L.map((i) => room.claims[i].ts))));
        w = t("red") <= t("blue") ? "red" : "blue";
      } else w = r ? "red" : "blue";
    }
  } else if (mode === "lockout") {
    if (cnt.red >= 13) w = "red"; else if (cnt.blue >= 13) w = "blue";
  } else if (cnt.red + cnt.blue === 25) {
    w = cnt.red === cnt.blue ? "tie" : cnt.red > cnt.blue ? "red" : "blue";
  }
  if (w) room.winner = { side: w, ts: Date.now(), line: w !== "tie" && mode === "line" ? lines[w][0] : null };
  return w;
}

function onlineIds(room) {
  const ids = new Set();
  const set = io.sockets.adapter.rooms.get(room.code);
  if (set) for (const sid of set) { const s = io.sockets.sockets.get(sid); if (s?.data.clientId) ids.add(s.data.clientId); }
  return ids;
}

function publicState(room) {
  const ids = onlineIds(room);
  const players = {};
  for (const s of SIDES) {
    const p = room.players[s];
    players[s] = p ? { name: p.name, rank: p.rank, online: ids.has(p.id), osuId: p.osuId || null, avatar: p.avatar || null, pp: p.pp || 0 } : null;
  }
  const playerIds = new Set(SIDES.map((s) => room.players[s]?.id).filter(Boolean));
  const spectators = [...ids].filter((id) => !playerIds.has(id)).length;
  const st = room.board ? status(room) : null;
  return {
    code: room.code, board: room.board, claims: room.claims, winner: room.winner,
    players, spectators, chat: room.chat.slice(-120), progress: st && { count: st.cnt, best: st.best },
    boardRank: boardRank(room), serverNow: Date.now(),
  };
}

function log(room, entry) {
  room.chat.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ts: Date.now(), ...entry });
  if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
}

function broadcast(room, fx) {
  room.touched = Date.now();
  io.to(room.code).emit("state", publicState(room));
  if (fx) io.to(room.code).emit("fx", fx);
  scheduleSave();
}

function sideOf(room, clientId) {
  return SIDES.find((s) => room.players[s]?.id === clientId) || null;
}

/** Re-reads linked osu! profiles so ranks and pp are current when a board starts. */
async function refreshPlayers(room) {
  await Promise.all(SIDES.map(async (s) => {
    const pl = room.players[s];
    if (!pl?.osuId) return;
    try {
      const u = await Promise.race([lookupUser(String(pl.osuId), true), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000))]);
      if (room.players[s] === pl) { pl.rank = u.rank || pl.rank; pl.pp = u.pp; pl.avatar = u.avatar || pl.avatar; }
    } catch { /* keep the old numbers */ }
  }));
}
function logStart(room) {
  const parts = SIDES.map((s) => room.players[s]).filter((p) => p && (p.pp || p.rank)).map((p) => `${p.name} ${p.pp ? p.pp.toLocaleString("en-US") + "pp " : ""}${p.rank ? "#" + p.rank.toLocaleString("en-US") : ""}`.trim());
  if (parts.length) log(room, { kind: "sys", text: "Starting stats: " + parts.join(" · ") });
}

function announceWin(room) {
  const w = room.winner.side;
  if (w === "tie") log(room, { kind: "sys", text: "The board is decided: it's a tie!" });
  else log(room, { kind: "sys", side: w, text: `${room.players[w]?.name || w} wins the board!` });
}

/* ---------------- persistence ---------------- */
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      fs.writeFileSync(DATA_FILE + ".tmp", JSON.stringify([...rooms.values()]));
      fs.renameSync(DATA_FILE + ".tmp", DATA_FILE);
    } catch (e) { console.warn("save failed", e.message); }
  }, 1500);
}
try {
  for (const r of JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))) if (Date.now() - r.touched < ROOM_TTL) rooms.set(r.code, r);
  console.log(`loaded ${rooms.size} room(s)`);
} catch { /* first run */ }

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (now - room.touched > ROOM_TTL) { rooms.delete(room.code); continue; }
    const b = room.board;
    if (b?.endsAt && !room.winner && now >= b.endsAt) {
      const { cnt } = status(room);
      room.winner = { side: cnt.red === cnt.blue ? "tie" : cnt.red > cnt.blue ? "red" : "blue", ts: now, line: null, timeUp: true };
      log(room, { kind: "sys", text: "Time's up!" });
      announceWin(room);
      broadcast(room, { type: "win", side: room.winner.side });
    }
  }
}, 1000);

/* ---------------- sockets ---------------- */
io.on("connection", (socket) => {
  let hits = 0;
  const limiter = setInterval(() => (hits = 0), 10000);
  const ok = () => ++hits <= 80;
  const room = () => rooms.get(socket.data.code);
  const me = () => { const r = room(); return r ? sideOf(r, socket.data.clientId) : null; };
  const reply = (ack, v) => typeof ack === "function" && ack(v);

  function enter(r, clientId) {
    if (socket.data.code && socket.data.code !== r.code) socket.leave(socket.data.code);
    socket.data.code = r.code;
    socket.data.clientId = clientId;
    socket.join(r.code);
  }

  socket.on("create", (p = {}, ack) => {
    if (!ok()) return;
    const clientId = idOf(p.clientId);
    if (!clientId) return reply(ack, { error: "Bad client id" });
    const side = SIDES.includes(p.side) ? p.side : "red";
    const code = newCode();
    const r = { code, created: Date.now(), touched: Date.now(), players: { red: null, blue: null }, claims: {}, chat: [], winner: null, board: null };
    r.players[side] = { id: clientId, name: str(p.name, 24) || "Player", rank: rankOf(p.rank) };
    applyOsu(r.players[side], p);
    makeBoard(r, p);
    logStart(r);
    log(r, { kind: "sys", text: `Room created by ${r.players[side].name}. Share the code ${code} with your opponent.` });
    rooms.set(code, r);
    enter(r, clientId);
    reply(ack, { ok: true, code, side });
    broadcast(r);
  });

  socket.on("join", (p = {}, ack) => {
    if (!ok()) return;
    const r = rooms.get(str(p.code, 8).toUpperCase());
    const clientId = idOf(p.clientId);
    if (!r) return reply(ack, { error: "Room not found. Check the code." });
    if (!clientId) return reply(ack, { error: "Bad client id" });
    enter(r, clientId);
    const side = sideOf(r, clientId);
    reply(ack, { ok: true, code: r.code, side });
    broadcast(r);
  });

  socket.on("sit", (p = {}, ack) => {
    if (!ok()) return;
    const r = room(); if (!r) return;
    const side = p.side;
    if (!SIDES.includes(side)) return;
    const seat = r.players[side];
    const id = socket.data.clientId;
    if (seat && seat.id !== id && onlineIds(r).has(seat.id)) return reply(ack, { error: "That seat is taken." });
    const old = sideOf(r, id);
    const prev = old ? r.players[old] : null;
    if (old) r.players[old] = null;
    r.players[side] = { id, name: str(p.name, 24) || prev?.name || seat?.name || "Player", rank: rankOf(p.rank) || prev?.rank || 0, osuId: prev?.osuId || null, avatar: prev?.avatar || null, pp: prev?.pp || 0 };
    applyOsu(r.players[side], p);
    log(r, { kind: "sys", side, text: `${r.players[side].name} joined as ${side === "red" ? "Red" : "Blue"}.` });
    reply(ack, { ok: true, side });
    broadcast(r);
  });

  socket.on("stand", () => {
    const r = room(); const s = me(); if (!r || !s) return;
    log(r, { kind: "sys", text: `${r.players[s].name} left the ${s} seat.` });
    r.players[s] = null;
    broadcast(r);
  });

  socket.on("profile", (p = {}) => {
    if (!ok()) return;
    const r = room(); const s = me(); if (!r || !s) return;
    const pl = r.players[s];
    pl.name = str(p.name, 24) || pl.name;
    pl.rank = rankOf(p.rank);
    applyOsu(pl, p);
    broadcast(r);
  });

  socket.on("claim", (p = {}, ack) => {
    if (!ok()) return;
    const r = room(); const s = me(); const i = Number(p.i);
    if (!r || !r.board) return;
    if (!s) return reply(ack, { error: "Take a seat to claim squares." });
    if (r.winner) return reply(ack, { error: "This board is finished. Start a new one." });
    if (!Number.isInteger(i) || i < 0 || i > 24) return;
    const cur = r.claims[i];
    if (cur && cur.side !== s) { socket.emit("fx", { type: "locked", i }); return reply(ack, { error: `Locked: ${r.players[cur.side]?.name || cur.side} got it first.` }); }
    if (cur) return reply(ack, { ok: true });
    const proof = proofOf(p.proof);
    r.claims[i] = { side: s, ts: Date.now(), proof };
    log(r, { kind: "claim", side: s, i, proof, name: r.players[s].name, text: r.board.cells[i].t });
    const w = checkWinner(r);
    if (w) announceWin(r);
    reply(ack, { ok: true });
    broadcast(r, { type: "claim", i, side: s });
    if (w) io.to(r.code).emit("fx", { type: "win", side: w });
  });

  socket.on("proof", (p = {}) => {
    if (!ok()) return;
    const r = room(); const s = me(); const i = Number(p.i);
    const c = r?.claims[i];
    if (!c || c.side !== s) return;
    c.proof = proofOf(p.proof);
    const entry = [...r.chat].reverse().find((e) => e.kind === "claim" && e.i === i && e.side === s);
    if (entry) entry.proof = c.proof;
    broadcast(r);
  });

  socket.on("unclaim", (p = {}) => {
    if (!ok()) return;
    const r = room(); const s = me(); const i = Number(p.i);
    if (!r || r.winner || r.claims[i]?.side !== s) return;
    delete r.claims[i];
    log(r, { kind: "sys", side: s, text: `${r.players[s].name} unclaimed "${r.board.cells[i].t}".` });
    broadcast(r, { type: "unclaim", i, side: s });
  });

  socket.on("newBoard", async (p = {}, ack) => {
    if (!ok()) return;
    const r = room(); const s = me();
    if (!r) return;
    if (!s) return reply(ack, { error: "Only players can start a new board." });
    await refreshPlayers(r);
    makeBoard(r, p);
    logStart(r);
    const b = r.board;
    log(r, { kind: "sys", side: s, text: `${r.players[s].name} started a new board (${b.preset}, tuned for #${b.rank.toLocaleString("en-US")}${b.limit ? `, ${b.limit} min` : ""}).` });
    reply(ack, { ok: true });
    broadcast(r, { type: "board" });
  });

  socket.on("swap", (p = {}, ack) => {
    if (!ok()) return;
    const r = room(); const s = me(); const i = Number(p.i);
    if (!r?.board || !s || !Number.isInteger(i) || i < 0 || i > 24) return;
    if (r.claims[i]) return reply(ack, { error: "Can't swap a claimed square." });
    const ctx = ctxFor(r.board.rank, r.board.adj);
    const used = new Set(r.board.cells.map((c) => c.t));
    const tier = r.board.cells[i].tier;
    const opts = POOL.filter((q) => q[0] === tier && !used.has(fill(q[2], ctx)));
    if (!opts.length) return reply(ack, { error: "No more challenges of that difficulty." });
    const q = opts[(Math.random() * opts.length) | 0];
    const old = r.board.cells[i].t;
    r.board.cells[i] = { t: fill(q[2], ctx), tier: q[0], c: q[1] };
    log(r, { kind: "sys", side: s, text: `${r.players[s].name} swapped "${old}" for "${r.board.cells[i].t}".` });
    reply(ack, { ok: true });
    broadcast(r, { type: "swap", i });
  });

  let lastChat = 0;
  socket.on("chat", (p = {}) => {
    if (!ok()) return;
    const r = room(); if (!r) return;
    const text = str(p.text, 300);
    if (!text || Date.now() - lastChat < 600) return;
    lastChat = Date.now();
    const s = me();
    log(r, { kind: "chat", side: s, name: s ? r.players[s].name : "Spectator", text });
    broadcast(r);
  });

  socket.on("disconnect", () => {
    clearInterval(limiter);
    const r = room();
    if (r) setTimeout(() => rooms.has(r.code) && broadcast(r), 50);
  });
});

http.listen(PORT, () => console.log(`osu! bingo running on http://localhost:${PORT}`));
