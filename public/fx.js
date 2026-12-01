// Sound (synthesized with Web Audio, no files) and visual effects.
// Sounds are built from FM "bell" voices, sparkle arpeggios and a small generated reverb for an anime/J-pop UI feel.
const KEY_VOL = "osubingo-vol", KEY_FX = "osubingo-fx", KEY_TRAIL = "osubingo-trail";
let AC = null, master = null, wet = null;
// The system "reduce motion" preference only sets the default. Once the player picks a setting, their choice wins.
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
let volume = 0.6, fxOn = !RM, trailOn = !RM;
try {
  const v = localStorage.getItem(KEY_VOL); if (v !== null) volume = Math.max(0, Math.min(1, +v));
  const f = localStorage.getItem(KEY_FX); if (f) fxOn = f === "on";
  const t = localStorage.getItem(KEY_TRAIL); if (t) trailOn = t === "on";
} catch {}

export const settings = {
  get volume() { return volume; },
  set volume(v) { volume = v; if (master) master.gain.value = v * 0.9; try { localStorage.setItem(KEY_VOL, v); } catch {} },
  get fx() { return fxOn; },
  set fx(v) { fxOn = v; document.body.classList.toggle("nofx", !v); try { localStorage.setItem(KEY_FX, v ? "on" : "off"); } catch {} },
  get trail() { return trailOn; },
  set trail(v) { trailOn = v; try { localStorage.setItem(KEY_TRAIL, v ? "on" : "off"); } catch {} },
  systemReducedMotion: RM,
};
document.body.classList.toggle("nofx", !fxOn);

/* ---------------- audio engine ---------------- */
function impulse(sec, decay) {
  const n = Math.floor(AC.sampleRate * sec), buf = AC.createBuffer(2, n, AC.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay; }
  return buf;
}
export function unlockAudio() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      master = AC.createGain(); master.gain.value = volume * 0.9;
      const comp = AC.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
      master.connect(comp).connect(AC.destination);
      const rev = AC.createConvolver(); rev.buffer = impulse(1.9, 3);
      wet = AC.createGain(); wet.gain.value = 0.32; wet.connect(rev).connect(master);
    } catch { return; }
  }
  if (AC.state === "suspended") AC.resume().catch(() => {});
}
document.addEventListener("pointerdown", unlockAudio, { passive: true });
document.addEventListener("keydown", unlockAudio);

const N = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note to Hz
function out(node, send = 0.5) { node.connect(master); if (send) { const g = AC.createGain(); g.gain.value = send; node.connect(g).connect(wet); } }

