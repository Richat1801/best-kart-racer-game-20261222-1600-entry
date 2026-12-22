// main.js — Embercup Grand Prix: an original 8-kart racer.
// Race three laps against seven rivals, drift the sweepers, grab item boxes
// (turbo / shield / oil slick / homing spark), collect coins, cross first.
// Keyboard: arrows or WASD drive, SHIFT drifts, SPACE fires the item,
// P pauses, R restarts, M mutes. Mouse clicks the menus and the item slot.

import { Circuit, TRACKS, ROAD_HALF, WORLD } from "./track.js";
import { RACERS, ITEMS, rollItem, formatTime, ordinal } from "./racers.js";
import { SoundBank } from "./audio.js";

const W = 1280, H = 720, TAU = Math.PI * 2;
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const params = new URLSearchParams(location.search);
const SHOT = params.get("shot");
let seed = Number(params.get("seed") || 20261222) >>> 0;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

const sound = new SoundBank();
const settings = { track: 0, laps: 3, difficulty: 1 };   // difficulty: 0 Club, 1 Pro, 2 Legend
const DIFF = [{ name: "CLUB", ai: 0.955 }, { name: "PRO", ai: 0.995 }, { name: "LEGEND", ai: 1.03 }];

let circuit = new Circuit(TRACKS[0]);
let state = "title";            // title | countdown | race | finished
let paused = false, raceTime = 0, countdownT = 0, lastCount = 4;
let karts = [], boxes = [], coins = [], slicks = [], sparks = [], particles = [], floaters = [];
let banner = "", bannerT = 0, buttons = [], cam = { x: 1200, y: 825, zoom: 1.04 };
let shake = 0, frame = 0;
const keys = new Set();

function makeKart(def, gridSlot) {
  const row = Math.floor(gridSlot / 2), col = gridSlot % 2;
  const back = 34 + row * 52, lateral = col === 0 ? -42 : 42;
  const startIdx = circuit.count - Math.round(back / (circuit.length / circuit.count));
  const p = circuit.at(startIdx, lateral);
  return {
    def, isPlayer: gridSlot === 7, x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0, speed: 0,
    idx: startIdx, progress: -back / (circuit.length / circuit.count), place: gridSlot + 1,
    lap: 1, lapStart: 0, lastLap: null, bestLap: null, finished: false, finishTime: null,
    item: null, itemDelay: 0, boost: 0, shield: 0, spin: 0, immune: 0, drift: 0, driftCharge: 0,
    coins: 0, offroad: false, lateral: lateral, lane: lateral, laneTimer: rnd() * 4,
    aiSkill: def.skill, wobble: rnd() * TAU,
  };
}

function resetRace() {
  circuit = new Circuit(TRACKS[settings.track]);
  // Player starts at the back of the grid — eight karts, seven to pass.
  const order = [1, 2, 3, 4, 5, 6, 7, 0];
  karts = order.map((ri, slot) => makeKart(RACERS[ri], slot));
  boxes = [];
  for (const rowIdx of circuit.itemRows())
    for (const lat of [-52, 0, 52]) { const p = circuit.at(rowIdx, lat); boxes.push({ x: p.x, y: p.y, timer: 0, spin: rnd() * TAU }); }
  coins = [];
  for (const arcIdx of circuit.coinArcs())
    for (let i = 0; i < 6; i++) { const p = circuit.at(arcIdx + i * 7, Math.sin(i / 5 * Math.PI) * 44 - 22); coins.push({ x: p.x, y: p.y, timer: 0 }); }
  slicks = []; sparks = []; particles = []; floaters = [];
  raceTime = 0; banner = ""; bannerT = 0; paused = false;
  const me = player();
  cam.x = me.x; cam.y = me.y;
}
const player = () => karts.find((k) => k.isPlayer);
function showBanner(text, seconds = 2.2) { banner = text; bannerT = seconds; }
function floater(x, y, text, color = "#ffffff") { floaters.push({ x, y, text, color, t: 0 }); }
function puff(x, y, n, color, speed = 60, life = 0.6, size = 6) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, v = speed * (0.3 + rnd() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: life * (0.6 + rnd() * 0.7), color, size: size * (0.6 + rnd()) });
  }
}

// ---------- driving ----------
function aiInput(k, dt) {
  k.laneTimer -= dt;
  if (k.laneTimer <= 0) { k.laneTimer = 2.5 + rnd() * 3.5; k.lane = (rnd() * 2 - 1) * 48; }
  // Swing wide to pass a kart just ahead in the same lane.
  for (const other of karts) {
    if (other === k) continue;
    const dProg = other.progress - k.progress;
    if (dProg > 2 && dProg < 26 && Math.abs(other.lateral - k.lane) < 34)
      k.lane = clamp(other.lateral + (k.lateral >= other.lateral ? 52 : -52), -56, 56);
  }
  // Detour for a coin arc just ahead when the road is clear.
  for (const coin of coins) {
    if (coin.timer > 0) continue;
    const dx = coin.x - k.x, dy = coin.y - k.y, d = Math.hypot(dx, dy);
    if (d > 60 && d < 300 && dx * Math.cos(k.angle) + dy * Math.sin(k.angle) > d * 0.82) {
      k.lane = clamp(circuit.nearest(coin.x, coin.y, k.idx).lateral, -56, 56); break;
    }
  }
  const look = 26 + Math.abs(k.speed) * 0.11;
  const target = circuit.at(k.idx + look, k.lane);
  const want = Math.atan2(target.y - k.y, target.x - k.x);
  const steer = clamp(angleDiff(want, k.angle) * 2.4, -1, 1);
  let curve = 0;
  for (let i = 8; i < 58; i += 6) curve = Math.max(curve, circuit.samples[(k.idx + i) % circuit.count].curve);
  const top = topSpeed(k);
  const cornerSpeed = top * clamp(1.12 - curve * 0.62, 0.52, 1);
  return {
    steer, throttle: k.speed < cornerSpeed ? 1 : 0.25,
    brake: k.speed > cornerSpeed + 46 ? 1 : 0,
    drift: Math.abs(steer) > 0.72 && k.speed > top * 0.62,
    useItem: k.item && k.itemDelay <= 0,
  };
}

