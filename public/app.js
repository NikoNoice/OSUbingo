import { POOL, ctxFor, fill } from "/shared/pool.js?v=6";
import { settings, sfx, claimFx, winFx, unlockAudio } from "/fx.js?v=6";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const fmtRank = (r) => (r ? "#" + Number(r).toLocaleString("en-US") : "");
const SIDE_NAME = { red: "Red", blue: "Blue" };
const TIER_NAME = { 1: "Easy", 2: "Medium", 3: "Hard" };
const MODE_LABEL = { line: "First line wins", lockout: "First to 13 wins", blackout: "Most squares wins" };

/* ---------- local identity and preferences ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
let cid = store.get("osubingo-cid", "");
if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cid)) {
  cid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join("");
  store.set("osubingo-cid", cid);
}
const prefs = { name: store.get("osubingo-name", ""), rank: store.get("osubingo-rank", "") };
let linked = null; // { id, username, avatar, rank, pp, country } from the osu! lookup
try { linked = JSON.parse(store.get("osubingo-osu", "null")); } catch {}
const saveLinked = (u) => { linked = u; store.set("osubingo-osu", JSON.stringify(u)); };
const osuFields = () => (linked ? { osuId: linked.id, avatar: linked.avatar, pp: linked.pp } : { osuId: null });
const savePrefs = (name, rank) => { if (name) store.set("osubingo-name", name); if (rank) store.set("osubingo-rank", String(rank)); };
const parseRank = (v) => Math.max(0, Math.min(1e7, parseInt(String(v || "").replace(/[^0-9]/g, "")) || 0));

/* ---------- osu! profile link field ---------- */
async function fetchOsuUser(q) {
  const r = await fetch("/api/osu-user?u=" + encodeURIComponent(q));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.user) throw new Error(j.error || "Lookup failed");
  return j.user;
}
/** Wires an input + preview box. onUser(user|null) runs when a profile is found or cleared. */
function osuLink(input, prev, onUser) {
  let t = null, seq = 0, lastQ = null;
  const showUser = (u) => {
    prev.hidden = false; prev.className = "osuprev";
    prev.innerHTML = `${u.avatar ? `<img src="${esc(safeUrl(u.avatar) || "")}" alt="">` : ""}<div><b>${esc(u.username)}</b><small>${u.rank ? fmtRank(u.rank) + " global" : "No rank"}${u.pp ? " · " + u.pp.toLocaleString("en-US") + "pp" : ""}${u.country ? " · " + esc(u.country) : ""}</small></div><button type="button" class="x" aria-label="Unlink profile">✕</button>`;
    prev.querySelector(".x").onclick = () => { input.value = ""; lastQ = null; prev.hidden = true; onUser(null); };
  };
  const run = async () => {
    const q = input.value.trim();
    if (!q) { lastQ = null; prev.hidden = true; onUser(null); return; }
    if (q === lastQ) return;
    lastQ = q;
    const my = ++seq;
    prev.hidden = false; prev.className = "osuprev load"; prev.innerHTML = `<i class="spin"></i>Looking up profile…`;
    try { const u = await fetchOsuUser(q); if (my !== seq) return; showUser(u); onUser(u); }
    catch (e) { if (my !== seq) return; lastQ = null; prev.className = "osuprev err"; prev.textContent = e.message; }
  };
  input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 650); });
  input.addEventListener("change", () => { clearTimeout(t); run(); });
  return { showUser, set(v, u) { input.value = v; lastQ = v; if (u) showUser(u); } };
}
const profileUrl = (u) => (u?.id ? `https://osu.ppy.sh/users/${u.id}` : "");

/* ---------- state ---------- */
const socket = io();
let R = null;            // room state from the server
let mySide = null;       // "red" | "blue" | null (spectator)
let roomCode = null;
let offset = 0;          // server clock - local clock
let swapMode = false;
let popI = null;
let winDismissed = null;
let pendingSit = null;
let formBoardId = null;
let lastChatId = null;
let toastT, confirmT, bannerT, dealNext = true;
function banner(side, text) {
  const b = $("banner"), p = R?.players?.[side];
  b.style.setProperty("--c", `var(--${side})`);
  b.innerHTML = `${p?.avatar && safeUrl(p.avatar) ? `<img src="${esc(p.avatar)}" alt="">` : ""}<span>${esc(text)}</span>`;
  b.classList.add("on"); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove("on"), 3200);
}

