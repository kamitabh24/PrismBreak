import * as THREE from 'three';

export const BIOMES = [
  { id: 0, code: '01', name: 'GLACIER PEAK',    startT: 0.00, endT: 0.25, roadHalfW: 2.8, grip: 0.76, drag: 0.011, chatter: 0.55 },
  { id: 1, code: '02', name: 'CANYON HIGHWAY',  startT: 0.25, endT: 0.50, roadHalfW: 4.7, grip: 1.00, drag: 0.006, chatter: 0.16 },
  { id: 2, code: '03', name: 'MOUNTAIN TUNNEL', startT: 0.50, endT: 0.68, roadHalfW: 4.7, grip: 0.96, drag: 0.006, chatter: 0.14 },
  { id: 3, code: '04', name: 'ROOT SINGLETRACK',startT: 0.68, endT: 1.00, roadHalfW: 2.1, grip: 0.80, drag: 0.013, chatter: 0.92 },
];

export function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Deterministic lightweight 2D value noise for rugged organic cliff & forest banks
export function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z) {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    v += amp * (noise2D(x * freq, z * freq) * 2 - 1);
    freq *= 2.07;
    amp *= 0.48;
  }
  return v;
}

// ---------------------------------------------------------------------------
// ELEVATION PROFILE
// Control keys are [s metres along the line, grade] where grade = dy/ds:
//   negative = descending, positive = CLIMBING.
// The v2 line was one constant fall. The v5 profile keeps the same 4.2 km and
// the same 555 m total drop, but sculpts it: short punchy climbs (uphill
// pinches), rollers whose crests launch the bike, and steep drops right after
// every crest. Physics reads the real spline slope, so climbs genuinely bleed
// speed and crests genuinely kick the bike into the air.
// ---------------------------------------------------------------------------
export const TARGET_DROP = 555;

export const GRADE_KEYS = [
  // --- ZONE 1: GLACIER PEAK (0 - 1050 m) ---
  [0, -0.18], [130, -0.18],
  [142, 0.06], [178, 0.06], [188, -0.25], [236, -0.15],          // roller 1 + crest pop
  [248, -0.16], [258, 0.07], [300, 0.07], [310, -0.26],           // roller 2 + crest pop
  [360, -0.15], [430, -0.16],
  [442, 0.08], [510, 0.08], [520, -0.27],                         // UPHILL PINCH 1 (68 m climb) + launch crest
  [580, -0.16], [650, -0.15],
  [662, 0.05], [700, 0.05], [710, -0.24],                         // roller 3
  [760, -0.16], [850, -0.16],
  [862, 0.07], [922, 0.07], [932, -0.26],                         // UPHILL PINCH 2 (60 m climb) + launch crest
  [1000, -0.17], [1050, -0.18],
  // --- ZONE 2: CANYON HIGHWAY (1050 - 2100 m) ---
  [1130, -0.16], [1142, 0.05], [1180, 0.05], [1190, -0.25],       // crest pop
  [1260, -0.15], [1340, -0.16],
  [1352, 0.085], [1442, 0.085], [1452, -0.27],                    // THE WALL (90 m climb) + big launch
  [1530, -0.16], [1620, -0.17],
  [1632, 0.06], [1670, 0.06], [1680, -0.25],                      // crest pop
  [1760, -0.15], [1850, -0.16],
  [1862, 0.05], [1900, 0.05], [1910, -0.25],                      // crest pop
  [2000, -0.17], [2100, -0.16],
  // --- ZONE 3: MOUNTAIN TUNNEL (2100 - 2856 m): fast, gentle rollers only ---
  [2180, -0.13], [2250, -0.12], [2262, 0.02], [2300, 0.02], [2310, -0.14],
  [2420, -0.11], [2432, 0.025], [2470, 0.025], [2480, -0.135],
  [2620, -0.11], [2632, 0.02], [2670, 0.02], [2680, -0.13],
  [2760, -0.125], [2772, 0.015], [2800, 0.015], [2810, -0.135], [2856, -0.14],
  // --- ZONE 4: ROOT SINGLETRACK (2856 - 4200 m): punchy climbs, rollers, sprint finish ---
  [2960, -0.15], [2972, 0.08], [3020, 0.08], [3030, -0.26],       // punch climb 1 + launch
  [3100, -0.16], [3190, -0.17], [3202, 0.085], [3254, 0.085], [3264, -0.26],
  [3340, -0.16], [3430, -0.15],
  [3442, 0.09], [3522, 0.09], [3532, -0.27],                      // FOREST WALL (80 m climb) + launch
  [3610, -0.16], [3700, -0.17], [3712, 0.07], [3750, 0.07], [3760, -0.25],
  [3850, -0.16], [3940, -0.17], [3952, 0.05], [3990, 0.05], [4000, -0.25],
  [4080, -0.17], [4200, -0.20],
];