function topSpeed(k) {
  let top = k.isPlayer ? 352 : 352 * k.aiSkill * DIFF[settings.difficulty].ai;
  if (!k.isPlayer) {  // gentle rubber-banding keeps the pack honest but close
    const gap = (player().progress - k.progress) / circuit.count;   // laps ahead of this kart
    top *= clamp(1 + gap * 0.10, 0.965, 1.045);
  }
  if (k.boost > 0) top += 128;
  if (k.offroad && k.boost <= 0) top = Math.min(top, 168);
  return top;
}

function driveKart(k, input, dt) {
  const top = topSpeed(k);
  if (k.spin > 0) {
    k.spin -= dt; k.angle += dt * 11 * (k.spinDir || 1);
    k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
  } else {
    const steerAuthority = clamp(Math.abs(k.speed) / 130, 0, 1) * (k.speed < -4 ? -1 : 1);
    const drifting = input.drift && Math.abs(input.steer) > 0.25 && k.speed > 150;
    k.drift = drifting ? clamp(k.drift + dt * 3, 0, 1) : clamp(k.drift - dt * 5, 0, 1);
    if (drifting) k.driftCharge = Math.min(1.6, k.driftCharge + dt);
    else if (k.driftCharge > 0.55 && k.drift === 0) { k.boost = Math.max(k.boost, 0.55 + k.driftCharge * 0.4); k.driftCharge = 0; if (k.isPlayer) sound.boost(); }
    else if (k.drift === 0) k.driftCharge = 0;
    k.angle += input.steer * (2.55 + k.drift * 1.15) * steerAuthority * dt;
    const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
    const accel = (k.boost > 0 ? 430 : 275) * (k.offroad && k.boost <= 0 ? 0.55 : 1);
    if (input.throttle) { k.vx += fx * accel * input.throttle * dt; k.vy += fy * accel * input.throttle * dt; }
    if (input.brake) {
      if (k.speed > 24) { k.vx -= fx * 380 * dt; k.vy -= fy * 380 * dt; }
      else { k.vx -= fx * 150 * dt; k.vy -= fy * 150 * dt; }   // reverse
    }
    // Grip: kill sideways velocity (less while drifting, so the kart slides).
    const fwd = k.vx * fx + k.vy * fy;
    let sideX = k.vx - fx * fwd, sideY = k.vy - fy * fwd;
    const grip = Math.pow(k.drift > 0.3 ? 0.06 : 0.000001, dt);
    sideX *= grip; sideY *= grip;
    k.vx = fx * fwd + sideX; k.vy = fy * fwd + sideY;
    const drag = Math.pow(k.offroad ? 0.55 : 0.86, dt);
    if (!input.throttle) { k.vx *= drag; k.vy *= drag; }
  }
  // Soft top-speed cap along the heading.
  const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
  k.speed = k.vx * fx + k.vy * fy;
  if (k.speed > top) { const over = (k.speed - top) * Math.min(1, dt * 2.2); k.vx -= fx * over; k.vy -= fy * over; k.speed -= over; }
  if (k.speed < -92) { k.vx -= fx * (k.speed + 92); k.vy -= fy * (k.speed + 92); k.speed = -92; }
  k.x = clamp(k.x + k.vx * dt, 36, WORLD.w - 36);
  k.y = clamp(k.y + k.vy * dt, 36, WORLD.h - 36);

  const near = circuit.nearest(k.x, k.y, k.idx);
  let delta = near.index - k.idx;
  if (delta > circuit.count / 2) delta -= circuit.count;
  if (delta < -circuit.count / 2) delta += circuit.count;
  const before = k.progress;
  k.progress += delta; k.idx = near.index; k.lateral = near.lateral;
  k.offroad = Math.abs(near.lateral) > ROAD_HALF - 6;
  const lapBefore = Math.floor(Math.max(0, before) / circuit.count);
  const lapAfter = Math.floor(Math.max(0, k.progress) / circuit.count);
  if (lapAfter > lapBefore && !k.finished) {
    const lapTime = raceTime - k.lapStart; k.lapStart = raceTime;
    if (lapBefore >= 0 && raceTime > 4) { k.lastLap = lapTime; k.bestLap = k.bestLap == null ? lapTime : Math.min(k.bestLap, lapTime); }
    if (k.progress >= settings.laps * circuit.count) {
      k.finished = true; k.finishTime = raceTime;
      if (k.isPlayer) finishRace();
    } else if (k.isPlayer) {
      const lapNow = lapAfter + 1;
      showBanner(lapNow === settings.laps ? "FINAL LAP!" : `LAP ${lapNow} / ${settings.laps}`);
      sound.lap();
    }
  }
  k.lap = clamp(Math.floor(Math.max(0, k.progress) / circuit.count) + 1, 1, settings.laps);
  k.boost = Math.max(0, k.boost - dt); k.shield = Math.max(0, k.shield - dt);
  k.immune = Math.max(0, k.immune - dt); k.itemDelay = Math.max(0, k.itemDelay - dt);
  if (k.drift > 0.3 && frame % 2 === 0) puff(k.x - fx * 20, k.y - fy * 20, 1, "rgba(240,240,240,0.8)", 26, 0.5, 7);
  if (k.boost > 0) puff(k.x - fx * 26, k.y - fy * 26, 2, rnd() < 0.5 ? "#ff8500" : "#ffd60a", 40, 0.32, 8);
  if (k.offroad && Math.abs(k.speed) > 90 && frame % 3 === 0) puff(k.x, k.y + 8, 1, "rgba(120,90,50,0.7)", 50, 0.5, 6);
}