function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2800); }
const nameOf = (s) => R?.players?.[s]?.name || SIDE_NAME[s] || "Someone";
const cellEl = (i) => document.querySelector(`.cell[data-i="${i}"]`);

/* ---------- routing ---------- */
function show(view) { $("home").hidden = view !== "home"; $("room").hidden = view !== "room"; document.body.classList.toggle("inroom", view === "room"); }
function route() {
  const m = location.pathname.match(/^\/r\/([A-Za-z0-9]{5})\/?$/);
  if (m) { roomCode = m[1].toUpperCase(); show("room"); $("roomCode").textContent = roomCode; document.title = `osu! Bingo · ${roomCode}`; joinRoom(); }
  else { roomCode = null; R = null; mySide = null; show("home"); document.title = "osu! Bingo"; fillHome(); }
}
addEventListener("popstate", route);
function goHome(err) { history.pushState({}, "", "/"); route(); $("homeErr").textContent = err || ""; }

function joinRoom() {
  if (!roomCode || !socket.connected) return;
  socket.emit("join", { code: roomCode, clientId: cid }, (res) => {
    if (!res || res.error) return goHome(res?.error || "Couldn't join that room.");
    mySide = res.side;
    if (!mySide && !pendingSit && prefs.name) pendingSit = { name: prefs.name, rank: parseRank(prefs.rank), auto: true, ...osuFields() };
  });
}

/* ---------- connection ---------- */
function setConn(state, text) { const c = $("conn"); c.className = "conn " + state; c.querySelector("span").textContent = text; }
socket.on("connect", () => { setConn("on", "Live"); if (roomCode) joinRoom(); });
socket.on("disconnect", () => setConn("off", "Reconnecting…"));
socket.io.on("reconnect_attempt", () => setConn("", "Reconnecting…"));

socket.on("state", (s) => {
  offset = s.serverNow - Date.now();
  const prev = R;
  R = s;
  if (pendingSit && !mySide) trySit(pendingSit);
  render(prev);
});

socket.on("fx", (f) => {
  if (!R) return;
  if (f.type === "claim") {
    const mine = f.side === mySide;
    claimFx(() => cellEl(f.i), f.side, mine ? "300" : nameOf(f.side).slice(0, 14), mine);
    if (!mine) banner(f.side, `${nameOf(f.side)} claimed "${R.board?.cells[f.i]?.t || "a square"}"`);
    const sc = document.querySelector(`#p${f.side === "red" ? "Red" : "Blue"} .pscore`);
    if (sc) { sc.classList.remove("bump"); void sc.offsetWidth; sc.classList.add("bump"); }
  } else if (f.type === "unclaim") sfx("unclaim");
  else if (f.type === "locked") { sfx("locked"); const el = cellEl(f.i); if (el) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), 400); } }
  else if (f.type === "board") { sfx("board"); winDismissed = null; dealNext = true; }
  else if (f.type === "swap") { sfx("swap"); const el = cellEl(f.i); if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 800); } }
  else if (f.type === "win") setTimeout(() => winFx(f.side, $("board"), f.side === "tie" || !mySide || f.side === mySide), 350);
});

function trySit(p) {
  if (!R) return;
  const free = ["red", "blue"].filter((s) => !R.players[s] || !R.players[s].online);
  pendingSit = null;
  if (!free.length) { if (!p.auto) toast("Both seats are taken, so you're spectating."); return; }
  const side = p.side && free.includes(p.side) ? p.side : free[0];
  sit(side, p.name, p.rank);
}
function sit(side, name, rank) {
  socket.emit("sit", { side, name, rank, ...osuFields() }, (res) => {
    if (res?.error) return toast(res.error);
    mySide = res.side; render(R);
  });
}