function gradeAt(s) {
  const K = GRADE_KEYS;
  if (s <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (s <= K[i][0]) {
      const [s0, g0] = K[i - 1];
      const [s1, g1] = K[i];
      return g0 + (g1 - g0) * ((s - s0) / (s1 - s0));
    }
  }
  return K[K.length - 1][1];
}

/**
 * Shared kicker surface profile: 0..1 along the ramp -> height in metres.
 * Physics (getKickerBump) and the world mesh builder both call this, so the
 * ramp you SEE is exactly the ramp you RIDE.
 */
export function kickerProfile(k, p) {
  if (p <= 0 || p >= 1) return 0;
  const lip = k.lip ?? 0.88;
  return p < lip
    ? Math.pow(p / lip, 1.55) * k.height
    : k.height * (1.0 - (p - lip) / (1.0 - lip));
}

/** Lateral half-width over which a kicker ramps down to the trail surface */
export const KICKER_HALF_W = 1.15;
export const KICKER_EDGE_W = 1.80;

export class DownhillTrack {
  constructor() {
    this.totalLength = 4200; // 4.2 km big map
    this.sampleCount = 1400; // every ~3.0 m
    // 19 ramps placed on descending ground (never on a climb, so a jump always
    // lands on the backside, not on the uphill). Bigger ramps pop harder (see
    // `pop` in physics.js).
    this.kickers = [
      // Zone 1 snow kickers
      { t: 0.019, len: 12, height: 1.10, style: 'snow' },
      { t: 0.080, len: 14, height: 1.45, style: 'snow' },
      { t: 0.132, len: 16, height: 1.75, style: 'snow', pop: 1.15 },
      { t: 0.173, len: 14, height: 1.45, style: 'snow' },
      { t: 0.230, len: 13, height: 1.20, style: 'snow' },
      // Zone 2 canyon timber ramps (wider road, bigger airs)
      { t: 0.288, len: 16, height: 1.70, style: 'wood' },
      { t: 0.355, len: 18, height: 2.10, style: 'wood', pop: 1.2 },
      { t: 0.401, len: 16, height: 1.80, style: 'wood' },
      { t: 0.455, len: 14, height: 1.50, style: 'wood' },
      // Zone 3 tunnel ramps lit by the sodium lamps
      { t: 0.550, len: 14, height: 1.40, style: 'wood' },
      { t: 0.590, len: 13, height: 1.30, style: 'wood' },
      // Zone 4 forest timber kickers
      { t: 0.680, len: 11, height: 1.20, style: 'wood' },
      { t: 0.722, len: 12, height: 1.50, style: 'wood' },
      { t: 0.745, len: 12, height: 1.60, style: 'wood' },
      { t: 0.790, len: 12, height: 1.55, style: 'wood' },
      { t: 0.845, len: 12, height: 1.60, style: 'wood', pop: 1.1 },
      { t: 0.900, len: 12, height: 1.50, style: 'wood' },
      { t: 0.955, len: 12, height: 1.35, style: 'wood' },
      { t: 0.975, len: 11, height: 1.20, style: 'wood' },
    ];

    this._buildSpline();
    this._bakeSamples();
  }