function useItem(k) {
  if (!k.item || k.spin > 0) return;
  const item = k.item; k.item = null;
  if (item === "turbo") { k.boost = Math.max(k.boost, 2.1); if (k.isPlayer) { sound.boost(); showBanner("TURBO!", 1.1); } }
  if (item === "shield") { k.shield = 9; if (k.isPlayer) { sound.shield(); showBanner("SHIELD UP!", 1.1); } }
  if (item === "slick") {
    slicks.push({ x: k.x - Math.cos(k.angle) * 34, y: k.y - Math.sin(k.angle) * 34, owner: k, age: 0 });
    if (k.isPlayer) showBanner("SLICK DROPPED!", 1.1);
  }
  if (item === "spark") {
    const ahead = karts.filter((o) => o !== k && !o.finished && o.progress > k.progress)
      .sort((a, b) => a.progress - b.progress)[0];
    if (ahead) sparks.push({ x: k.x, y: k.y, target: ahead, owner: k, t: 0 });
    else k.boost = Math.max(k.boost, 1.2);
    if (k.isPlayer) { sound.tone(1560, 0.25, "square", 0.06, 700); showBanner("SPARK AWAY!", 1.1); }
  }
}

function hitKart(k, source) {
  if (k.immune > 0 || k.finished) return;
  if (k.shield > 0) {
    k.shield = 0; k.immune = 1.2; puff(k.x, k.y, 16, "#48cae4", 130, 0.5, 6);
    floater(k.x, k.y - 34, "BLOCKED!", "#48cae4");
    if (k.isPlayer) { sound.shield(); showBanner("SHIELD BLOCKED IT!", 1.4); }
    return;
  }
  k.spin = 1.15; k.spinDir = rnd() < 0.5 ? -1 : 1; k.immune = 2.2; k.boost = 0;
  puff(k.x, k.y, 14, "#ffd60a", 120, 0.55, 6);
  floater(k.x, k.y - 34, source === "slick" ? "SLICK!" : "ZAPPED!", "#ffd60a");
  if (k.isPlayer) { sound.spin(); shake = 7; showBanner(source === "slick" ? "YOU HIT A SLICK!" : "ZAPPED!", 1.4); }
}

function stepRace(dt, autopilotPlayer = false) {
  raceTime += dt; frame++;
  for (const k of karts) {
    if (k.finished) { k.vx *= Math.pow(0.4, dt); k.vy *= Math.pow(0.4, dt); k.x += k.vx * dt; k.y += k.vy * dt; continue; }
    const input = (k.isPlayer && !autopilotPlayer) ? playerInput() : aiInput(k, dt);
    if (input.useItem) useItem(k);
    driveKart(k, input, dt);
  }
  // Kart-on-kart bumps: shove apart, trade a little speed.
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 40) {
      const push = (40 - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) { a.vx += nx * rel * 0.55; a.vy += ny * rel * 0.55; b.vx -= nx * rel * 0.55; b.vy -= ny * rel * 0.55; }
      if ((a.isPlayer || b.isPlayer) && Math.abs(rel) > 60) { sound.bump(); shake = Math.max(shake, 3); }
    }
  }
  for (const box of boxes) {
    box.timer = Math.max(0, box.timer - dt); box.spin += dt * 2.4;
    if (box.timer > 0) continue;
    for (const k of karts) {
      if (!k.item && !k.finished && Math.hypot(k.x - box.x, k.y - box.y) < 34) {
        k.item = rollItem(k.place, rnd); k.itemDelay = k.isPlayer ? 0 : 0.8 + rnd() * 2.6;
        box.timer = 6; puff(box.x, box.y, 12, "#ff70a6", 90, 0.5, 6);
        if (k.isPlayer) { sound.pickup(); showBanner(`${ITEMS[k.item].label}!  SPACE to fire`, 1.6); }
        break;
      }
    }
  }
  for (const coin of coins) {
    coin.timer = Math.max(0, coin.timer - dt);
    if (coin.timer > 0) continue;
    for (const k of karts) if (Math.hypot(k.x - coin.x, k.y - coin.y) < 30) {
      k.coins++; coin.timer = 18; puff(coin.x, coin.y, 6, "#ffd60a", 60, 0.4, 5);
      if (k.isPlayer) sound.coin();
      break;
    }
  }
  for (const s of slicks) {
    s.age += dt;
    for (const k of karts) {
      if (k === s.owner && s.age < 1.4) continue;
      if (Math.hypot(k.x - s.x, k.y - s.y) < 30 && k.spin <= 0) { hitKart(k, "slick"); s.age = 999; }
    }
  }
  slicks = slicks.filter((s) => s.age < 26);
  for (const sp of sparks) {
    sp.t += dt;
    const t = sp.target, want = Math.atan2(t.y - sp.y, t.x - sp.x);
    sp.angle = sp.angle == null ? want : sp.angle + clamp(angleDiff(want, sp.angle), -dt * 5.2, dt * 5.2);
    sp.x += Math.cos(sp.angle) * 560 * dt; sp.y += Math.sin(sp.angle) * 560 * dt;
    if (frame % 2 === 0) puff(sp.x, sp.y, 1, "#ffd60a", 24, 0.3, 5);
    if (Math.hypot(t.x - sp.x, t.y - sp.y) < 34) { hitKart(t, "spark"); sp.t = 99; }
  }
  sparks = sparks.filter((s) => s.t < 6);
  particles = particles.filter((p) => (p.t += dt) < p.life);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
  floaters = floaters.filter((f) => (f.t += dt) < 1.3);
  bannerT = Math.max(0, bannerT - dt);
  const sorted = [...karts].sort((a, b) =>
    (a.finished && b.finished) ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
  sorted.forEach((k, i) => { k.place = i + 1; });
  return sorted;
}

function finishRace() {
  state = "finished";
  sound.fanfare();
  const me = player();
  for (let i = 0; i < 90; i++) puff(me.x + (rnd() - 0.5) * 320, me.y - rnd() * 160, 1,
    ["#e63946", "#ffd166", "#2a9d8f", "#4361ee", "#ef476f"][i % 5], 90, 1.6, 7);
}