/* ---------- rendering ---------- */
function render(prev) {
  if (!R) return;
  renderPlayers();
  renderBoard(prev);
  renderSeat();
  renderMatch();
  renderChat();
  renderWin();
  tickTimer();
  $("specCount").textContent = R.spectators ? `${R.spectators} watching` : "";
}

function renderPlayers() {
  const counts = R.progress?.count || { red: 0, blue: 0 };
  const best = R.progress?.best || { red: 0, blue: 0 };
  const mode = R.board?.mode || "line";
  for (const s of ["red", "blue"]) {
    const card = $(s === "red" ? "pRed" : "pBlue"), p = R.players[s];
    card.querySelector(".pname").textContent = p ? p.name + (s === mySide ? " (you)" : "") : "Waiting for player";
    card.querySelector(".prank").textContent = p ? [SIDE_NAME[s], fmtRank(p.rank), p.pp ? p.pp.toLocaleString("en-US") + "pp" : ""].filter(Boolean).join(" · ") : `${SIDE_NAME[s]} seat is open`;
    card.querySelector(".avatar span").textContent = p ? p.name.slice(0, 1).toUpperCase() : "?";
    const av = card.querySelector(".avatar"), img = av.querySelector("img"), src = p?.avatar && safeUrl(p.avatar);
    if (src) { if (img.getAttribute("src") !== src) img.src = src; img.hidden = false; } else img.hidden = true;
    if (p?.osuId) { av.href = `https://osu.ppy.sh/users/${p.osuId}`; av.title = "Open osu! profile"; } else { av.removeAttribute("href"); av.removeAttribute("title"); }
    card.querySelector(".dot").classList.toggle("on", !!p?.online);
    card.querySelector(".dot").title = p?.online ? "Online" : "Offline";
    card.querySelector(".pscore").textContent = counts[s];
    const lp = card.querySelector(".lineprog");
    if (mode === "line") { lp.hidden = false; lp.title = `Best open line: ${best[s]}/5`; lp.innerHTML = Array.from({ length: 5 }, (_, k) => `<i class="${k < best[s] ? "on" : ""}"></i>`).join(""); }
    else lp.hidden = true;
    const other = counts[s === "red" ? "blue" : "red"];
    card.classList.toggle("lead", counts[s] > other);
  }
  $("modeLabel").textContent = MODE_LABEL[mode] + (R.board?.limit ? ` · ${R.board.limit} min` : "");
}

function renderBoard(prev) {
  const b = R.board, el = $("board");
  if (!b) { el.innerHTML = ""; return; }
  const winLine = new Set(R.winner?.line || []);
  const done = !!R.winner;
  // Build the 25 buttons once per board, then only update what changed, so hover states and
  // animations aren't reset every time someone chats or comes online.
  const deal = dealNext;
  if (el.dataset.board !== b.id || el.children.length !== 25 || deal) {
    el.dataset.board = b.id;
    el.innerHTML = b.cells.map((_, i) => `<button class="cell" data-i="${i}" style="--d:${(deal ? ((i % 5) + Math.floor(i / 5)) * 0.04 : 0).toFixed(2)}s"></button>`).join("");
  }
  const KEEP = ["flash", "shake", "deal"];
  b.cells.forEach((c, i) => {
    const btn = el.children[i], v = R.claims[i];
    const cls = ["cell", "t" + (c.tier || 2)];
    if (v) cls.push(v.side);
    if (winLine.has(i)) cls.push("win");
    if (swapMode && !v && mySide && !done) cls.push("swap");
    if (popI === i) cls.push("sel");
    if (done) cls.push("done");
    if (deal) cls.push("deal");
    for (const k of KEEP) if (btn.classList.contains(k) && !cls.includes(k)) cls.push(k);
    const name = cls.join(" ");
    if (btn.className !== name) btn.className = name;
    const html = `<span class="pips">${"<i></i>".repeat(c.tier || 2)}</span>${esc(c.t)}${v?.proof ? '<span class="proof" aria-hidden="true">✓</span>' : ""}`;
    if (btn.dataset.h !== html) { btn.innerHTML = html; btn.dataset.h = html; }
    const label = c.t + ". " + (v ? `Claimed by ${nameOf(v.side)}` : TIER_NAME[c.tier]);
    if (btn.getAttribute("aria-label") !== label) btn.setAttribute("aria-label", label);
  });
  if (dealNext) { dealNext = false; setTimeout(() => el.querySelectorAll(".deal").forEach((c) => c.classList.remove("deal")), 1200); }
  $("boardMeta").textContent = `Seed "${b.seed}" · ${b.preset} mix · tuned for ${fmtRank(b.rank)}${b.adj ? ` (${b.adj > 0 ? "+" : ""}${b.adj}★)` : ""}`;
  // close the popover if its square changed under us
  if (popI !== null && prev?.board?.id === b.id && JSON.stringify(prev.claims[popI] || null) !== JSON.stringify(R.claims[popI] || null)) {
    const v = R.claims[popI];
    if (v && v.side !== mySide) toast(`${nameOf(v.side)} just claimed that square`);
    closePop();
  }
  if (prev?.board?.id !== b.id) closePop();
}