  _buildSpline() {
    // Sculpt a dramatic 4.2 km mountain pass: same horizontal S-bends as v2
    // (snow sweep, canyon switchbacks, tunnel arc, forest flow), but the
    // vertical line now climbs, rolls and launches instead of falling flat.
    const pts = [];
    const N = 420;            // one control point every 10 m
    const HSTEP = 10.0;
    let x = 0;
    let y = 580;
    let z = 0;
    let heading = 0; // radians (0 = -Z)

    for (let i = 0; i <= N; i++) {
      pts.push(new THREE.Vector3(x, y, z));
      const t = (i + 0.5) / N;

      // Zone-specific curvature (per metre) so curves look exciting & readable in GoPro POV
      let curv = 0; // rad per 50 m (same numbers as the v2 generator)
      if (t < 0.25) {
        // Glacier Peak: steep open ridge S-bends
        curv = Math.sin(t * Math.PI * 10.5) * 0.17 + Math.cos(t * Math.PI * 5.0) * 0.06;
      } else if (t < 0.50) {
        // Canyon Highway: fast wide sweeping mountain pass turns
        curv = Math.sin((t - 0.25) * Math.PI * 9.0 + 0.4) * 0.21;
      } else if (t < 0.68) {
        // Mountain Tunnel: gentle dramatic arc so you see curved concrete ribs + exit light ahead
        const u = (t - 0.50) / 0.18;
        curv = Math.sin(u * Math.PI) * 0.075;
      } else {
        // Root Singletrack: flowy winding forest singletrack
        const u = (t - 0.68) / 0.32;
        curv = Math.sin(u * Math.PI * 13.0) * 0.23 + Math.sin(u * Math.PI * 6.0) * 0.08;
      }

      heading += (curv / 50.0) * HSTEP;
      x += Math.sin(heading) * HSTEP;
      z -= Math.cos(heading) * HSTEP;
      // Vertical: integrate the authored grade profile
      y += gradeAt(i * HSTEP + HSTEP * 0.5) * HSTEP;
    }

    // Normalise the profile to the exact total drop (a linear tilt, so every
    // climb, roller and crest keeps its authored shape).
    const rawDrop = pts[0].y - pts[N].y;
    const tilt = rawDrop - TARGET_DROP;
    for (let i = 0; i <= N; i++) pts[i].y += tilt * (i / N);

    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();
  }