function playerInput() {
  const left = keys.has("ArrowLeft") || keys.has("KeyA"), right = keys.has("ArrowRight") || keys.has("KeyD");
  return {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    throttle: (keys.has("ArrowUp") || keys.has("KeyW")) ? 1 : 0,
    brake: (keys.has("ArrowDown") || keys.has("KeyS")) ? 1 : 0,
    drift: keys.has("ShiftLeft") || keys.has("ShiftRight"),
    useItem: keys.has("Space"),
  };
}

// ---------- rendering ----------
function rounded(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color = "#fff", align = "left", weight = 800) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function trackPath() {
  ctx.beginPath();
  circuit.samples.forEach((s, i) => i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y));
  ctx.closePath();
}

function drawWorld() {
  const def = circuit.def;
  const vx = cam.x - W / 2 / cam.zoom - 80, vy = cam.y - H / 2 / cam.zoom - 80;
  const vw = W / cam.zoom + 160, vh = H / cam.zoom + 160;
  ctx.fillStyle = def.grass; ctx.fillRect(vx, vy, vw, vh);
  // Mown stripes.
  ctx.save(); ctx.beginPath(); ctx.rect(vx, vy, vw, vh); ctx.clip();
  ctx.translate(cam.x, cam.y); ctx.rotate(-0.5); ctx.fillStyle = def.grassDark;
  for (let x = -1600; x < 1600; x += 170) ctx.fillRect(x, -1200, 85, 2400);
  ctx.restore();
  // Lake + beach inside the loop (the road paints over any overlap).
  ctx.fillStyle = def.sand; ctx.beginPath(); ctx.ellipse(1200, 830, 430, 265, -0.15, 0, TAU); ctx.fill();
  ctx.fillStyle = def.water; ctx.beginPath(); ctx.ellipse(1200, 830, 385, 225, -0.15, 0, TAU); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.ellipse(1050 + i * 80, 770 + (i % 3) * 55, 44, 10, 0, 0.2, Math.PI - 0.2); ctx.stroke(); }
  // Kerbs, asphalt, centre dashes.
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  trackPath(); ctx.strokeStyle = "#f4f1de"; ctx.lineWidth = ROAD_HALF * 2 + 20; ctx.stroke();
  trackPath(); ctx.strokeStyle = "#d90429"; ctx.lineWidth = ROAD_HALF * 2 + 20; ctx.setLineDash([30, 30]); ctx.stroke(); ctx.setLineDash([]);
  trackPath(); ctx.strokeStyle = "#3d405b"; ctx.lineWidth = ROAD_HALF * 2; ctx.stroke();
  trackPath(); ctx.strokeStyle = "#464a68"; ctx.lineWidth = ROAD_HALF * 2 - 26; ctx.stroke();
  trackPath(); ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 4; ctx.setLineDash([26, 34]); ctx.stroke(); ctx.setLineDash([]);
  drawStartLine(); drawDecor(vx, vy, vw, vh); drawPickups();
  for (const s of slicks) {
    ctx.fillStyle = "rgba(28,20,44,0.88)"; ctx.beginPath(); ctx.ellipse(s.x, s.y, 27, 19, s.age, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(140,120,220,0.55)"; ctx.beginPath(); ctx.ellipse(s.x - 7, s.y - 5, 11, 6, 0.6, 0, TAU); ctx.fill();
  }
  const drawOrder = [...karts].sort((a, b) => a.y - b.y);
  for (const k of drawOrder) drawKart(k);
  for (const sp of sparks) {
    ctx.save(); ctx.translate(sp.x, sp.y);
    ctx.fillStyle = "#ffd60a"; ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "900 17px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("⚡", 0, 1); ctx.restore();
  }
  for (const p of particles) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + p.t), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) text(f.text, f.x, f.y - f.t * 34, 19, f.color, "center", 900);
}