function renderSeat() {
  const el = $("seatPanel");
  const key = JSON.stringify([mySide, R.players.red?.name, R.players.red?.online, R.players.blue?.name, R.players.blue?.online, R.players[mySide]?.avatar, R.players[mySide]?.rank]);
  if (el.dataset.key === key && el.contains(document.activeElement)) return;
  el.dataset.key = key;
  if (mySide) {
    const p = R.players[mySide] || { name: prefs.name, rank: 0 };
    el.innerHTML = `
      <div class="seat-me"><div class="avatar" style="--c:var(--${mySide})">${safeUrl(p.avatar) ? `<img src="${esc(p.avatar)}" alt="">` : ""}<span>${esc(p.name.slice(0, 1).toUpperCase())}</span></div>
      <div><span class="muted">You're playing as</span><br><b style="color:var(--${mySide})">${SIDE_NAME[mySide]}</b></div></div>
      <div class="osulink"><label for="meProfile">osu! profile link</label><input id="meProfile" placeholder="https://osu.ppy.sh/users/12345" autocomplete="off" spellcheck="false"><div class="osuprev" hidden></div></div>
      <div class="row2">
        <div><label for="meName">Name</label><input id="meName" maxlength="24" value="${esc(p.name)}"></div>
        <div><label for="meRank">Global rank</label><input id="meRank" inputmode="numeric" maxlength="9" value="${p.rank || ""}" placeholder="e.g. 39120"></div>
      </div>
      <button class="btn wide" id="standBtn">Leave seat</button>`;
    const send = () => {
      const name = $("meName").value.trim().slice(0, 24), rank = parseRank($("meRank").value);
      savePrefs(name, rank); prefs.name = name || prefs.name; prefs.rank = rank || prefs.rank;
      socket.emit("profile", { name, rank, ...osuFields() });
    };
    const link = osuLink($("meProfile"), el.querySelector(".osuprev"), (u) => {
      saveLinked(u);
      if (u) { $("meName").value = u.username; if (u.rank) $("meRank").value = u.rank; }
      send();
    });
    if (linked && p.avatar) link.set(profileUrl(linked), linked);
    $("meName").addEventListener("change", send);
    $("meRank").addEventListener("change", send);
    for (const id of ["meName", "meRank"]) $(id).addEventListener("keydown", (e) => e.key === "Enter" && e.target.blur());
    $("standBtn").onclick = () => { socket.emit("stand"); mySide = null; pendingSit = null; render(R); };
  } else {
    const seat = (s) => {
      const p = R.players[s], taken = p && p.online;
      return `<div><button class="side-btn ${s} on" data-sit="${s}" ${taken ? "disabled style=opacity:.4" : ""}>Play as ${SIDE_NAME[s]}</button>
        <p class="taken">${p ? (taken ? `${esc(p.name)} is playing` : `${esc(p.name)} is away`) : "Open seat"}</p></div>`;
    };
    el.innerHTML = `<h2>You're spectating</h2>
      <div class="osulink"><label for="spProfile">osu! profile link <span class="muted">(optional)</span></label><input id="spProfile" placeholder="https://osu.ppy.sh/users/12345" autocomplete="off" spellcheck="false"><div class="osuprev" hidden></div></div>
      <div class="row2">
        <div><label for="spName">osu! username</label><input id="spName" maxlength="24" value="${esc(prefs.name)}" placeholder="Your name"></div>
        <div><label for="spRank">Global rank</label><input id="spRank" inputmode="numeric" maxlength="9" value="${esc(prefs.rank)}" placeholder="e.g. 37641"></div>
      </div>
      <div class="seg" style="margin-top:14px">${seat("red")}${seat("blue")}</div>`;
    const spl = osuLink($("spProfile"), el.querySelector(".osuprev"), (u) => { saveLinked(u); if (u) { $("spName").value = u.username; if (u.rank) $("spRank").value = u.rank; } });
    if (linked) spl.set(profileUrl(linked), linked);
    el.querySelectorAll("[data-sit]").forEach((b) => b.onclick = () => {
      const name = $("spName").value.trim().slice(0, 24), rank = parseRank($("spRank").value);
      if (!name) { toast("Enter your name first"); $("spName").focus(); return; }
      savePrefs(name, rank); prefs.name = name; prefs.rank = rank || "";
      sit(b.dataset.sit, name, rank);
    });
  }
}