/** FM bell: bright, glassy "kira" tone. */
function bell(f, t, dur = 0.9, vol = 0.12, ratio = 3.5, index = 2.2, send = 0.6) {
  const car = AC.createOscillator(), mod = AC.createOscillator(), mg = AC.createGain(), g = AC.createGain();
  car.frequency.value = f; mod.frequency.value = f * ratio;
  mg.gain.setValueAtTime(f * index, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
  mod.connect(mg).connect(car.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  car.connect(g); out(g, send);
  car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
}
function tone(f, t, dur, type = "sine", vol = 0.15, slide, send = 0.25, vib) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  if (vib) { const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = vib; lg.gain.value = f * 0.03; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); out(g, send); o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, vol = 0.2, type = "highpass", f0 = 3000, f1, send = 0.2) {
  const n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = buf; f.type = type; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = type === "bandpass" ? 2 : 0.7;
  g.gain.value = vol; s.connect(f).connect(g); out(g, send); s.start(t);
}
/** Quick ascending pentatonic glitter. */
function sparkle(t, base = 84, count = 6, step = 0.035, vol = 0.05) {
  const pent = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  for (let k = 0; k < count; k++) bell(N(base + pent[k % pent.length]), t + k * step, 0.5, vol, 3.01, 1.2, 0.8);
}

const SFX = {
  hit(mine) {
    const t = AC.currentTime;
    noise(t, 0.04, 0.3, "highpass", 4000);                       // crisp hitsound click
    tone(mine ? 520 : 420, t, 0.07, "sine", 0.18, mine ? 1250 : 900, 0.1); // cute "pop"
    const root = mine ? 88 : 81;                                   // E6 for you, A5 for opponent
    bell(N(root), t + 0.02, 1.1, 0.16); bell(N(root + 7), t + 0.05, 1.1, 0.1); bell(N(root + 12), t + 0.08, 1.3, 0.06);
    sparkle(t + 0.1, mine ? 91 : 84, 5);
  },
  unclaim() { const t = AC.currentTime; tone(880, t, 0.35, "sine", 0.13, 300, 0.3, 9); bell(N(69), t + 0.05, 0.5, 0.05); },
  locked() { const t = AC.currentTime; tone(330, t, 0.11, "triangle", 0.16, 290); tone(247, t + 0.13, 0.18, "triangle", 0.16, 220); },
  board() {
    const t = AC.currentTime;
    noise(t, 0.7, 0.16, "bandpass", 300, 5000, 0.5);              // magical whoosh
    [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96].forEach((n, k) => bell(N(n), t + 0.12 + k * 0.03, 0.7, 0.05, 2.0, 1.4)); // harp glissando
    bell(N(96), t + 0.5, 1.6, 0.07);
  },
  swap() { const t = AC.currentTime; tone(600, t, 0.12, "sine", 0.12, 1300, 0.3); bell(N(86), t + 0.08, 0.6, 0.07); },
  chat() { const t = AC.currentTime; bell(N(93), t, 0.6, 0.06, 2.0, 1); bell(N(88), t + 0.07, 0.6, 0.05, 2.0, 1); },
  open() { const t = AC.currentTime; tone(700, t, 0.06, "sine", 0.06, 1000, 0.1); },
  win() {
    const t = AC.currentTime;
    [72, 76, 79, 84].forEach((n, k) => { bell(N(n), t + k * 0.11, 0.8, 0.13, 2.0, 1.6); tone(N(n), t + k * 0.11, 0.25, "square", 0.025, null, 0.2); });
    [84, 88, 91, 95, 100].forEach((n) => bell(N(n), t + 0.5, 2.6, 0.07, 3.5, 1.8)); // Cmaj7 shimmer chord
    tone(N(60), t + 0.5, 1.8, "triangle", 0.12, null, 0.3);
    sparkle(t + 0.55, 96, 10, 0.045, 0.045);
    for (let k = 0; k < 6; k++) noise(t + 0.9 + k * 0.22 + Math.random() * 0.1, 0.25, 0.08, "highpass", 6000, null, 0.6); // crackles
  },
  lose() { const t = AC.currentTime; [67, 66, 65].forEach((n, k) => tone(N(n), t + k * 0.32, 0.3, "triangle", 0.14, null, 0.3, 6)); tone(N(64), t + 0.96, 0.9, "triangle", 0.14, N(62), 0.3, 6); },
  firework() { const t = AC.currentTime; noise(t, 0.35, 0.18, "lowpass", 900, 120, 0.4); noise(t + 0.08, 0.5, 0.05, "highpass", 5000, null, 0.7); },
};
export function sfx(name, arg) {
  if (!volume || !AC || AC.state !== "running") return;
  try { SFX[name](arg); } catch {}
}

/* ---------------- particles ---------------- */
const cv = document.getElementById("fx"), cx = cv.getContext("2d");
let parts = [], trail = [], raf = 0;
function size() { const r = devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; cx.setTransform(r, 0, 0, r, 0, 0); }
size(); addEventListener("resize", size);
const animOK = () => fxOn;
const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
export const COL = { red: "#ff4f6d", blue: "#3a9cff" };
const LIGHT = { red: "#ffc2cd", blue: "#bfe0ff" };

function star(x, y, r, rot) {
  cx.save(); cx.translate(x, y); cx.rotate(rot); cx.beginPath();
  for (let k = 0; k < 8; k++) { const rr = k % 2 ? r * 0.28 : r; const a = (k * Math.PI) / 4; cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  cx.closePath(); cx.fill(); cx.restore();
}
function petal(x, y, r, rot) {
  cx.save(); cx.translate(x, y); cx.rotate(rot); cx.beginPath(); cx.ellipse(0, 0, r, r * 0.55, 0, 0, 7); cx.fill(); cx.restore();
}

export function burst(x, y, color, n = 46, opts = {}) {
  if (!animOK()) return;
  const light = opts.light || "#ffffff";
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, s = (opts.speed || 1) * (2 + Math.random() * 7.5);
    const kind = Math.random() < 0.3 ? "star" : Math.random() < 0.25 ? "petal" : "dot";
    parts.push({ kind, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 1, decay: 0.011 + Math.random() * 0.018, r: kind === "star" ? 4 + Math.random() * 5 : 2 + Math.random() * 3.5, c: Math.random() < 0.35 ? light : color, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, g: kind === "petal" ? 0.05 : 0.13 });
  }
  if (!opts.noRing) {
    parts.push({ kind: "ring", x, y, rad: 8, life: 1, c: color, w: 5, v: 6 });
    parts.push({ kind: "ring", x, y, rad: 4, life: 1, c: "#ffffff", w: 2, v: 9 });
  }
  kick();
}
export function firework(x, y, color) {
  if (!animOK()) return;
  parts.push({ kind: "rocket", x, y: innerHeight + 10, tx: x, ty: y, vy: -(innerHeight + 10 - y) / 38, life: 1, c: color });
  kick();
}
function tick() {
  cx.clearRect(0, 0, innerWidth, innerHeight);
  // cursor trail
  if (trail.length) {
    cx.globalCompositeOperation = "lighter";
    for (let k = 0; k < trail.length; k++) {
      const p = trail[k]; p.life -= 0.06;
      if (p.life <= 0) continue;
      cx.globalAlpha = p.life * 0.55; cx.fillStyle = "#ff8cc0";
      cx.beginPath(); cx.arc(p.x, p.y, 7 * p.life + 1, 0, 7); cx.fill();
    }
    trail = trail.filter((p) => p.life > 0);
    cx.globalCompositeOperation = "source-over";
  }
  const spawned = [];
  parts = parts.filter((p) => p.life > 0);
  for (const p of parts) {
    if (p.kind === "rocket") {
      p.y += p.vy; p.vy *= 0.985;
      cx.globalAlpha = 1; cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(p.x, p.y, 2.5, 0, 7); cx.fill();
      spawned.push({ kind: "dot", x: p.x + (Math.random() - 0.5) * 2, y: p.y + 4, vx: 0, vy: 1, life: 0.6, decay: 0.05, r: 1.6, c: "#ffd9a0", g: 0 });
      if (p.y <= p.ty || p.vy > -1.2) {
        p.life = 0; sfx("firework");
        const n = 70;
        for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, s = 3 + Math.random() * 4.5; spawned.push({ kind: Math.random() < 0.2 ? "star" : "dot", x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, decay: 0.009 + Math.random() * 0.01, r: 2 + Math.random() * 2.5, c: Math.random() < 0.3 ? "#fff" : p.c, rot: 0, vr: 0.2, g: 0.06, twinkle: true }); }
      }
      continue;
    }
    cx.globalAlpha = Math.max(0, p.life);
    if (p.kind === "ring") { p.rad += p.v; p.v *= 0.94; p.life -= 0.035; cx.strokeStyle = p.c; cx.lineWidth = p.w * p.life; cx.beginPath(); cx.arc(p.x, p.y, p.rad, 0, 7); cx.stroke(); continue; }
    p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy = p.vy * 0.96 + p.g; p.life -= p.decay; p.rot += p.vr || 0;
    if (p.twinkle && Math.random() < 0.15) cx.globalAlpha = p.life * 0.3;
    cx.fillStyle = p.c;
    if (p.kind === "star") star(p.x, p.y, p.r, p.rot);
    else if (p.kind === "petal") petal(p.x, p.y, p.r * 1.6, p.rot);
    else { cx.beginPath(); cx.arc(p.x, p.y, p.r * p.life + 0.5, 0, 7); cx.fill(); }
  }
  parts.push(...spawned);
  cx.globalAlpha = 1;
  raf = parts.length || trail.length ? requestAnimationFrame(tick) : 0;
}

