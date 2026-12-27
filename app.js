/*
 * Aqua Rush - a hyper-casual canal boat racer.
 * Vanilla JavaScript + Canvas 2D, no dependencies, no network calls.
 */
"use strict";

(function () {
  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const mod = (v, m) => ((v % m) + m) % m;
  const angTo = (a, b) => mod(b - a + Math.PI, TAU) - Math.PI;

  function mulberry32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ordinal(n) {
    const v = n % 100;
    if (v >= 11 && v <= 13) return n + "th";
    return n + (["th", "st", "nd", "rd"][n % 10] || "th");
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const whole = Math.floor(rest);
    const tenth = Math.floor((rest - whole) * 10);
    return m + ":" + String(whole).padStart(2, "0") + "." + tenth;
  }

  /* ------------------------------------------------------------------ */
  /* DOM                                                                 */
  /* ------------------------------------------------------------------ */
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const panel = document.getElementById("panel");
  const boostBtn = document.getElementById("boostBtn");
  const ui = {
    levelNum: document.getElementById("levelNum"),
    progressPct: document.getElementById("progressPct"),
    progressFill: document.getElementById("progressFill"),
    coinCount: document.getElementById("coinCount"),
    clock: document.getElementById("clock"),
    place: document.getElementById("place"),
    lapNum: document.getElementById("lapNum"),
    boostFill: document.getElementById("boostFill")
  };
  const boostTrack = ui.boostFill.parentElement;

  let W = window.innerWidth;
  let H = window.innerHeight;
  let DPR = 1;

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
  }

  /* ------------------------------------------------------------------ */
  /* small persistent storage (safe when storage is blocked)             */
  /* ------------------------------------------------------------------ */
  const store = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem("aquarush:" + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem("aquarush:" + key, JSON.stringify(value));
      } catch (e) {
        /* storage blocked: play on without saving */
      }
    }
  };

  /* ------------------------------------------------------------------ */
  /* sound: tiny WebAudio synth, unlocked on the first tap               */
  /* ------------------------------------------------------------------ */
  let actx = null;
  let muted = false;

  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!actx) actx = new AC();
      if (actx.state === "suspended") actx.resume();
    } catch (e) {
      actx = null;
    }
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (muted || !actx) return;
    try {
      const now = actx.currentTime;
      const osc = actx.createOscillator();
      const gain = actx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      gain.gain.setValueAtTime(vol || 0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(actx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    } catch (e) {
      /* audio is optional */
    }
  }

  const sfxDing = () => tone(880, 0.12, "triangle", 0.13, 1320);
  const sfxThud = () => tone(130, 0.16, "square", 0.09, 70);
  const sfxWhoosh = () => tone(440, 0.34, "sawtooth", 0.08, 95);
  const sfxFanfare = () => {
    tone(523, 0.16, "triangle", 0.11);
    window.setTimeout(() => tone(659, 0.16, "triangle", 0.11), 130);
    window.setTimeout(() => tone(784, 0.32, "triangle", 0.11), 260);
  };

  /* ------------------------------------------------------------------ */
  /* the canal: a closed Catmull-Rom loop, sampled into a polyline       */
  /* ------------------------------------------------------------------ */
  const CTRL = [
    [420, 1160], [520, 640], [940, 400], [1420, 520], [1760, 800],
    [2160, 640], [2540, 420], [2900, 720], [2740, 1180], [2320, 1380],
    [1840, 1280], [1420, 1520], [920, 1640], [600, 1480]
  ];
  const HALF_W = 128;
  const SUB = 24;

  function buildTrack(ctrl) {
    const pts = [];
    const n = ctrl.length;
    for (let i = 0; i < n; i++) {
      const p0 = ctrl[(i - 1 + n) % n];
      const p1 = ctrl[i];
      const p2 = ctrl[(i + 1) % n];
      const p3 = ctrl[(i + 2) % n];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        const t2 = t * t;
        const t3 = t2 * t;
        pts.push({
          x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
        });
      }
    }
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      a.s = total;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      a.dx = dx / len;
      a.dy = dy / len;
      a.nx = -a.dy;
      a.ny = a.dx;
      total += len;
    }
    return { pts, total };
  }

  const track = buildTrack(CTRL);
  const P = track.pts;
  const NP = P.length;
  const L = track.total;

  const trackPath = new Path2D();
  trackPath.moveTo(P[0].x, P[0].y);
  for (let i = 1; i < NP; i++) trackPath.lineTo(P[i].x, P[i].y);
  trackPath.closePath();

  const bounds = (function () {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < NP; i++) {
      minX = Math.min(minX, P[i].x);
      minY = Math.min(minY, P[i].y);
      maxX = Math.max(maxX, P[i].x);
      maxY = Math.max(maxY, P[i].y);
    }
    return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
  })();

  function sampleAt(s) {
    const q = mod(s, L);
    let lo = 0;
    let hi = NP - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (P[mid].s <= q) lo = mid; else hi = mid - 1;
    }
    const a = P[lo];
    const b = P[(lo + 1) % NP];
    const segLen = (lo + 1 < NP ? b.s - a.s : L - a.s) || 1;
    const t = (q - a.s) / segLen;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: Math.atan2(a.dy, a.dx),
      nx: a.nx,
      ny: a.ny,
      s: q
    };
  }

  function nearestIndex(x, y, start, win) {
    let best = 0;
    let bd = Infinity;
    if (start === null || start === undefined) {
      for (let i = 0; i < NP; i++) {
        const dx = x - P[i].x;
        const dy = y - P[i].y;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let k = -win; k <= win; k++) {
        const i = mod(start + k, NP);
        const dx = x - P[i].x;
        const dy = y - P[i].y;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  function arcAt(x, y, idx) {
    const a = P[idx];
    return a.s + (x - a.x) * a.dx + (y - a.y) * a.dy;
  }

  /* ------------------------------------------------------------------ */
  /* scenery outside the canal                                           */
  /* ------------------------------------------------------------------ */
  const decor = [];
  (function buildDecor() {
    const rng = mulberry32(20261227);
    let guard = 0;
    const minClear = HALF_W + 70;
    while (decor.length < 78 && guard++ < 5000) {
      const s = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const off = HALF_W + 92 + rng() * 230;
      const sp = sampleAt(s);
      const x = sp.x + sp.nx * off * side;
      const y = sp.y + sp.ny * off * side;
      let clear = true;
      for (let i = 0; i < NP; i += 3) {
        const dx = x - P[i].x;
        const dy = y - P[i].y;
        if (dx * dx + dy * dy < minClear * minClear) { clear = false; break; }
      }
      if (!clear) continue;
      let tooNear = false;
      for (const d of decor) {
        if ((d.x - x) * (d.x - x) + (d.y - y) * (d.y - y) < 72 * 72) { tooNear = true; break; }
      }
      if (tooNear) continue;
      decor.push({
        x,
        y,
        r: 15 + rng() * 20,
        kind: rng() < 0.7 ? "pad" : "rock",
        rot: rng() * TAU,
        phase: rng() * TAU
      });
    }
  })();

  /* ------------------------------------------------------------------ */
  /* race constants and state                                            */
  /* ------------------------------------------------------------------ */
  const LAPS = 2;
  const PLAYER_BASE = 330;
  const BOOST_MULT = 1.45;
  const TURN_RATE = 2.55;
  const WALL_LIMIT = HALF_W - 14;
  const PLAYER_PAL = { body: "#ff4fa3", trim: "#ffd6ea" };
  const RIVAL_PALS = [
    { body: "#ff9f1c", trim: "#ffe0b0" },
    { body: "#8b5cf6", trim: "#ded2ff" },
    { body: "#22c55e", trim: "#c9f7d8" },
    { body: "#ef4444", trim: "#ffd0d0" },
    { body: "#3b82f6", trim: "#cfe3ff" }
  ];

  let state = "menu"; // menu | countdown | race | finished | paused
  let level = Math.max(1, store.get("maxLevel", 1) | 0);
  let clock = 0;
  let countdown = 0;
  let goTimer = 0;
  let cdEl = null;
  let finishOrder = [];
  let player = null;
  let rivals = [];
  let coins = [];
  let pads = [];
  const particles = [];
  const cam = { x: 0, y: 0 };
  let shake = 0;
  let flash = 0;

  /* input */
  const keys = { left: false, right: false, boost: false };
  let pointerActive = false;
  let pointerId = null;
  let pointerSteer = 0;
  let touchBoost = false;

  const boostHeld = () => keys.boost || touchBoost;

  /* ------------------------------------------------------------------ */
  /* race setup                                                          */
  /* ------------------------------------------------------------------ */
  function buildCoins(lvl) {
    const rng = mulberry32(7331 + lvl * 977);
    const list = [];
    const count = 44;
    for (let k = 0; k < count; k++) {
      const s = (k + 0.7) * (L / count);
      const off = Math.sin(k * 1.7 + lvl) * 62 + (rng() - 0.5) * 24;
      list.push({ s, off, taken: false, phase: rng() * TAU });
    }
    return list;
  }

  function buildPads() {
    return [0.14, 0.3, 0.47, 0.62, 0.8].map((f, i) => ({
      s: f * L,
      off: i % 2 ? 44 : -44,
      cool: 0,
      phase: i * 1.3
    }));
  }

  function setupRace() {
    finishOrder = [];
    clock = 0;
    goTimer = 0;
    shake = 0;
    flash = 0;
    particles.length = 0;
    coins = buildCoins(level);
    pads = buildPads();

    const rivalCount = Math.min(3 + Math.floor((level - 1) / 2), 5);
    const pace = 0.9 + Math.min(level - 1, 8) * 0.018;

    rivals = [];
    for (let i = 0; i < rivalCount; i++) {
      const lane = (i % 2 === 0 ? 1 : -1) * (44 + (i % 3) * 20);
      const s0 = -(64 + i * 48);
      const sp = sampleAt(s0);
      rivals.push({
        isPlayer: false,
        sTotal: s0,
        lane,
        laneBase: lane,
        speed: 0,
        base: PLAYER_BASE * pace * (0.94 + (i % 3) * 0.03),
        phase: i * 1.7,
        x: sp.x + sp.nx * lane,
        y: sp.y + sp.ny * lane,
        angle: sp.angle,
        bob: i * 1.3,
        pal: RIVAL_PALS[i % RIVAL_PALS.length],
        wakeAcc: 0,
        finished: false,
        finishTime: 0
      });
    }

    const start = sampleAt(0);
    const px = start.x - start.nx * 44;
    const py = start.y - start.ny * 44;
    player = {
      isPlayer: true,
      x: px,
      y: py,
      angle: start.angle,
      speed: 0,
      steer: 0,
      idx: 0,
      sTotal: 0,
      prevArc: 0,
      lap: 1,
      boost: 100,
      boosting: false,
      coins: 0,
      bob: 0,
      pal: PLAYER_PAL,
      wakeAcc: 0,
      finished: false,
      finishTime: 0
    };
    player.idx = nearestIndex(player.x, player.y, null, 0);
    player.prevArc = arcAt(player.x, player.y, player.idx);

    cam.x = player.x + Math.cos(player.angle) * 120;
    cam.y = player.y + Math.sin(player.angle) * 120;
  }

  /* ------------------------------------------------------------------ */
  /* simulation                                                          */
  /* ------------------------------------------------------------------ */
  function updatePlayer(dt, t) {
    let steerTarget = 0;
    if (!player.finished) {
      if (keys.left) steerTarget -= 1;
      if (keys.right) steerTarget += 1;
      if (steerTarget === 0) steerTarget = pointerSteer;
    }

    const wantBoost = boostHeld() && !player.finished && player.boost > 1;
    player.boosting = wantBoost;
    if (wantBoost) {
      player.boost = Math.max(0, player.boost - 34 * dt);
    } else {
      player.boost = Math.min(100, player.boost + 5 * dt);
    }

    const targetSpeed = player.finished ? 0 : PLAYER_BASE * (player.boosting ? BOOST_MULT : 1);
    player.speed += (targetSpeed - player.speed) * Math.min(1, dt * 3.6);

    player.steer += (steerTarget - player.steer) * Math.min(1, dt * 11);
    const grip = clamp(player.speed / PLAYER_BASE, 0.35, 1.25);
    player.angle += player.steer * TURN_RATE * grip * dt;

    player.x += Math.cos(player.angle) * player.speed * dt;
    player.y += Math.sin(player.angle) * player.speed * dt;

    /* keep the boat inside the canal banks */
    player.idx = nearestIndex(player.x, player.y, player.idx, 26);
    const near = P[player.idx];
    const dx = player.x - near.x;
    const dy = player.y - near.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > WALL_LIMIT) {
      const ux = dx / d;
      const uy = dy / d;
      player.x = near.x + ux * WALL_LIMIT;
      player.y = near.y + uy * WALL_LIMIT;
      const before = player.speed;
      player.speed *= Math.max(0, 1 - 3.4 * dt);
      const sign = near.dx * Math.cos(player.angle) + near.dy * Math.sin(player.angle) >= 0 ? 1 : -1;
      const tangent = Math.atan2(near.dy * sign, near.dx * sign);
      player.angle += angTo(player.angle, tangent) * Math.min(1, dt * 3);
      if (before > 120) {
        shake = Math.min(shake + 5, 12);
        flash = Math.min(flash + 0.5, 1);
        splash(player.x, player.y, ux, uy);
        sfxThud();
      }
    }

    /* along-track progress, lap counting */
    const arc = arcAt(player.x, player.y, player.idx);
    let delta = arc - player.prevArc;
    if (delta < -L / 2) delta += L;
    if (delta > L / 2) delta -= L;
    player.sTotal += delta;
    player.prevArc = arc;
    player.lap = clamp(Math.floor(player.sTotal / L) + 1, 1, LAPS);

    /* coins */
    for (const c of coins) {
      if (c.taken) continue;
      const sp = sampleAt(c.s);
      const cx = sp.x + sp.nx * c.off;
      const cy = sp.y + sp.ny * c.off;
      const ddx = cx - player.x;
      const ddy = cy - player.y;
      if (ddx * ddx + ddy * ddy < 38 * 38) {
        c.taken = true;
        player.coins += 1;
        player.boost = Math.min(100, player.boost + 8);
        sparkle(cx, cy);
        sfxDing();
      }
    }

    /* boost pads */
    for (const p of pads) {
      const sp = sampleAt(p.s);
      const bx = sp.x + sp.nx * p.off;
      const by = sp.y + sp.ny * p.off;
      const ddx = bx - player.x;
      const ddy = by - player.y;
      if (p.cool <= 0 && ddx * ddx + ddy * ddy < 54 * 54) {
        p.cool = 4;
        player.boost = 100;
        player.speed = Math.max(player.speed, PLAYER_BASE * 1.5);
        shake = Math.min(shake + 3, 8);
        sfxWhoosh();
      }
    }

    emitWake(player, dt);

    /* finish */
    if (!player.finished && player.sTotal >= LAPS * L) {
      player.finished = true;
      player.finishTime = clock;
      finishOrder.push(player);
      finishRace();
    }
  }

  function updateRivals(dt, t) {
    const total = LAPS * L;
    for (const r of rivals) {
      if (r.finished) {
        r.speed += (r.base * 0.55 - r.speed) * Math.min(1, dt * 1.2);
      } else {
        const gap = player.sTotal - r.sTotal;
        const rubber = clamp(1 + gap * 0.00011, 0.93, 1.08);
        const wobble = 1 + Math.sin(t * 1.1 + r.phase) * 0.03;
        r.speed += (r.base * rubber * wobble - r.speed) * Math.min(1, dt * 1.2);
      }
      r.sTotal += r.speed * dt;

      const laneTarget = r.laneBase + Math.sin(t * 0.55 + r.phase) * 26;
      r.lane += (laneTarget - r.lane) * Math.min(1, dt * 1.4);
      const sp = sampleAt(r.sTotal);
      r.x = sp.x + sp.nx * r.lane;
      r.y = sp.y + sp.ny * r.lane;
      r.angle += angTo(r.angle, sp.angle + Math.cos(t * 0.55 + r.phase) * 0.12) * Math.min(1, dt * 6);

      if (!r.finished && r.sTotal >= total) {
        r.finished = true;
        r.finishTime = clock;
        finishOrder.push(r);
      }
      emitWake(r, dt);
    }
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = Math.max(0, 1 - 1.7 * dt);
      p.vx *= drag;
      p.vy *= drag;
    }
    for (const p of pads) p.cool = Math.max(0, p.cool - dt);
    shake = Math.max(0, shake - 34 * dt);
    flash = Math.max(0, flash - 2.6 * dt);
  }

  function updateCamera(dt) {
    const lookX = Math.cos(player.angle) * 130;
    const lookY = Math.sin(player.angle) * 130;
    const k = 1 - Math.exp(-dt * 6);
    cam.x += (player.x + lookX - cam.x) * k;
    cam.y += (player.y + lookY - cam.y) * k;
  }

  function emitWake(b, dt) {
    b.wakeAcc = (b.wakeAcc || 0) + dt * (10 + b.speed * 0.055);
    let guard = 0;
    while (b.wakeAcc > 1 && guard++ < 6) {
      b.wakeAcc -= 1;
      if (particles.length > 560) break;
      const c = Math.cos(b.angle);
      const s = Math.sin(b.angle);
      const lat = rand(-12, 12);
      const back = rand(18, 30);
      particles.push({
        x: b.x - c * back - s * lat,
        y: b.y - s * back + c * lat,
        vx: -c * rand(10, 45) - s * lat * 1.6,
        vy: -s * rand(10, 45) + c * lat * 1.6,
        life: rand(0.4, 0.85),
        max: 0.85,
        r: rand(5, 12),
        boost: b.boosting ? 1 : 0
      });
    }
  }

  function splash(x, y, ux, uy) {
    for (let i = 0; i < 9; i++) {
      if (particles.length > 580) break;
      particles.push({
        x,
        y,
        vx: rand(-60, 60) - ux * rand(20, 90),
        vy: rand(-60, 60) - uy * rand(20, 90),
        life: rand(0.3, 0.6),
        max: 0.6,
        r: rand(6, 13),
        boost: 0
      });
    }
  }

  function sparkle(x, y) {
    for (let i = 0; i < 6; i++) {
      if (particles.length > 580) break;
      particles.push({
        x,
        y,
        vx: rand(-70, 70),
        vy: rand(-70, 70),
        life: rand(0.25, 0.5),
        max: 0.5,
        r: rand(3, 7),
        boost: 2
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* finish handling                                                     */
  /* ------------------------------------------------------------------ */
  function finishRace() {
    const place = finishOrder.indexOf(player) + 1;
    const time = player.finishTime;
    const bestKey = "best-" + level;
    const prevBest = Number(store.get(bestKey, 0)) || 0;
    const isBest = !prevBest || time < prevBest;
    if (isBest) store.set(bestKey, Math.round(time * 100) / 100);

    let won = place === 1;
    if (won) store.set("maxLevel", Math.max(1, store.get("maxLevel", 1) | 0, level + 1));

    state = "finished";
    if (won) sfxFanfare(); else tone(320, 0.32, "triangle", 0.08, 170);

    const total = 1 + rivals.length;
    window.setTimeout(function () {
      if (state !== "finished") return;
      showResultPanel(place, total, time, isBest, prevBest);
    }, 650);
  }

  function showResultPanel(place, total, time, isBest, prevBest) {
    const won = place === 1;
    overlay.classList.remove("is-hidden", "is-clear");
    panel.innerHTML =
      '<p class="eyebrow">' + (won ? "Victory" : "Race over") + "</p>" +
      "<h2>" + (won ? "You took the lead!" : ordinal(place) + " place") + "</h2>" +
      '<div class="stats">' +
      '<div class="stat"><b>' + formatTime(time) + "</b><span>Your time</span></div>" +
      '<div class="stat"><b>' + player.coins + "</b><span>Coins</span></div>" +
      '<div class="stat"><b>' + ordinal(place) + " / " + total + "</b><span>Finish</span></div>" +
      '<div class="stat"><b>' + (isBest ? "New best" : formatTime(prevBest)) + "</b><span>Level best</span></div>" +
      "</div>" +
      (won
        ? '<button class="btn btn-primary" data-act="next">Next level</button>'
        : '<button class="btn btn-primary" data-act="retry">Try again</button>') +
      '<button class="btn btn-secondary" data-act="retry">' + (won ? "Race again" : "Restart level") + "</button>";
  }

  function showMenu() {
    state = "menu";
    overlay.classList.remove("is-hidden", "is-clear");
    panel.innerHTML =
      '<p class="eyebrow">Canal sprint</p>' +
      "<h1>Aqua Rush</h1>" +
      "<p>Steer your pink speedboat down the canal, collect coins, hit the boost pads and beat the pack over " + LAPS + " laps.</p>" +
      '<ul class="keys">' +
      "<li>A / D or arrows to steer</li>" +
      "<li>Drag on screen</li>" +
      "<li>Space to turbo</li>" +
      "<li>P to pause</li>" +
      "</ul>" +
      '<button class="btn btn-primary" data-act="start">Race</button>';
  }

  function beginCountdown() {
    state = "countdown";
    countdown = 3.25;
    clock = 0;
    goTimer = 0;
    keys.left = keys.right = keys.boost = false;
    touchBoost = false;
    pointerActive = false;
    pointerSteer = 0;
    overlay.classList.remove("is-hidden");
    overlay.classList.add("is-clear");
    panel.innerHTML = '<div class="countdown" id="cd" data-n="3">3</div>';
    cdEl = document.getElementById("cd");
  }

  function pause() {
    if (state !== "race") return;
    state = "paused";
    overlay.classList.remove("is-hidden", "is-clear");
    panel.innerHTML =
      '<p class="eyebrow">Paused</p>' +
      "<h2>Take a breather</h2>" +
      '<button class="btn btn-primary" data-act="resume">Resume</button>' +
      '<button class="btn btn-secondary" data-act="retry">Restart</button>';
  }

  function resume() {
    if (state !== "paused") return;
    state = "race";
    overlay.classList.add("is-hidden");
  }

  function togglePause() {
    if (state === "race") pause();
    else if (state === "paused") resume();
  }

  /* ------------------------------------------------------------------ */
  /* HUD                                                                 */
  /* ------------------------------------------------------------------ */
  const lastText = new WeakMap();
  function setText(el, text) {
    if (!el) return;
    if (lastText.get(el) === text) return;
    lastText.set(el, text);
    el.textContent = text;
  }

  function currentPlace() {
    const ranked = [player].concat(rivals).sort(function (a, b) {
      const fa = finishOrder.indexOf(a);
      const fb = finishOrder.indexOf(b);
      if (fa !== -1 || fb !== -1) {
        if (fa === -1) return 1;
        if (fb === -1) return -1;
        return fa - fb;
      }
      return b.sTotal - a.sTotal;
    });
    return ranked.indexOf(player) + 1;
  }

  function updateHUD() {
    const total = LAPS * L;
    const pct = clamp(Math.round((player.sTotal / total) * 100), 0, 100);
    setText(ui.progressPct, pct + "%");
    ui.progressFill.style.width = pct + "%";
    setText(ui.coinCount, String(player.coins));
    setText(ui.lapNum, String(player.lap));
    setText(ui.clock, formatTime(clock));
    setText(ui.levelNum, String(level));
    setText(ui.place, ordinal(currentPlace()) + " / " + (1 + rivals.length));

    const boostPct = clamp(player.boost, 0, 100);
    ui.boostFill.style.width = boostPct + "%";
    boostTrack.classList.toggle("low", boostPct < 12);
    boostBtn.classList.toggle("is-empty", boostPct < 12);
  }

  /* ------------------------------------------------------------------ */
  /* rendering                                                           */
  /* ------------------------------------------------------------------ */
  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function drawWater(t, x0, y0, x1, y1) {
    const step = 320;
    const sx = Math.floor((x0 - 200) / step) * step;
    const sy = Math.floor((y0 - 200) / step) * step;
    ctx.lineWidth = 3;
    for (let gx = sx; gx <= x1 + 200; gx += step) {
      for (let gy = sy; gy <= y1 + 200; gy += step) {
        const ph = t * 1.2 + gx * 0.013 + gy * 0.021;
        const cx = gx + Math.sin(ph * 0.7) * 34;
        const cy = gy + Math.cos(ph * 0.5) * 24;
        ctx.strokeStyle = "rgba(255,255,255,0.09)";
        ctx.beginPath();
        ctx.ellipse(cx, cy, 36 + Math.sin(ph) * 10, 13 + Math.cos(ph * 0.8) * 5, 0, 0, TAU);
        ctx.stroke();
      }
    }
  }

  function drawCanal(t) {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = HALF_W * 2 + 78;
    ctx.stroke(trackPath);

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = HALF_W * 2 + 42;
    ctx.stroke(trackPath);

    ctx.strokeStyle = "#e4fafb";
    ctx.lineWidth = HALF_W * 2 + 24;
    ctx.stroke(trackPath);

    ctx.strokeStyle = "#2fd3da";
    ctx.lineWidth = HALF_W * 2;
    ctx.stroke(trackPath);

    ctx.strokeStyle = "rgba(190,255,255,0.20)";
    ctx.lineWidth = HALF_W * 1.1;
    ctx.stroke(trackPath);

    /* flowing dashes down the middle */
    ctx.save();
    ctx.setLineDash([26, 70]);
    ctx.lineDashOffset = -t * 90;
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 7;
    ctx.stroke(trackPath);
    ctx.restore();
  }

  function drawFoam(t, x0, y0, x1, y1) {
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.beginPath();
    for (let i = 0; i < NP; i += 2) {
      const p = P[i];
      if (p.x < x0 - 200 || p.x > x1 + 200 || p.y < y0 - 200 || p.y > y1 + 200) continue;
      for (let side = -1; side <= 1; side += 2) {
        const wob = 4 + Math.sin(i * 0.9 + t * 2.2 + side) * 4;
        const r = 8 + Math.sin(i * 1.3 + t * 1.7 + side) * 4;
        const bx = p.x + p.nx * (HALF_W + 18 + wob) * side;
        const by = p.y + p.ny * (HALF_W + 18 + wob) * side;
        const rr = Math.max(3.5, r);
        ctx.moveTo(bx + rr, by);
        ctx.arc(bx, by, rr, 0, TAU);
      }
    }
    ctx.fill();
  }

  function drawStartLine() {
    const p = P[0];
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.dy, p.dx));
    const cols = 8;
    const rows = 2;
    const cell = (HALF_W * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let q = 0; q < cols; q++) {
        ctx.fillStyle = (r + q) % 2 ? "#0a3d4a" : "#ffffff";
        ctx.fillRect((-cell * rows) / 2 + r * cell, -HALF_W + q * cell, cell, cell);
      }
    }
    ctx.restore();
  }

  function drawDecor(t, x0, y0, x1, y1) {
    for (const d of decor) {
      if (d.x < x0 - 80 || d.x > x1 + 80 || d.y < y0 - 80 || d.y > y1 + 80) continue;
      ctx.save();
      ctx.translate(d.x, d.y);
      if (d.kind === "pad") {
        ctx.rotate(d.rot + Math.sin(t * 0.6 + d.phase) * 0.06);
        ctx.fillStyle = "rgba(6,60,72,0.22)";
        ctx.beginPath();
        ctx.ellipse(3, 6, d.r, d.r * 0.8, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#2f9e6b";
        ctx.beginPath();
        ctx.ellipse(0, 0, d.r, d.r * 0.8, 0, 0.36, TAU - 0.08);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.beginPath();
        ctx.ellipse(-d.r * 0.25, -d.r * 0.22, d.r * 0.46, d.r * 0.3, 0, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(6,60,72,0.22)";
        ctx.beginPath();
        ctx.ellipse(4, 7, d.r, d.r * 0.7, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#8fa6ad";
        ctx.beginPath();
        ctx.ellipse(0, 0, d.r, d.r * 0.76, d.rot, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#b9cbd0";
        ctx.beginPath();
        ctx.ellipse(-d.r * 0.22, -d.r * 0.2, d.r * 0.44, d.r * 0.3, d.rot, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawCoins(t) {
    for (const c of coins) {
      if (c.taken) continue;
      const sp = sampleAt(c.s);
      const cx = sp.x + sp.nx * c.off;
      const cy = sp.y + sp.ny * c.off + Math.sin(t * 3 + c.phase) * 4;
      const squash = Math.abs(Math.cos(t * 4 + c.phase));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = "rgba(4,60,72,0.16)";
      ctx.beginPath();
      ctx.ellipse(0, 17, 13, 5, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#e08b00";
      ctx.beginPath();
      ctx.ellipse(0, 0, 15 * squash + 3, 15, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath();
      ctx.ellipse(0, 0, 11.5 * squash + 2, 11.5, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#e08b00";
      ctx.beginPath();
      ctx.ellipse(0, 0, 5 * squash + 1, 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPads(t) {
    for (const p of pads) {
      const sp = sampleAt(p.s);
      const px = sp.x + sp.nx * p.off;
      const py = sp.y + sp.ny * p.off;
      const ready = p.cool <= 0;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(sp.angle);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 9;
      const pulse = ready ? 0.55 + 0.35 * Math.sin(t * 6 + p.phase) : 0.2;
      ctx.strokeStyle = "rgba(255,255,255," + pulse.toFixed(3) + ")";
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(-34 + k * 24, -24);
        ctx.lineTo(-16 + k * 24, 0);
        ctx.lineTo(-34 + k * 24, 24);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      const a = clamp(p.life / p.max, 0, 1);
      if (p.boost === 2) ctx.fillStyle = "rgba(255,232,120," + (a * 0.95).toFixed(3) + ")";
      else if (p.boost === 1) ctx.fillStyle = "rgba(255,214,120," + (a * 0.8).toFixed(3) + ")";
      else ctx.fillStyle = "rgba(255,255,255," + (a * 0.72).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, p.r * (0.5 + a * 0.6)), 0, TAU);
      ctx.fill();
    }
  }

  function drawBoat(b, t) {
    const bob = Math.sin(t * 7 + b.bob) * 0.03;
    const pal = b.pal;
    ctx.save();
    ctx.translate(b.x, b.y);

    ctx.fillStyle = "rgba(4,58,70,0.26)";
    ctx.beginPath();
    ctx.ellipse(0, 6, 28, 15, b.angle, 0, TAU);
    ctx.fill();

    ctx.rotate(b.angle);
    ctx.scale(1, 1 + bob);

    /* exhaust flame while boosting */
    if (b.boosting) {
      const flick = 24 + Math.sin(t * 40) * 8;
      ctx.fillStyle = "rgba(255,170,60,0.9)";
      ctx.beginPath();
      ctx.moveTo(-22, -7);
      ctx.lineTo(-22 - flick, 0);
      ctx.lineTo(-22, 7);
      ctx.closePath();
      ctx.fill();
    }

    /* hull */
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.quadraticCurveTo(22, -13, 6, -14);
    ctx.lineTo(-14, -12);
    ctx.quadraticCurveTo(-26, -8, -24, 0);
    ctx.quadraticCurveTo(-26, 8, -14, 12);
    ctx.lineTo(6, 14);
    ctx.quadraticCurveTo(22, 13, 30, 0);
    ctx.closePath();
    ctx.fillStyle = pal.body;
    ctx.fill();
    if (b.isPlayer) {
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    /* deck stripe */
    ctx.fillStyle = pal.trim;
    ctx.beginPath();
    ctx.ellipse(4, 0, 16, 6, 0, 0, TAU);
    ctx.fill();

    /* cockpit */
    ctx.fillStyle = "rgba(8,40,52,0.85)";
    ctx.beginPath();
    ctx.ellipse(-6, 0, 7, 7.5, 0, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  function drawMap() {
    const mw = 148;
    const mh = 118;
    const x = W - mw - 12;
    const y = Math.min(126, Math.max(84, H * 0.19));
    const s = Math.min((mw - 22) / bounds.w, (mh - 22) / bounds.h);
    const ox = x + (mw - bounds.w * s) / 2 - bounds.minX * s;
    const oy = y + (mh - bounds.h * s) / 2 - bounds.minY * s;

    roundRectPath(ctx, x, y, mw, mh, 16);
    ctx.fillStyle = "rgba(4,58,72,0.55)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(P[0].x * s + ox, P[0].y * s + oy);
    for (let i = 2; i < NP; i += 2) ctx.lineTo(P[i].x * s + ox, P[i].y * s + oy);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.strokeStyle = "rgba(47,211,218,0.95)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(P[0].x * s + ox, P[0].y * s + oy, 3.4, 0, TAU);
    ctx.fill();

    for (const r of rivals) {
      ctx.fillStyle = r.pal.body;
      ctx.beginPath();
      ctx.arc(r.x * s + ox, r.y * s + oy, 3.4, 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(player.x * s + ox, player.y * s + oy, 6.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#ff4fa3";
    ctx.beginPath();
    ctx.arc(player.x * s + ox, player.y * s + oy, 4.2, 0, TAU);
    ctx.fill();
  }

  function render(dt, t) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0f93ab");
    bg.addColorStop(1, "#0a6f87");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const baseScale = clamp(Math.max(W, H) / 1100, 0.42, 1.35);
    const speedZoom = 1 - 0.06 * clamp(player.speed / (PLAYER_BASE * BOOST_MULT), 0, 1);
    const sc = baseScale * speedZoom;
    const shx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    const shy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    const tx = W / 2 - cam.x * sc + shx;
    const ty = H / 2 - cam.y * sc + shy;

    const x0 = cam.x - W / (2 * sc);
    const x1 = cam.x + W / (2 * sc);
    const y0 = cam.y - H / (2 * sc);
    const y1 = cam.y + H / (2 * sc);

    ctx.setTransform(DPR * sc, 0, 0, DPR * sc, DPR * tx, DPR * ty);

    drawWater(t, x0, y0, x1, y1);
    drawCanal(t);
    drawDecor(t, x0, y0, x1, y1);
    drawStartLine();
    drawPads(t);
    drawCoins(t);
    drawFoam(t, x0, y0, x1, y1);
    drawParticles();

    const ordered = rivals.slice().sort(function (a, b) { return a.y - b.y; });
    for (const r of ordered) drawBoat(r, t);
    drawBoat(player, t);

    /* screen-space layer */
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawMap();
    if (flash > 0) {
      ctx.fillStyle = "rgba(255,255,255," + (flash * 0.2).toFixed(3) + ")";
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ------------------------------------------------------------------ */
  /* the frame loop                                                      */
  /* ------------------------------------------------------------------ */
  function tick(dt, t) {
    if (state === "countdown") {
      countdown -= dt;
      const n = Math.max(0, Math.ceil(countdown));
      if (cdEl && cdEl.dataset.n !== String(n)) {
        cdEl.dataset.n = String(n);
        cdEl.textContent = n > 0 ? String(n) : "GO!";
        cdEl.style.animation = "none";
        void cdEl.offsetWidth;
        cdEl.style.animation = "";
        tone(n > 0 ? 520 : 800, 0.14, "triangle", 0.1);
      }
      if (countdown <= 0) {
        state = "race";
        clock = 0;
        goTimer = 0.8;
      }
    } else if (state === "race") {
      clock += dt;
      if (goTimer > 0) {
        goTimer -= dt;
        if (goTimer <= 0) overlay.classList.add("is-hidden");
      }
      updatePlayer(dt, t);
      updateRivals(dt, t);
    } else if (state === "finished") {
      updatePlayer(dt, t);
      updateRivals(dt, t);
    }

    updateEffects(dt);
    updateCamera(dt);
    updateHUD();
  }

  let last = 0;
  function frame(now) {
    if (!last) last = now;
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    const t = now / 1000;

    tick(dt, t);
    render(dt, t);
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ */
  /* input                                                               */
  /* ------------------------------------------------------------------ */
  window.addEventListener("keydown", function (e) {
    const k = (e.key || "").toLowerCase();
    if (k === "arrowleft" || k === "a") { keys.left = true; e.preventDefault(); }
    else if (k === "arrowright" || k === "d") { keys.right = true; e.preventDefault(); }
    else if (k === " " || k === "arrowup" || k === "w") { keys.boost = true; e.preventDefault(); }
    else if (k === "p" || k === "escape") { togglePause(); }
    else if (k === "r") { if (state === "race" || state === "finished" || state === "paused") restart(); }
    else if (k === "m") { muted = !muted; }
    else if (k === "enter") {
      if (state === "menu" || (state === "finished" && !overlay.classList.contains("is-hidden"))) {
        const btn = panel.querySelector("[data-act]");
        if (btn) btn.click();
      }
    }
  });

  window.addEventListener("keyup", function (e) {
    const k = (e.key || "").toLowerCase();
    if (k === "arrowleft" || k === "a") keys.left = false;
    else if (k === "arrowright" || k === "d") keys.right = false;
    else if (k === " " || k === "arrowup" || k === "w") keys.boost = false;
  });

  canvas.addEventListener("pointerdown", function (e) {
    unlockAudio();
    if (state !== "race") return;
    pointerActive = true;
    pointerId = e.pointerId;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    pointerSteer = clamp((e.clientX - W / 2) / (Math.min(W, H) * 0.32), -1, 1);
  });

  canvas.addEventListener("pointermove", function (e) {
    if (!pointerActive || e.pointerId !== pointerId) return;
    pointerSteer = clamp((e.clientX - W / 2) / (Math.min(W, H) * 0.32), -1, 1);
  });

  function endPointer(e) {
    if (e.pointerId !== pointerId) return;
    pointerActive = false;
    pointerId = null;
    pointerSteer = 0;
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", endPointer);

  function setTouchBoost(on) {
    touchBoost = on;
    boostBtn.classList.toggle("is-down", on);
  }
  boostBtn.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    unlockAudio();
    setTouchBoost(true);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
    boostBtn.addEventListener(ev, function () { setTouchBoost(false); });
  });
  boostBtn.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  panel.addEventListener("click", function (e) {
    const btn = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!btn) return;
    unlockAudio();
    const act = btn.dataset.act;
    if (act === "start" || act === "retry") restart();
    else if (act === "next") {
      level += 1;
      store.set("maxLevel", Math.max(1, store.get("maxLevel", 1) | 0, level));
      restart();
    } else if (act === "resume") resume();
  });

  function restart() {
    setupRace();
    beginCountdown();
  }

  window.addEventListener("blur", function () {
    keys.left = keys.right = keys.boost = false;
    pointerActive = false;
    pointerSteer = 0;
    setTouchBoost(false);
    if (state === "race") pause();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden && state === "race") pause();
  });

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);

  /* ------------------------------------------------------------------ */
  /* public handle: handy for debugging and for automated smoke tests     */
  /* ------------------------------------------------------------------ */
  window.AquaRush = {
    getState: function () { return state; },
    getLevel: function () { return level; },
    getPlayer: function () { return player; },
    getRivals: function () { return rivals; },
    getTrack: function () { return { total: L, points: P }; },
    restart: restart
  };

  /* ------------------------------------------------------------------ */
  /* boot                                                                */
  /* ------------------------------------------------------------------ */
  resize();
  setupRace();
  showMenu();
  window.requestAnimationFrame(frame);
})();