function renderMatch() {
  const b = R.board;
  if (b && formBoardId !== b.id) {
    formBoardId = b.id;
    $("mPreset").value = b.preset; $("mMode").value = b.mode; $("mAdj").value = String(b.adj || 0); $("mLimit").value = String(b.limit || 0);
  }
  const br = R.boardRank;
  $("tuneNote").textContent = br ? `New boards are tuned for ${fmtRank(br)}${R.players.red?.rank && R.players.blue?.rank ? ", between both your ranks" : ""}.` : "Enter your global ranks so new boards match your skill.";
  $("tuneSummary").textContent = b ? `${b.preset[0].toUpperCase() + b.preset.slice(1)} · ${fmtRank(b.rank)}` : "";
  const seated = !!mySide;
  $("newBoard").disabled = !seated;
  $("swapBtn").disabled = !seated || !!R.winner;
  if (!seated || R.winner) swapMode = false;
  $("swapBtn").setAttribute("aria-pressed", String(swapMode));
  $("swapBtn").textContent = "Swap squares: " + (swapMode ? "on" : "off");
}

function renderChat() {
  const box = $("chat");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const items = R.chat || [];
  box.innerHTML = items.map((e) => {
    const t = new Date(e.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const time = `<span class="t">${t}</span>`;
    if (e.kind === "claim") {
      const pf = safeUrl(e.proof);
      return `<li class="claim ${e.side}">${time}<span class="n ${e.side}">${esc(e.name)}</span> claimed <b>${esc(e.text)}</b>${pf ? `<a class="pf" href="${esc(pf)}" target="_blank" rel="noopener noreferrer">proof</a>` : ""}</li>`;
    }
    if (e.kind === "chat") {
      const text = esc(e.text).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
      return `<li>${time}<span class="n ${e.side || "spec"}">${esc(e.name)}:</span> ${text}</li>`;
    }
    return `<li class="sys">${time}${esc(e.text)}</li>`;
  }).join("");
  const last = items[items.length - 1];
  if (last && lastChatId && last.id !== lastChatId && last.kind === "chat" && last.side !== mySide) sfx("chat");
  lastChatId = last?.id || lastChatId;
  if (nearBottom || !box.dataset.init) { box.scrollTop = box.scrollHeight; box.dataset.init = "1"; }
}

function renderWin() {
  const w = R.winner, card = $("winCard");
  if (!w || !R.board || winDismissed === R.board.id) { card.hidden = true; return; }
  card.hidden = false;
  const counts = R.progress?.count || { red: 0, blue: 0 };
  const inner = card.querySelector(".win-inner");
  if (w.side === "tie") {
    inner.style.setProperty("--c", "var(--gold)");
    $("winTitle").textContent = "It's a tie!";
    $("winKicker").textContent = w.timeUp ? "Time's up" : "Board complete";
  } else {
    inner.style.setProperty("--c", `var(--${w.side})`);
    $("winTitle").textContent = w.side === mySide ? "You win!" : `${nameOf(w.side)} wins!`;
    $("winKicker").textContent = w.timeUp ? "Time's up" : R.board.mode === "line" ? "Bingo!" : "Board complete";
  }
  $("winSub").textContent = `${nameOf("red")} ${counts.red} – ${counts.blue} ${nameOf("blue")}`;
  $("winNew").hidden = !mySide;
}

/* ---------- timer ---------- */
function tickTimer() {
  const b = R?.board, el = $("timer");
  if (!b) { el.textContent = "0:00"; return; }
  const now = R.winner ? R.winner.ts : Date.now() + offset;
  const f = (ms) => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
  if (b.endsAt) { const left = b.endsAt - now; el.textContent = f(left); el.classList.toggle("warn", left < 5 * 60000); el.title = "Time left"; }
  else { el.textContent = f(now - b.started); el.classList.remove("warn"); el.title = "Time played"; }
}
setInterval(tickTimer, 250);

/* ---------- board interaction ---------- */
$("board").addEventListener("click", (e) => {
  const el = e.target.closest(".cell");
  if (!el || !R?.board) return;
  const i = +el.dataset.i, c = R.board.cells[i], v = R.claims[i];
  if (swapMode && mySide && !R.winner) {
    if (v) return toast("Can't swap a claimed square");
    socket.emit("swap", { i }, (res) => res?.error && toast(res.error));
    return;
  }
  if (v && v.side !== mySide && mySide && !R.winner) { sfx("locked"); el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), 400); }
  openPop(i, el);
});