function drawStartLine() {
  const s = circuit.samples[0];
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
  const cell = 17;
  for (let r = 0; r < 2; r++) for (let c = 0; c < 10; c++) {
    ctx.fillStyle = (r + c) % 2 ? "#141414" : "#ffffff";
    ctx.fillRect(-cell + r * cell, -ROAD_HALF + c * (ROAD_HALF * 2 / 10), cell, ROAD_HALF * 2 / 10);
  }
  // Grid slots behind the line.
  ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 3;
  for (let row = 0; row < 4; row++) for (const lat of [-42, 42])
    ctx.strokeRect(-58 - row * 52, lat - 21, 48, 42);
  // Start gantry with the cup banner.
  ctx.fillStyle = "#264653";
  ctx.fillRect(-9, -ROAD_HALF - 58, 18, 58); ctx.fillRect(-9, ROAD_HALF, 18, 58);
  ctx.fillStyle = "#e63946"; rounded(-16, -ROAD_HALF - 62, 32, ROAD_HALF * 2 + 124, 8); ctx.fill();
  ctx.save(); ctx.rotate(Math.PI / 2);
  ctx.font = "900 30px 'Trebuchet MS', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff"; ctx.fillText("★ EMBERCUP GRAND PRIX ★", 0, 1); ctx.restore();
  ctx.restore();
  // Grandstand beside the straight.
  const g = circuit.at(6, -ROAD_HALF - 105);
  ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.angle);
  ctx.fillStyle = "#8d6e63"; ctx.fillRect(-150, -42, 300, 84);
  const crowd = ["#e63946", "#ffd166", "#2a9d8f", "#4361ee", "#ef476f", "#f4f1de"];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 26; c++) {
    ctx.fillStyle = crowd[(r * 7 + c * 3) % crowd.length];
    ctx.beginPath(); ctx.arc(-140 + c * 11 + (r % 2) * 5, -30 + r * 19, 4.4, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = "#264653"; ctx.fillRect(-158, -56, 316, 14);
  ctx.restore();
}

function drawDecor(vx, vy, vw, vh) {
  const def = circuit.def;
  for (const d of circuit.decor) {
    if (d.x < vx || d.x > vx + vw || d.y < vy || d.y > vy + vh) continue;
    if (d.kind === "tree") {
      ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.beginPath(); ctx.ellipse(d.x + 5, d.y + 7, d.r, d.r * 0.7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = d.tone < 0.5 ? def.tree : def.treeLight;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.16)"; ctx.beginPath(); ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.55, 0, TAU); ctx.fill();
      ctx.fillStyle = "#6d4c41"; ctx.beginPath(); ctx.arc(d.x, d.y, 3.4, 0, TAU); ctx.fill();
    } else if (d.kind === "rock") {
      ctx.fillStyle = "#9a9a92"; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r * 0.7, d.r * 0.5, d.tone * 3, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.beginPath(); ctx.ellipse(d.x - 4, d.y - 4, d.r * 0.35, d.r * 0.22, 0.5, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = d.tone < 0.5 ? "#f4a261" : "#e9c46a";
      ctx.beginPath(); ctx.moveTo(d.x - d.r, d.y + d.r * 0.7); ctx.lineTo(d.x, d.y - d.r); ctx.lineTo(d.x + d.r, d.y + d.r * 0.7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.moveTo(d.x - 6, d.y + d.r * 0.7); ctx.lineTo(d.x, d.y - 2); ctx.lineTo(d.x + 6, d.y + d.r * 0.7); ctx.closePath(); ctx.fill();
    }
  }
}

function drawPickups() {
  for (const coin of coins) {
    if (coin.timer > 0) continue;
    const squish = Math.abs(Math.cos(frame * 0.07 + coin.x * 0.05));
    ctx.save(); ctx.translate(coin.x, coin.y); ctx.scale(0.35 + squish * 0.65, 1);
    ctx.fillStyle = "#ffd60a"; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#d9a400"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#b8860b"; ctx.font = "900 12px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("¢", 0, 1); ctx.restore();
  }
  for (const box of boxes) {
    if (box.timer > 0) continue;
    const bob = Math.sin(frame * 0.08 + box.spin) * 4;
    ctx.save(); ctx.translate(box.x, box.y + bob); ctx.rotate(Math.sin(box.spin) * 0.35);
    ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.ellipse(0, 20 - bob, 17, 6, 0, 0, TAU); ctx.fill();
    const grad = ctx.createLinearGradient(-17, -17, 17, 17);
    grad.addColorStop(0, "#ff70a6"); grad.addColorStop(0.5, "#ffd670"); grad.addColorStop(1, "#70d6ff");
    ctx.fillStyle = grad; rounded(-17, -17, 34, 34, 8); ctx.fill();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#ffffff"; ctx.font = "900 24px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("?", 0, 2);
    ctx.restore();
  }
}

function drawKart(k, hideTag = false) {
  const d = k.def;
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.beginPath(); ctx.ellipse(3, 7, 27, 17, k.angle, 0, TAU); ctx.fill();
  ctx.rotate(k.angle);
  if (k.boost > 0) {   // exhaust flames
    const fl = 26 + Math.sin(frame * 0.9 + k.wobble) * 9;
    ctx.fillStyle = "#ff8500"; ctx.beginPath();
    ctx.moveTo(-22, -7); ctx.lineTo(-22 - fl, 0); ctx.lineTo(-22, 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#ffd60a"; ctx.beginPath();
    ctx.moveTo(-22, -4); ctx.lineTo(-22 - fl * 0.6, 0); ctx.lineTo(-22, 4); ctx.closePath(); ctx.fill();
  }
  // Wheels.
  ctx.fillStyle = "#1b1b1b";
  for (const [wx, wy] of [[14, -17], [14, 17], [-15, -18], [-15, 18]]) { rounded(wx - 8, wy - 5, 16, 10, 4); ctx.fill(); }
  ctx.fillStyle = "#cfd8dc";
  for (const [wx, wy] of [[14, -17], [14, 17], [-15, -18], [-15, 18]]) { ctx.beginPath(); ctx.arc(wx, wy, 3.2, 0, TAU); ctx.fill(); }
  // Body, nose, seat, spoiler.
  ctx.fillStyle = d.body; rounded(-23, -15, 47, 30, 11); ctx.fill();
  ctx.fillStyle = d.accent; rounded(6, -11, 19, 22, 8); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.22)"; rounded(-20, -11, 17, 22, 7); ctx.fill();
  ctx.fillStyle = d.accent; rounded(-27, -18, 8, 36, 3); ctx.fill();
  ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(15, 0, 6.5, 0, TAU); ctx.fill();
  ctx.fillStyle = d.body; ctx.font = "900 10px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(String(RACERS.indexOf(d) + 1), 15, 1);
  // Driver: suit, arms, helmet with visor.
  ctx.strokeStyle = d.body; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-6, -8); ctx.lineTo(4, -9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-6, 8); ctx.lineTo(4, 9); ctx.stroke();
  ctx.fillStyle = d.helmet; ctx.beginPath(); ctx.arc(-7, 0, 10.5, 0, TAU); ctx.fill();
  ctx.fillStyle = d.body; ctx.beginPath(); ctx.arc(-7, 0, 10.5, -0.7, 0.7); ctx.lineTo(-7, 0); ctx.fill();
  ctx.fillStyle = "#263238"; rounded(0, -6, 6, 12, 3); ctx.fill();
  ctx.restore();
  if (k.shield > 0) {
    ctx.strokeStyle = "rgba(72,202,228,0.9)"; ctx.lineWidth = 3.5;
    ctx.fillStyle = "rgba(72,202,228,0.16)";
    ctx.beginPath(); ctx.arc(k.x, k.y, 36 + Math.sin(frame * 0.15) * 2.5, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (hideTag) return;
  // Name tag + place pip.
  const label = k.isPlayer ? "YOU" : d.name;
  ctx.font = "900 13px 'Trebuchet MS', sans-serif";
  const tw = ctx.measureText(label).width + 16;
  ctx.fillStyle = k.isPlayer ? "rgba(230,57,70,0.92)" : "rgba(20,28,38,0.72)";
  rounded(k.x - tw / 2, k.y - 52, tw, 19, 9); ctx.fill();
  text(label, k.x, k.y - 42, 13, "#fff", "center", 900);
  if (k.item && !k.isPlayer) text(ITEMS[k.item].icon, k.x + tw / 2 + 9, k.y - 42, 15, ITEMS[k.item].color, "center", 900);
}

// ---------- HUD & screens ----------
function panel(x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = `rgba(16,26,34,${alpha})`; rounded(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 1.5; ctx.stroke();
}
function button(id, x, y, w, h, label, active = false, size = 17) {
  buttons.push({ id, x, y, w, h });
  ctx.fillStyle = active ? "#e63946" : "rgba(255,255,255,0.13)";
  rounded(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = active ? "#ffd166" : "rgba(255,255,255,0.35)"; ctx.lineWidth = active ? 2.5 : 1.5; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, size, "#fff", "center", 900);
}

function drawHUD(sorted) {
  const me = player();
  panel(18, 16, 196, 104);
  text(ordinal(me.place), 38, 52, 46, me.place === 1 ? "#ffd166" : "#fff", "left", 900);
  text(`of ${karts.length}`, 118, 60, 19, "#cfe3ee");
  text(`LAP ${me.lap} / ${settings.laps}`, 38, 94, 22, "#ffd166", "left", 900);
  panel(18, 132, 196, 92);
  text(`TIME  ${formatTime(raceTime)}`, 34, 150, 18, "#fff");
  text(`BEST  ${formatTime(me.bestLap)}`, 34, 176, 18, "#cfe3ee");
  text(`COINS  ${me.coins} ¢`, 34, 202, 17, "#ffd60a");
  // Standings tower.
  panel(W - 216, 16, 198, 8 * 27 + 40);
  text("STANDINGS", W - 198, 36, 16, "#ffd166", "left", 900);
  sorted.forEach((k, i) => {
    const y = 62 + i * 27;
    if (k.isPlayer) { ctx.fillStyle = "rgba(230,57,70,0.55)"; rounded(W - 208, y - 12, 182, 24, 7); ctx.fill(); }
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(W - 188, y, 8, 0, TAU); ctx.fill();
    text(`${i + 1}. ${k.isPlayer ? "YOU" : k.def.name}`, W - 172, y + 1, 16, "#fff", "left", 800);
    if (k.item) text(ITEMS[k.item].icon, W - 40, y + 1, 16, ITEMS[k.item].color, "center", 900);
    if (k.finished) text("🏁", W - 40, y + 1, 15, "#fff", "center");
  });
  drawMinimap();
  // Item slot + speed, bottom centre-right.
  panel(W - 216, H - 128, 198, 112);
  ctx.fillStyle = me.item ? ITEMS[me.item].color : "rgba(255,255,255,0.14)";
  rounded(W - 198, H - 112, 64, 64, 12); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke();
  text(me.item ? ITEMS[me.item].icon : "?", W - 166, H - 79, 36, "#fff", "center", 900);
  text(me.item ? ITEMS[me.item].label : "NO ITEM", W - 122, H - 94, 19, "#fff", "left", 900);
  text(me.item ? "SPACE to fire" : "grab a ? box", W - 122, H - 68, 14, "#cfe3ee");
  text(`${Math.round(Math.abs(me.speed) * 0.42)} km/h`, W - 198, H - 30, 20, me.boost > 0 ? "#ff8500" : "#fff", "left", 900);
  if (me.shield > 0) text(`SHIELD ${Math.ceil(me.shield)}s`, W - 96, H - 30, 15, "#48cae4", "left", 900);
  if (me.driftCharge > 0.55) text("DRIFT BOOST READY!", W / 2, H - 42, 20, "#ffd166", "center", 900);
  const tangent = circuit.samples[me.idx];
  if (state === "race" && me.speed > 60 && Math.cos(me.angle) * tangent.tx + Math.sin(me.angle) * tangent.ty < -0.35)
    text("⚠ WRONG WAY!", W / 2, 118, 30, "#ff5964", "center", 900);
  if (bannerT > 0 && state === "race") {
    ctx.globalAlpha = clamp(bannerT, 0, 1);
    text(banner, W / 2, 74, 40, "#ffd166", "center", 900);
    ctx.globalAlpha = 1;
  }
  text("WASD/arrows drive · SHIFT drift · SPACE item · P pause · R restart · M mute", 18, H - 20, 14, "rgba(255,255,255,0.85)");
}

function drawMinimap() {
  const mx = 18, my = H - 238, mw = 196, mh = 196 * WORLD.h / WORLD.w;
  panel(mx, my, mw, mh + 26);
  text(circuit.name.toUpperCase(), mx + 12, my + 15, 12.5, "#ffd166", "left", 900);
  const sx = (x) => mx + 10 + (x / WORLD.w) * (mw - 20), sy = (y) => my + 26 + (y / WORLD.h) * (mh - 8);
  ctx.beginPath();
  circuit.samples.forEach((s, i) => i === 0 ? ctx.moveTo(sx(s.x), sy(s.y)) : ctx.lineTo(sx(s.x), sy(s.y)));
  ctx.closePath(); ctx.strokeStyle = "#f4f1de"; ctx.lineWidth = 7; ctx.stroke();
  ctx.strokeStyle = "#3d405b"; ctx.lineWidth = 4.5; ctx.stroke();
  const st = circuit.samples[0];
  ctx.fillStyle = "#fff"; ctx.fillRect(sx(st.x) - 4, sy(st.y) - 4, 8, 8);
  for (const k of karts) {
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.isPlayer ? 6 : 4.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = k.isPlayer ? 2.4 : 1.2; ctx.stroke();
  }
}

function drawTitle() {
  panel(56, 64, 560, 592, 0.86);
  text("EMBERCUP", 92, 128, 62, "#ffd166", "left", 900);
  text("GRAND PRIX", 92, 182, 62, "#ffffff", "left", 900);
  text("Eight karts. Three laps. One very smug trophy.", 92, 224, 19, "#cfe3ee");
  text("CIRCUIT", 92, 266, 15, "#ffd166", "left", 900);
  TRACKS.forEach((t, i) => button(`track${i}`, 92 + i * 252, 284, 240, 54, `${t.name}`, settings.track === i, 16));
  text(TRACKS[settings.track].tag, 92, 356, 15, "#cfe3ee");
  text("LAPS", 92, 390, 15, "#ffd166", "left", 900);
  [2, 3, 5].forEach((n, i) => button(`laps${n}`, 92 + i * 104, 406, 92, 42, `${n} laps`, settings.laps === n, 16));
  text("RIVALS", 428, 390, 15, "#ffd166", "left", 900);
  DIFF.forEach((d, i) => button(`diff${i}`, 92 + i * 168, 470, 156, 42, d.name, settings.difficulty === i, 16));
  button("start", 92, 534, 492, 62, "🏁  START RACE  (Enter)", true, 24);
  text("Arrows/WASD drive · SHIFT drift for boost · SPACE fires your item", 92, 618, 15.5, "#cfe3ee");
  text("Grab ? boxes: TURBO · SHIELD · SLICK · SPARK. Coins are bragging rights.", 92, 642, 15.5, "#cfe3ee");
  // The grid waits on the right, under the gantry.
  panel(846, 64, 378, 150, 0.72);
  text("ON THE GRID", 872, 92, 17, "#ffd166", "left", 900);
  RACERS.forEach((r, i) => {
    const x = 872 + (i % 4) * 90, y = 126 + Math.floor(i / 4) * 42;
    ctx.fillStyle = r.body; ctx.beginPath(); ctx.arc(x + 9, y, 9, 0, TAU); ctx.fill();
    text(i === 0 ? "YOU" : r.name, x + 24, y + 1, 14.5, "#fff", "left", 800);
  });
}

function drawCountdown() {
  const n = Math.ceil(countdownT);
  panel(W / 2 - 190, 96, 380, 150, 0.8);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = countdownT > 0 && i < 3 - Math.floor(countdownT) + (countdownT % 1 > 0 ? 0 : 0) ? "#e63946" : "#3a4756";
    if (countdownT <= 0) ctx.fillStyle = "#2ee66b";
    ctx.beginPath(); ctx.arc(W / 2 - 70 + i * 70, 140, 24, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
  }
  text(countdownT > 0 ? String(Math.max(1, n)) : "GO!", W / 2, 208, 52, countdownT > 0 ? "#fff" : "#2ee66b", "center", 900);
  text("Hold W… release the drift, not the grudge.", W / 2, 272, 17, "#ffffff", "center", 800);
}

function drawResults(sorted) {
  const me = player();
  panel(W / 2 - 360, 58, 720, 604, 0.88);
  text(me.place === 1 ? "🏆 YOU WIN THE EMBERCUP!" : `FINISHED ${ordinal(me.place).toUpperCase()}`, W / 2, 112, 42, me.place === 1 ? "#ffd166" : "#ffffff", "center", 900);
  text(`${circuit.name} · ${settings.laps} laps · ${DIFF[settings.difficulty].name} rivals · your time ${formatTime(me.finishTime)} · best lap ${formatTime(me.bestLap)} · ${me.coins} coins`, W / 2, 150, 16.5, "#cfe3ee", "center", 700);
  // Podium.
  const podium = [sorted[1], sorted[0], sorted[2]], heights = [86, 128, 64], xs = [W / 2 - 210, W / 2, W / 2 + 210];
  podium.forEach((k, i) => {
    if (!k) return;
    const baseY = 392, topY = baseY - heights[i];
    ctx.fillStyle = ["#c0c8d0", "#ffd166", "#e0a370"][i];
    rounded(xs[i] - 82, topY, 164, heights[i], 8); ctx.fill();
    text(String([2, 1, 3][i]), xs[i], topY + heights[i] / 2, 44, "#263238", "center", 900);
    ctx.save(); ctx.translate(xs[i], topY - 34); ctx.scale(1.25, 1.25); ctx.translate(-k.x, -k.y);
    const saveAngle = k.angle; k.angle = -Math.PI / 2; drawKart({ ...k, x: k.x, y: k.y, item: null, shield: 0, boost: 0 }, true); k.angle = saveAngle;
    ctx.restore();
    text(k.isPlayer ? "YOU" : k.def.name, xs[i], topY - 86, 19, "#fff", "center", 900);
  });
  sorted.forEach((k, i) => {
    const y = 432 + i * 27;
    if (k.isPlayer) { ctx.fillStyle = "rgba(230,57,70,0.5)"; rounded(W / 2 - 300, y - 12, 600, 24, 7); ctx.fill(); }
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(W / 2 - 272, y, 8, 0, TAU); ctx.fill();
    text(`${i + 1}. ${k.isPlayer ? "YOU (Nova)" : k.def.driver}`, W / 2 - 252, y + 1, 17, "#fff", "left", 800);
    text(k.finished ? formatTime(k.finishTime) : `+${Math.max(0, Math.round((me.progress - k.progress) / circuit.count * 100))}% lap`, W / 2 + 150, y + 1, 16, "#cfe3ee", "left", 700);
    text(`${k.coins} ¢`, W / 2 + 272, y + 1, 16, "#ffd60a", "right", 800);
  });
  button("again", W / 2 - 300, 432 + 8 * 27 + 4, 288, 50, "RACE AGAIN (R)", true, 19);
  button("menu", W / 2 + 12, 432 + 8 * 27 + 4, 288, 50, "CHANGE CIRCUIT", false, 19);
}

function sortedKarts() {
  return [...karts].sort((a, b) =>
    (a.finished && b.finished) ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
}

function draw() {
  buttons = [];
  const me = player();
  if (state !== "title") {
    const lookX = me.x + me.vx * 0.32, lookY = me.y + me.vy * 0.32;
    cam.x = lerp(cam.x, lookX, SHOT ? 1 : 0.09); cam.y = lerp(cam.y, lookY, SHOT ? 1 : 0.09);
    cam.zoom = lerp(cam.zoom, me.boost > 0 ? 0.96 : 1.04, 0.04);
  }
  ctx.fillStyle = circuit.def.sky; ctx.fillRect(0, 0, W, H);
  ctx.save();
  const shX = shake > 0 ? (rnd() - 0.5) * shake : 0, shY = shake > 0 ? (rnd() - 0.5) * shake : 0;
  ctx.translate(W / 2 + shX, H / 2 + shY); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);
  drawWorld();
  ctx.restore();
  shake = Math.max(0, shake - 0.6);
  const sorted = sortedKarts();
  if (state === "title") drawTitle();
  else if (state === "countdown") { drawHUD(sorted); drawCountdown(); }
  else if (state === "race") drawHUD(sorted);
  else if (state === "finished") drawResults(sorted);
  if (paused && state === "race") {
    panel(W / 2 - 220, H / 2 - 110, 440, 220, 0.88);
    text("PAUSED", W / 2, H / 2 - 58, 42, "#fff", "center", 900);
    button("resume", W / 2 - 160, H / 2 - 22, 320, 50, "RESUME (P)", true, 19);
    button("quit", W / 2 - 160, H / 2 + 40, 320, 50, "QUIT TO MENU", false, 19);
  }
}

// ---------- flow ----------
function startRace() {
  resetRace(); state = "countdown"; countdownT = 3.2; lastCount = 4;
  const me = player(); cam.x = me.x; cam.y = me.y; cam.zoom = 1.04;
}
function toTitle() { resetRace(); state = "title"; const s = circuit.samples[0]; cam.x = s.x - 150; cam.y = s.y - 30; cam.zoom = 0.92; }

let lastTs = performance.now(), accumulator = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
  if (SHOT) { draw(); return; }
  if (state === "countdown") {
    countdownT -= dt;
    const n = Math.ceil(countdownT);
    if (n !== lastCount && n >= 1 && n <= 3) { lastCount = n; sound.count(false); }
    if (countdownT <= 0) { state = "race"; raceTime = 0; karts.forEach((k) => k.lapStart = 0); sound.count(true); showBanner("GO!", 1); }
  } else if (state === "race" && !paused) {
    accumulator += dt;
    while (accumulator >= 1 / 60) { stepRace(1 / 60); accumulator -= 1 / 60; if (state !== "race") break; }
  } else if (state === "finished") {
    particles = particles.filter((p) => (p.t += dt) < p.life);
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; }
  }
  const me = player();
  sound.setEngine(clamp(Math.abs(me.speed) / 480, 0, 1), state === "race" && !paused);
  draw();
}

// Screenshot staging: deterministic autopilot races, frozen at the good bit.
function stageShot() {
  if (SHOT === "grid") { toTitle(); draw(); return; }
  settings.track = 0; settings.laps = 3; settings.difficulty = 1;
  resetRace(); state = "race"; raceTime = 0;
  const simulate = (seconds) => { for (let i = 0; i < seconds * 60 && state === "race"; i++) stepRace(1 / 60, true); };
  if (SHOT === "cover") {
    simulate(21);
    const me = player(); me.boost = Math.max(me.boost, 1.4); me.item = "spark";
    showBanner("LAP 2 / 3 — TURBO!", 99);
  } else if (SHOT === "items") {
    simulate(24);
    const me = player(); me.shield = 8; me.item = "turbo";
    const ahead = karts.filter((k) => !k.isPlayer).sort((a, b) => Math.abs(a.progress - me.progress) - Math.abs(b.progress - me.progress));
    if (ahead[0]) slicks.push({ x: ahead[0].x - 60, y: ahead[0].y + 26, owner: me, age: 2 });
    if (ahead[1]) sparks.push({ x: me.x + 90, y: me.y - 70, target: ahead[1], owner: me, t: 0.4, angle: 0 });
    showBanner("SHIELD UP!", 99);
  } else if (SHOT === "finish") {
    simulate(220);
    if (state !== "finished") { const me = player(); me.finished = true; me.finishTime = raceTime; finishRace(); }
  }
  const me = player(); cam.x = me.x + me.vx * 0.2; cam.y = me.y + me.vy * 0.2; cam.zoom = 1.04;
  draw();
}

addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  sound.unlock();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === "KeyM") { sound.muted = !sound.muted; showBanner(sound.muted ? "MUTED" : "SOUND ON", 1); }
  if (state === "title" && (e.code === "Enter" || e.code === "Space")) startRace();
  else if (state === "race" && (e.code === "KeyP" || e.code === "Escape")) paused = !paused;
  else if ((state === "race" || state === "finished" || state === "countdown") && e.code === "KeyR") startRace();
  else if (state === "finished" && e.code === "Enter") startRace();
});
addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("pointerdown", (e) => {
  sound.unlock();
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width * W, y = (e.clientY - rect.top) / rect.height * H;
  for (const b of buttons) {
    if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
    if (b.id.startsWith("track")) { settings.track = Number(b.id.slice(5)); toTitle(); }
    else if (b.id.startsWith("laps")) settings.laps = Number(b.id.slice(4));
    else if (b.id.startsWith("diff")) settings.difficulty = Number(b.id.slice(4));
    else if (b.id === "start" || b.id === "again") startRace();
    else if (b.id === "menu" || b.id === "quit") toTitle();
    else if (b.id === "resume") paused = false;
    return;
  }
  if (state === "race" && x > W - 216 && y > H - 128) useItem(player());   // click the item slot
});

resetRace(); toTitle();
if (SHOT) stageShot();
requestAnimationFrame(loop);
