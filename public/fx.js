// Sound (synthesized with Web Audio, no files) and visual effects.
const KEY_VOL = "osubingo-vol", KEY_FX = "osubingo-fx";
let AC = null, master = null;
let volume = 0.6, fxOn = true;
try {
  const v = localStorage.getItem(KEY_VOL); if (v !== null) volume = Math.max(0, Math.min(1, +v));
  fxOn = localStorage.getItem(KEY_FX) !== "off";
} catch {}
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;

export const settings = {
  get volume() { return volume; },
  set volume(v) { volume = v; if (master) master.gain.value = v * 0.9; try { localStorage.setItem(KEY_VOL, v); } catch {} },
  get fx() { return fxOn; },
  set fx(v) { fxOn = v; document.body.classList.toggle("nofx", !v); try { localStorage.setItem(KEY_FX, v ? "on" : "off"); } catch {} },
};
document.body.classList.toggle("nofx", !fxOn);

export function unlockAudio() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      master = AC.createGain(); master.gain.value = volume * 0.9; master.connect(AC.destination);
    } catch { return; }
  }
  if (AC.state === "suspended") AC.resume().catch(() => {});
}
document.addEventListener("pointerdown", unlockAudio, { passive: true });
document.addEventListener("keydown", unlockAudio);

function tone(f, t0, dur, type = "sine", vol = 0.2, slide) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.03);
}
function noise(t0, dur, vol = 0.3, hp = 2500) {
  const n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = buf; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
  s.connect(f).connect(g).connect(master); s.start(t0);
}
const SFX = {
  hit(mine) { const t = AC.currentTime; noise(t, 0.05, 0.35, 3200); tone(mine ? 1046 : 784, t, 0.18, "triangle", 0.22); tone(mine ? 1568 : 1175, t + 0.04, 0.32, "sine", 0.14); tone(mine ? 2093 : 1568, t + 0.08, 0.4, "sine", 0.06); },
  unclaim() { const t = AC.currentTime; tone(420, t, 0.22, "triangle", 0.16, 190); },
  locked() { const t = AC.currentTime; tone(150, t, 0.09, "square", 0.07); tone(130, t + 0.11, 0.12, "square", 0.07); },
  board() { const t = AC.currentTime; noise(t, 0.35, 0.12, 900); tone(300, t, 0.35, "sine", 0.12, 900); },
  swap() { const t = AC.currentTime; tone(600, t, 0.12, "sine", 0.1, 900); tone(900, t + 0.06, 0.12, "sine", 0.08, 1200); },
  chat() { const t = AC.currentTime; tone(1320, t, 0.08, "sine", 0.06); },
  win() { const t = AC.currentTime; [523, 659, 784, 1046, 1318].forEach((f, i) => { tone(f, t + i * 0.09, 0.5, "triangle", 0.18); tone(f * 2, t + i * 0.09, 0.35, "sine", 0.05); }); noise(t + 0.45, 0.6, 0.1, 5000); },
  lose() { const t = AC.currentTime; [523, 466, 392, 330].forEach((f, i) => tone(f, t + i * 0.13, 0.4, "triangle", 0.14)); },
};
export function sfx(name, arg) {
  if (!volume || !AC || AC.state !== "running") return;
  try { SFX[name](arg); } catch {}
}

/* ---- particles ---- */
const cv = document.getElementById("fx"), cx = cv.getContext("2d");
let parts = [], raf = 0;
function size() { const r = devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; cx.setTransform(r, 0, 0, r, 0, 0); }
size(); addEventListener("resize", size);
const animOK = () => fxOn && !RM;

export function burst(x, y, color, n = 42) {
  if (!animOK()) return;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 7;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 1, decay: 0.012 + Math.random() * 0.02, r: 2 + Math.random() * 3.5, c: Math.random() < 0.3 ? "#ffffff" : color, star: Math.random() < 0.25 });
  }
  parts.push({ ring: 1, x, y, rad: 10, life: 1, c: color });
  if (!raf) raf = requestAnimationFrame(tick);
}
function tick() {
  cx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life > 0);
  for (const p of parts) {
    cx.globalAlpha = Math.max(0, p.life);
    if (p.ring) { p.rad += 5; p.life -= 0.04; cx.strokeStyle = p.c; cx.lineWidth = 4 * p.life; cx.beginPath(); cx.arc(p.x, p.y, p.rad, 0, 7); cx.stroke(); continue; }
    p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy = p.vy * 0.96 + 0.14; p.life -= p.decay; cx.fillStyle = p.c;
    if (p.star) { cx.fillRect(p.x - p.r * 1.6, p.y - 0.6, p.r * 3.2, 1.2); cx.fillRect(p.x - 0.6, p.y - p.r * 1.6, 1.2, p.r * 3.2); }
    else { cx.beginPath(); cx.arc(p.x, p.y, p.r * p.life + 0.5, 0, 7); cx.fill(); }
  }
  cx.globalAlpha = 1;
  raf = parts.length ? requestAnimationFrame(tick) : 0;
}

export const COL = { red: "#ff4f6d", blue: "#3a9cff" };

/** Approach circle, then burst + judgement text on the cell. getCell is called again after the ring
 *  because the board may have re-rendered in the meantime. */
export function claimFx(getCell, side, label, mine) {
  const go = () => {
    const el = getCell();
    sfx("hit", mine);
    if (!el) return;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    if (!animOK()) return;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    burst(x, y, COL[side]);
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
  if (!animOK() || !boardEl) return;
  const b = boardEl.getBoundingClientRect();
  for (let k = 0; k < 8; k++) setTimeout(() => burst(b.left + Math.random() * b.width, b.top + Math.random() * b.height, k % 2 ? "#ffd84a" : (COL[side] || "#ff66aa"), 55), k * 150);
}