function openPop(i, cell) {
  const c = R.board.cells[i], v = R.claims[i], pop = $("pop");
  popI = i;
  document.querySelectorAll(".cell.sel").forEach((x) => x.classList.remove("sel"));
  cell.classList.add("sel");
  const head = `<span class="tier" style="--tc:var(--t${c.tier})">${TIER_NAME[c.tier]}</span><h3>${esc(c.t)}</h3>`;
  let body = "";
  if (!v && mySide && !R.winner) {
    body = `<label for="popProof">Score link (optional)</label>
      <input id="popProof" placeholder="https://osu.ppy.sh/scores/…" autocomplete="off">
      <div class="row"><button class="btn primary" id="popClaim">Claim square</button><button class="btn" id="popCancel">Cancel</button></div>`;
  } else if (!v) {
    body = `<p class="by">${R.winner ? "This board is finished." : "Take a seat to claim squares."}</p><div class="row"><button class="btn" id="popCancel">Close</button></div>`;
  } else if (v.side === mySide && !R.winner) {
    body = `<p class="by">You claimed this at ${new Date(v.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p>
      <label for="popProof">Score link</label><input id="popProof" value="${esc(v.proof || "")}" placeholder="https://osu.ppy.sh/scores/…" autocomplete="off">
      <div class="row"><button class="btn primary" id="popSave">Save link</button><button class="btn" id="popUnclaim">Unclaim</button></div>`;
  } else {
    const pf = safeUrl(v.proof);
    body = `<p class="by">Claimed by <b style="color:var(--${v.side})">${esc(nameOf(v.side))}</b> at ${new Date(v.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p>
      ${pf ? `<p class="by"><a href="${esc(pf)}" target="_blank" rel="noopener noreferrer">Open proof</a></p>` : `<p class="by">No proof link yet.</p>`}
      <div class="row"><button class="btn" id="popCancel">Close</button></div>`;
  }
  pop.innerHTML = head + body;
  pop.hidden = false;
  if (!v) sfx("open");
  // position next to the cell
  const r = cell.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = r.left + r.width / 2 - pw / 2, y = r.bottom + 10;
  if (y + ph > innerHeight - 10) y = r.top - ph - 10;
  if (y < 10) y = Math.min(innerHeight - ph - 10, Math.max(10, r.top));
  x = Math.max(12, Math.min(innerWidth - pw - 12, x));
  pop.style.left = x + "px"; pop.style.top = y + "px";

  const claim = () => {
    const proof = $("popProof")?.value.trim() || "";
    if (proof && !proof.startsWith("https://")) return toast("Links must start with https://");
    socket.emit("claim", { i, proof }, (res) => res?.error && toast(res.error));
    closePop();
  };
  $("popClaim")?.addEventListener("click", claim);
  $("popCancel")?.addEventListener("click", closePop);
  $("popUnclaim")?.addEventListener("click", () => { socket.emit("unclaim", { i }); closePop(); });
  $("popSave")?.addEventListener("click", () => {
    const proof = $("popProof").value.trim();
    if (proof && !proof.startsWith("https://")) return toast("Links must start with https://");
    socket.emit("proof", { i, proof }); toast("Proof saved"); closePop();
  });
  $("popProof")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ($("popClaim") || $("popSave"))?.click(); } });
  ($("popClaim") || $("popSave") || $("popCancel"))?.focus();
}
function closePop() {
  $("pop").hidden = true;
  if (popI !== null) cellEl(popI)?.classList.remove("sel");
  popI = null;
}
document.addEventListener("pointerdown", (e) => { if (popI !== null && !e.target.closest("#pop") && !e.target.closest(".cell")) closePop(); });
addEventListener("resize", closePop);
document.querySelector(".board-shell").addEventListener("scroll", closePop);