/* osu!-style cursor trail (mouse only) */
let lastT = null;
addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || !trailOn || !animOK()) return;
  if (lastT) { const dx = e.clientX - lastT.x, dy = e.clientY - lastT.y, steps = Math.min(6, Math.floor(Math.hypot(dx, dy) / 6)); for (let k = 1; k <= steps; k++) trail.push({ x: lastT.x + (dx * k) / steps, y: lastT.y + (dy * k) / steps, life: 1 }); }
  trail.push({ x: e.clientX, y: e.clientY, life: 1 }); lastT = { x: e.clientX, y: e.clientY };
  if (trail.length > 160) trail.splice(0, trail.length - 160);
  kick();
}, { passive: true });

function flashAt(x, y, color) {
  if (!animOK()) return;
  const f = document.getElementById("screenFlash"); if (!f) return;
  f.style.setProperty("--x", x + "px"); f.style.setProperty("--y", y + "px"); f.style.setProperty("--c", color);
  f.classList.remove("on"); void f.offsetWidth; f.classList.add("on");
}

/** Approach circle, then flash + burst + judgement text on the cell. getCell is called again after the ring
 *  because the board may have re-rendered in the meantime. */
export function claimFx(getCell, side, label, mine) {
  const go = () => {
    const el = getCell();
    sfx("hit", mine);
    if (!el) return;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 800);
    if (!animOK()) return;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    flashAt(x, y, COL[side]);
    burst(x, y, COL[side], mine ? 60 : 44, { light: LIGHT[side] });
    const j = document.createElement("div");
    j.className = "judge"; j.textContent = label; j.style.setProperty("--c", COL[side]);
    j.style.left = x + "px"; j.style.top = y + "px";
    document.body.appendChild(j); setTimeout(() => j.remove(), 950);
  };
  const el = getCell();
  if (!el || !animOK()) return go();
  const r = el.getBoundingClientRect(), ring = document.createElement("div");
  ring.className = "ring";
  Object.assign(ring.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", borderColor: COL[side] });
  document.body.appendChild(ring);
  setTimeout(() => { ring.remove(); go(); }, 270);
}

export function winFx(side, boardEl, mine) {
  sfx(side === "tie" || mine ? "win" : "lose");
  if (!animOK()) return;
  const cols = side === "tie" ? ["#ffd84a", COL.red, COL.blue] : [COL[side], "#ffd84a", LIGHT[side], "#ff66aa"];
  for (let k = 0; k < 9; k++) setTimeout(() => firework(innerWidth * (0.12 + Math.random() * 0.76), innerHeight * (0.12 + Math.random() * 0.35), cols[k % cols.length]), k * 260);
  if (boardEl) { const b = boardEl.getBoundingClientRect(); for (let k = 0; k < 5; k++) setTimeout(() => burst(b.left + Math.random() * b.width, b.top + Math.random() * b.height, cols[k % cols.length], 40), 200 + k * 180); }
}