  _bakeSamples() {
    const N = this.sampleCount;
    const up = new THREE.Vector3(0, 1, 0);
    this.samples = new Array(N + 1);

    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();
      // World-up stable right vector (zero Frenet twist flips!)
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

      // Estimate curvature for road banking & chevron placement
      const tPrev = Math.max(0, t - 0.0025);
      const tNext = Math.min(1, t + 0.0025);
      const tanPrev = this.curve.getTangentAt(tPrev);
      const tanNext = this.curve.getTangentAt(tNext);
      const dTan = tanNext.clone().sub(tanPrev);
      const curvature = dTan.dot(right) / Math.max(0.0001, (tNext - tPrev) * this.totalLength);

      const halfW = this.getRoadHalfWidth(t);
      const bank = THREE.MathUtils.clamp(-curvature * 8.5, -0.14, 0.14);

      this.samples[i] = {
        i,
        t,
        s: t * this.totalLength,
        pos,
        tangent,
        right,
        normal,
        curvature,
        bank,
        halfW,
      };
    }
  }

  getBiomeAt(t) {
    if (t < 0.25) return BIOMES[0];
    if (t < 0.50) return BIOMES[1];
    if (t < 0.68) return BIOMES[2];
    return BIOMES[3];
  }

  getBiomeWeights(t) {
    const w0 = 1.0 - smoothstep(0.235, 0.265, t);
    const w1 = smoothstep(0.235, 0.265, t) * (1.0 - smoothstep(0.492, 0.504, t));
    const w2 = smoothstep(0.492, 0.504, t) * (1.0 - smoothstep(0.676, 0.688, t));
    const w3 = smoothstep(0.676, 0.688, t);
    const sum = w0 + w1 + w2 + w3 || 1;
    return [w0 / sum, w1 / sum, w2 / sum, w3 / sum];
  }

  getRoadHalfWidth(t) {
    const [w0, w1, w2, w3] = this.getBiomeWeights(t);
    return w0 * 2.85 + w1 * 4.7 + w2 * 4.7 + w3 * 2.05;
  }

  sampleAtS(s) {
    const clamped = Math.max(0, Math.min(this.totalLength, s));
    const f = (clamped / this.totalLength) * this.sampleCount;
    const i0 = Math.min(this.sampleCount - 1, Math.floor(f));
    const i1 = i0 + 1;
    const a = f - i0;
    const s0 = this.samples[i0];
    const s1 = this.samples[i1];

    const pos = s0.pos.clone().lerp(s1.pos, a);
    const tangent = s0.tangent.clone().lerp(s1.tangent, a).normalize();
    const right = s0.right.clone().lerp(s1.right, a).normalize();
    const normal = s0.normal.clone().lerp(s1.normal, a).normalize();

    return {
      t: clamped / this.totalLength,
      s: clamped,
      pos,
      tangent,
      right,
      normal,
      curvature: THREE.MathUtils.lerp(s0.curvature, s1.curvature, a),
      bank: THREE.MathUtils.lerp(s0.bank, s1.bank, a),
      halfW: THREE.MathUtils.lerp(s0.halfW, s1.halfW, a),
    };
  }

  /**
   * Kicker ramp elevation bump along track centerline.
   * Shape comes from the shared kickerProfile() so the mesh matches the physics.
   */
  getKickerBump(s, u) {
    const au = Math.abs(u);
    if (au >= KICKER_EDGE_W) return { height: 0, slope: 0, kicker: null, progress: 0 };
    for (const k of this.kickers) {
      const ks = k.t * this.totalLength;
      const ds = s - ks;
      if (ds >= 0 && ds <= k.len) {
        const p = ds / k.len;
        const lip = k.lip ?? 0.88;
        const h = kickerProfile(k, p);
        const latMask = 1.0 - smoothstep(KICKER_HALF_W, KICKER_EDGE_W, au);
        return {
          height: h * latMask,
          slope: p < lip ? (k.height / (k.len * lip)) * 1.4 : 0,
          kicker: k,
          progress: p,
        };
      }
    }
    return { height: 0, slope: 0, kicker: null, progress: 0 };
  }

  /**
   * UNIFIED CROSS-SECTION ELEVATION OFFSET relative to spline centerline pos.y!
   * Guarantees road edge (|u| == halfW) matches left/right terrain seam EXACTLY (ZERO GAPS!).
   */
  getProfileHeightOffset(sample, u) {
    const t = sample.t;
    const hw = sample.halfW;
    const [w0, w1, w2, w3] = this.getBiomeWeights(t);
    const wx = sample.pos.x + sample.right.x * u;
    const wz = sample.pos.z + sample.right.z * u;

    // Slight banking across road width
    const roadU = THREE.MathUtils.clamp(u, -hw, hw);
    let y = roadU * sample.bank;

    // Zone 4 Singletrack U-shaped carved trough inside the trail
    if (w3 > 0.001 && Math.abs(u) <= hw) {
      const normU = Math.abs(u) / hw;
      const trough = -0.24 * (1.0 - normU * normU);
      y += w3 * trough;
    }

    if (Math.abs(u) <= hw) {
      return y;
    }

    const side = Math.sign(u); // -1 = left, +1 = right
    const d = Math.abs(u) - hw; // distance beyond road edge (>= 0, 0 at exact seam!)

    // Multi-frequency organic rock/hillside noise (vanishes smoothly at d=0 so seam is watertight!)
    const seamBlend = smoothstep(0.0, 2.2, d);
    const nLarge = fbm2D(wx * 0.022, wz * 0.022);
    const nMed   = fbm2D(wx * 0.068 + 19.3, wz * 0.068 - 7.1);
    const nFine  = fbm2D(wx * 0.16, wz * 0.16);

    // --- ZONE 1: GLACIER PEAK ---
    // Left = steep jagged snow-dusted granite cliff rising up; Right = snowy snowbank lip then open alpine valley drop
    let h0 = 0;
    if (side < 0) {
      // Steep terraced cliff wall rising cleanly from trail edge
      const cliffRise = Math.pow(d, 1.14) * 0.92 + Math.min(d, 22) * 0.35;
      const ledges = Math.sin(d * 0.32 + nLarge * 3.5) * 1.4 * seamBlend;
      h0 = cliffRise + ledges + (nLarge * 5.5 + nMed * 2.1 + nFine * 0.65) * seamBlend;
    } else {
      // Small drifted snowbank berm near trail edge, then natural snowy alpine drop into valley
      const snowBerm = Math.exp(-Math.pow((d - 1.6) / 1.5, 2)) * 0.72 * smoothstep(0, 0.8, d);
      const drop = -Math.pow(Math.max(0, d - 1.2), 1.08) * 0.42;
      h0 = snowBerm + drop + (nLarge * 3.2 + nMed * 1.2) * seamBlend;
    }

    // --- ZONE 2: CANYON HIGHWAY ---
    // Left = towering stepped granite canyon cliff; Right = flat gravel verge (2.4m) then steep pine-covered gorge drop
    let h1 = 0;
    if (side < 0) {
      const ditch = -0.18 * Math.exp(-Math.pow((d - 0.9) / 0.8, 2)) * smoothstep(0, 0.4, d);
      const dWall = Math.max(0, d - 1.1);
      const wall = Math.pow(dWall, 1.18) * 1.08 + Math.min(dWall, 28) * 0.42;
      const strata = Math.sin(dWall * 0.4 + nLarge * 4.0) * 1.65 * smoothstep(0, 3.0, dWall);
      h1 = ditch + wall + strata + (nLarge * 5.2 + nMed * 2.2 + nFine * 0.7) * smoothstep(0, 2.5, dWall);
    } else {
      const dDrop = Math.max(0, d - 2.1);
      const verge = -0.05 * Math.min(d, 2.1);
      const gorge = -Math.pow(dDrop, 1.12) * 0.68;
      h1 = verge + gorge + (nLarge * 4.2 + nMed * 1.6) * smoothstep(0, 3.5, dDrop);
    }

    // --- ZONE 3: MOUNTAIN TUNNEL ---
    // Outside terrain rises high over the tunnel roof so mountain mass buries the concrete tube naturally!
    let h2 = 0;
    {
      const dOut = Math.max(0, d - 0.6);
      h2 = Math.pow(dOut, 1.16) * 0.95 + Math.min(dOut, 30) * 0.55 + (nLarge * 5.0 + nMed * 2.0) * seamBlend;
    }

    // --- ZONE 4: ROOT SINGLETRACK ---
    // BOTH Left & Right rise gently and solidly into grounded mossy rolling forest banks!
    let h3 = 0;
    {
      // Grounded mossy earthen berm right beside the carved trail, rolling hills outward
      const bankRise = Math.min(d, 14) * 0.36 + Math.pow(Math.max(0, d - 8), 1.04) * 0.24;
      const mounds = (nLarge * 3.8 + nMed * 1.45 + nFine * 0.45) * seamBlend;
      // Keep right side slightly lower in spots so distant misty trees layer nicely
      const asym = side < 0 ? 1.15 : 0.85;
      h3 = Math.max(0.05 * smoothstep(0, 1.5, d), bankRise * asym + mounds);
    }

    return y + w0 * h0 + w1 * h1 + w2 * h2 + w3 * h3;
  }

  getWorldPoint(sample, u) {
    const hOff = this.getProfileHeightOffset(sample, u);
    return new THREE.Vector3(
      sample.pos.x + sample.right.x * u,
      sample.pos.y + hOff,
      sample.pos.z + sample.right.z * u
    );
  }
}