/* ---------- match controls ---------- */
function newBoard() {
  const btn = $("newBoard");
  const hasClaims = R && Object.keys(R.claims).length && !R.winner;
  if (hasClaims && !btn.classList.contains("confirm")) {
    btn.classList.add("confirm"); btn.textContent = "This clears all claims. Click again";
    clearTimeout(confirmT); confirmT = setTimeout(() => { btn.classList.remove("confirm"); btn.textContent = "Generate new board"; }, 4000);
    return;
  }
  btn.classList.remove("confirm"); btn.textContent = "Generate new board";
  socket.emit("newBoard", { preset: $("mPreset").value, mode: $("mMode").value, adj: +$("mAdj").value, limit: +$("mLimit").value, seed: $("mSeed").value.trim() }, (res) => {
    if (res?.error) return toast(res.error);
    $("mSeed").value = ""; swapMode = false; toast("New board! Good luck.");
  });
}
$("newBoard").onclick = newBoard;
$("winNew").onclick = () => { winDismissed = null; $("matchPanel").open = true; newBoard(); };
$("winClose").onclick = () => { winDismissed = R?.board?.id; renderWin(); };
$("swapBtn").onclick = () => { swapMode = !swapMode; render(R); if (swapMode) toast("Click an unclaimed square to swap it"); };

$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("chatInput").value.trim();
  if (!v) return;
  socket.emit("chat", { text: v }); $("chatInput").value = "";
});

$("copyInvite").onclick = async () => {
  const url = `${location.origin}/r/${roomCode}`;
  try { await navigator.clipboard.writeText(url); toast("Invite link copied"); }
  catch { toast(url); }
};

/* ---------- modals ---------- */
function openModal(id) { $(id).hidden = false; $(id).querySelector("input,button")?.focus(); }
function closeModals() { document.querySelectorAll(".modal").forEach((m) => (m.hidden = true)); }
document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) closeModals(); }));
addEventListener("keydown", (e) => { if (e.key === "Escape") { closeModals(); closePop(); } });

$("listBtn").onclick = () => { renderList(); openModal("listModal"); };
$("listSearch").addEventListener("input", renderList);
function renderList() {
  const rank = R?.boardRank || parseRank(prefs.rank) || 40000, adj = +$("mAdj").value || 0;
  const ctx = ctxFor(rank, adj), q = $("listSearch").value.trim().toLowerCase();
  $("listNote").textContent = `${POOL.length} challenges. Numbers shown for ${fmtRank(rank)}${adj ? ` (${adj > 0 ? "+" : ""}${adj}★)` : ""}. Boards pick a mix of these.`;
  $("listBody").innerHTML = [1, 2, 3].map((t) => {
    const items = POOL.filter((p) => p[0] === t).map((p) => fill(p[2], ctx)).filter((s) => !q || s.toLowerCase().includes(q));
    return items.length ? `<section><h3><i style="background:var(--t${t})"></i>${TIER_NAME[t]} · ${items.length}</h3><ul>${items.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></section>` : "";
  }).join("") || `<p class="hint">No challenges match that search.</p>`;
}

$("settingsBtn").onclick = () => { syncSettings(); openModal("setModal"); };
function syncSettings() { $("vol").value = Math.round(settings.volume * 100); $("volVal").textContent = Math.round(settings.volume * 100) + "%"; $("fxToggle").checked = settings.fx; $("trailToggle").checked = settings.trail; $("rmNote").hidden = !settings.systemReducedMotion; }
$("trailToggle").addEventListener("change", (e) => (settings.trail = e.target.checked));
$("vol").addEventListener("input", (e) => { settings.volume = e.target.value / 100; $("volVal").textContent = e.target.value + "%"; });
$("fxToggle").addEventListener("change", (e) => (settings.fx = e.target.checked));
$("testSound").onclick = () => { unlockAudio(); setTimeout(() => sfx("hit", true), 60); };

/* ---------- home ---------- */
let createSide = "red";
document.querySelectorAll("#createForm .side-btn").forEach((b) => b.onclick = () => {
  createSide = b.dataset.side;
  document.querySelectorAll("#createForm .side-btn").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
});
const homeLinks = {};
for (const k of ["c", "j"]) {
  const box = document.querySelector(`.osulink[data-for="${k}"]`);
  homeLinks[k] = osuLink($(k + "Profile"), box.querySelector(".osuprev"), (u) => {
    saveLinked(u);
    if (u) { $(k + "Name").value = u.username; if (u.rank) $(k + "Rank").value = u.rank; }
  });
}
function fillHome() {
  if (linked) for (const k of ["c", "j"]) if (!$(k + "Profile").value) homeLinks[k].set(profileUrl(linked), linked);
  for (const id of ["cName", "jName"]) if (!$(id).value) $(id).value = prefs.name;
  for (const id of ["cRank", "jRank"]) if (!$(id).value) $(id).value = prefs.rank;
}
$("createForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("cName").value.trim().slice(0, 24), rank = parseRank($("cRank").value);
  if (!name) return $("cName").focus();
  savePrefs(name, rank); prefs.name = name; prefs.rank = rank || "";
  if (!socket.connected) { $("homeErr").textContent = "Not connected to the server yet. Try again in a moment."; return; }
  socket.emit("create", { clientId: cid, name, rank, side: createSide, ...osuFields(), preset: $("cPreset").value, mode: $("cMode").value, adj: +$("cAdj").value, limit: +$("cLimit").value }, (res) => {
    if (!res || res.error) { $("homeErr").textContent = res?.error || "Couldn't create a room."; return; }
    mySide = res.side; roomCode = res.code; winDismissed = null; lastChatId = null;
    history.pushState({}, "", "/r/" + res.code);
    $("homeErr").textContent = "";
    show("room"); $("roomCode").textContent = res.code; document.title = `osu! Bingo · ${res.code}`;
    toast("Room created. Copy the invite link for your opponent.");
  });
});
$("jCode").addEventListener("input", (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")));
$("joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("jCode").value.trim().toUpperCase();
  if (code.length !== 5) { $("homeErr").textContent = "Room codes are 5 characters."; return; }
  const name = $("jName").value.trim().slice(0, 24), rank = parseRank($("jRank").value);
  if (name) { savePrefs(name, rank); prefs.name = name; prefs.rank = rank || ""; pendingSit = { name, rank, ...osuFields() }; }
  $("homeErr").textContent = "";
  history.pushState({}, "", "/r/" + code);
  route();
});

route();
