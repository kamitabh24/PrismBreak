import * as THREE from 'three';

/**
 * APEX DESCENT — first-person cockpit viewmodel.
 *
 * The old flat PNG that slid around the screen is gone. This is a real 3D bike
 * front end attached to the camera, so every input has a physical consequence:
 *
 *   steering   -> the bar, grips, levers, hands, fork and front wheel rotate
 *                 around the 66° head-tube axis (and the arms re-solve with IK)
 *   braking    -> the brake lever blades squeeze toward the grips, the fork dives
 *   bunny hop  -> the whole front end drops away from the eye and pitches
 *   air control-> W/S in the air pitches the bike nose-down / nose-up
 *   landing    -> fork compresses, front end dips and springs back
 *   chatter    -> micro-vibration on the bar that the eye absorbs more than the bike
 *   speed      -> the front wheel spins at the true rolling rate for its radius
 *
 * Everything is built procedurally from primitives and lit by the same sun,
 * hemisphere light, PMREM sky environment and tunnel sodium lamps as the world,
 * so the cockpit sits inside the same lighting as the trail.
 */

const D2R = Math.PI / 180;
const _up = new THREE.Vector3(0, 1, 0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _v6 = new THREE.Vector3();
const _v7 = new THREE.Vector3();
const _v8 = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _q1 = new THREE.Quaternion();

// ---------------------------------------------------------------------------
// Procedural micro-surface map (soft speckle) -> roughness variation on rubber,
// fabric, carbon and paint. Cheap, no external texture needed.
function makeSpeckleTexture(size = 256, seed = 7, base = 176) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, size, size);
  let s = seed * 16807 % 2147483647;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 1600; i++) {
    const x = rnd() * size, y = rnd() * size;
    const r = 1 + rnd() * rnd() * 26;
    const v = Math.floor(96 + rnd() * 150);
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${v},${v},${v},${0.22 + rnd() * 0.42})`);
    grd.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}


// Procedural 3K carbon fiber twill weave (bump + roughness variation on handlebar)
function makeCarbonTwillTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const ix = (x / cell) | 0, iy = (y / cell) | 0;
      const warp = ((ix + iy) % 4) < 2;
      const grad = warp
        ? g.createLinearGradient(x, y, x + cell, y)
        : g.createLinearGradient(x, y, x, y + cell);
      grad.addColorStop(0.0, warp ? '#2e3338' : '#1b1e22');
      grad.addColorStop(0.5, warp ? '#6b727a' : '#4a5058');
      grad.addColorStop(1.0, warp ? '#2a2e33' : '#17191c');
      g.fillStyle = grad;
      g.fillRect(x, y, cell, cell);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 18);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// Procedural diamond knurl bump map for MTB lock-on rubber grips
function makeDiamondKnurlTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#383838';
  g.fillRect(0, 0, size, size);
  const step = 16;
  g.fillStyle = '#dcdcdc';
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      g.beginPath();
      g.moveTo(x + step * 0.5, y + 2);
      g.lineTo(x + step - 2, y + step * 0.5);
      g.lineTo(x + step * 0.5, y + step - 2);
      g.lineTo(x + 2, y + step * 0.5);
      g.closePath();
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 4);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// Procedural ripstop outdoor jersey/jacket grid weave (orange sleeves & gloves)
function makeRipstopTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#a8a8a8';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#d4d4d4';
  for (let i = 0; i < size; i += 16) {
    g.fillRect(i, 0, 2, size);
    g.fillRect(0, i, size, 2);
  }
  g.fillStyle = 'rgba(70,70,70,0.22)';
  for (let i = 0; i < size; i += 4) {
    g.fillRect(i, 0, 1, size);
    g.fillRect(0, i, size, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// Radial brushed steel brake rotor sheen + cooling slot pattern
function makeRotorTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2, cy = size / 2;
  g.fillStyle = '#b0b5ba';
  g.fillRect(0, 0, size, size);
  for (let r = 20; r < size * 0.48; r += 2) {
    const v = 135 + Math.round(Math.sin(r * 0.7) * 35);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  // Subtle dark drilled cooling holes along braking track
  g.fillStyle = '#25282c';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rx = cx + Math.cos(a) * size * 0.36;
    const ry = cy + Math.sin(a) * size * 0.36;
    g.beginPath();
    g.arc(rx, ry, 5, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}


// Subtle trail-dust & mud micro-spatter albedo texture so frame & sleeves look ridden, not sterile CG
function makeWeatheredColorTexture(baseHex, speckHex, size = 128, seed = 41) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = baseHex;
  g.fillRect(0, 0, size, size);
  let s = seed * 16807 % 2147483647;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // Soft fabric / painted surface tonal mottling
  for (let i = 0; i < 240; i++) {
    const x = rnd() * size, y = rnd() * size, r = 2 + rnd() * 14;
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Fine trail-mud spatter flecks
  for (let i = 0; i < 160; i++) {
    const x = rnd() * size, y = rnd() * size, r = 0.6 + rnd() * 2.2;
    g.fillStyle = speckHex;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}


// High-detail stitched Enduro MTB jacket sleeve texture (waterproof seam + dark forearm guard + mud flecks)
function makeEnduroSleeveTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  // Rich terracotta-orange Gore-Tex base
  g.fillStyle = '#cf5719';
  g.fillRect(0, 0, size, size);
  let s = 3191;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // Ripstop grid weave
  g.strokeStyle = 'rgba(255,215,180,0.06)';
  g.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, size); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(size, i); g.stroke();
  }
  // Dark charcoal ballistic-nylon forearm reinforcement panel
  g.fillStyle = '#20242a';
  g.fillRect(0, size * 0.62, size, size * 0.24);
  // Crisp reflective piping stripe along seam border
  g.fillStyle = 'rgba(235,244,252,0.55)';
  g.fillRect(0, size * 0.61, size, 3);
  // Stitched seam line
  g.strokeStyle = 'rgba(18,14,12,0.55)';
  g.setLineDash([4, 3]);
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, size * 0.32); g.lineTo(size, size * 0.32); g.stroke();
  g.setLineDash([]);
  // Subtle organic trail-mud spatter flecks
  for (let i = 0; i < 190; i++) {
    const x = rnd() * size, y = rnd() * size, r = 0.7 + rnd() * 2.4;
    g.fillStyle = rnd() > 0.35 ? 'rgba(42,32,24,0.22)' : 'rgba(255,230,200,0.05)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// High-detail armored MTB racing glove texture (hex carbon mesh + stitched panels + subtle piping)
function makeArmoredGloveTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1f25';
  g.fillRect(0, 0, size, size);
  // Breathable hex-mesh weave pattern
  g.strokeStyle = 'rgba(120,136,154,0.14)';
  g.lineWidth = 1;
  for (let y = 0; y < size; y += 10) {
    for (let x = 0; x < size; x += 12) {
      const ox = (Math.floor(y / 10) % 2) * 6;
      g.strokeRect(x + ox, y, 8, 6);
    }
  }
  // Subtle stitched technical seam lines + dark leather grip reinforcement
  g.fillStyle = 'rgba(10,12,15,0.45)';
  g.fillRect(0, size * 0.45, size, size * 0.14);
  g.strokeStyle = 'rgba(220,232,244,0.24)';
  g.setLineDash([4, 4]);
  g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(0, size * 0.45); g.lineTo(size, size * 0.45); g.stroke();
  g.beginPath(); g.moveTo(0, size * 0.59); g.lineTo(size, size * 0.59); g.stroke();
  g.setLineDash([]);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}


// Soft axial + radial volumetric mist beam texture so headlight scatter has zero sharp cone edges
function makeHeadlightBeamTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, size);
  grd.addColorStop(0.00, 'rgba(225,242,255,0.0)');
  grd.addColorStop(0.18, 'rgba(225,242,255,0.22)');
  grd.addColorStop(0.65, 'rgba(235,246,255,0.52)');
  grd.addColorStop(0.92, 'rgba(255,255,255,0.68)');
  grd.addColorStop(1.00, 'rgba(255,255,255,0.0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function cloneTex(tex, rx, ry) {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------------
// Swept tube with a variable radius along a Catmull-Rom centreline (handlebar).
function sweptTube(points, radiusAt, tubularSegments = 72, radialSegments = 14) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = radiusAt(t);
    for (let j = 0; j <= radialSegments; j++) {
      const a = (j / radialSegments) * Math.PI * 2;
      const cx = Math.cos(a), sy = Math.sin(a);
      const nx = cx * N.x + sy * B.x;
      const ny = cx * N.y + sy * B.y;
      const nz = cx * N.z + sy * B.z;
      pos.push(P.x + nx * r, P.y + ny * r, P.z + nz * r);
      nor.push(nx, ny, nz);
      uv.push(j / radialSegments, t * 8);
    }
  }
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = (i + 1) * (radialSegments + 1) + j;
      const c = (i + 1) * (radialSegments + 1) + j + 1;
      const d = i * (radialSegments + 1) + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// Unit-length limb mesh (r1 at +Y top, r0 at -Y bottom) that can be stretched
// between two points without changing its girth.
function unitCylinder(rTop, rBottom, seg = 14) {
  return new THREE.CylinderGeometry(rTop, rBottom, 1, seg, 1, false);
}

function placeLimb(mesh, a, b) {
  _v1.subVectors(a, b);
  const len = Math.max(1e-4, _v1.length());
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  _q1.setFromUnitVectors(_up, _v1.multiplyScalar(1 / len));
  mesh.quaternion.copy(_q1);
  mesh.scale.set(1, len, 1);
}

// Two-bone IK: shoulder S, wrist W, bone lengths L1/L2, pole hint P.
// Writes the elbow position into `outElbow`, returns the clamped wrist target.
function solveTwoBone(S, W, L1, L2, pole, outElbow, outTarget) {
  _v2.subVectors(W, S);
  let d = _v2.length();
  const maxD = L1 + L2 - 0.004;
  const minD = Math.abs(L1 - L2) + 0.02;
  if (d < 1e-5) { _v2.set(0, 0, -1); d = 1e-5; }
  const dir = _v3.copy(_v2).multiplyScalar(1 / d);
  const dc = THREE.MathUtils.clamp(d, minD, maxD);
  const cosA = THREE.MathUtils.clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // bend direction = pole projected on the plane perpendicular to (W - S)
  _v4.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (_v4.lengthSq() < 1e-6) _v4.set(0, -1, 0).addScaledVector(dir, dir.y);
  _v4.normalize();
  outElbow.copy(S).addScaledVector(dir, L1 * cosA).addScaledVector(_v4, L1 * sinA);
  return outTarget.copy(S).addScaledVector(dir, dc);
}

export class GoProCockpit {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.time = 0;
    this.smoothFov = 82;
    this.smoothRoll = 0;

    // animation state
    this.steerAngle = 0;
    this.brakeSmooth = 0;
    this.odo = 0;
    this.pitchSpring = 0;
    this.pitchSpringV = 0;
    this.prevGrounded = true;
    this.prevLandingDip = 0;
    this.landKick = 0;
    this.headlightOverride = null; // null = auto (tunnel+forest), true = on, false = off
    this.headlightLevel = 0;
    this.headlightOn = false;
    this._gpsTimer = 0;
    this._gpsLastKey = '';
    this.oRingPeak = 0;
    this.forkPos = 0;
    this.forkVel = 0;
    this.prevDipImp = 0;
    this.cameraMode = 'chest'; // 'chest' | 'helmet'
    this.camModeBlend = 0;
    this.smoothApex = 0;
    this.boostSmooth = 0;

    this._buildMaterials();
    this._buildRig();
  }

  // -------------------------------------------------------------------------
  _buildMaterials() {
    const speckle = makeSpeckleTexture(256, 7, 176);
    const speckleFine = cloneTex(speckle, 6, 6);
    const speckleCloth = cloneTex(speckle, 3, 3);
    const speckleKnurl = cloneTex(speckle, 2, 10);
    const carbonTwill = makeCarbonTwillTexture(128);
    const diamondKnurl = makeDiamondKnurlTexture(128);
    const ripstop = makeRipstopTexture(128);
    const rotorTex = makeRotorTexture(256);
    const frameAlbedo = makeWeatheredColorTexture('#1a95a3', 'rgba(54,44,34,0.22)', 128, 41);
    const sleeveAlbedo = makeEnduroSleeveTexture(256);
    const gloveAlbedo = makeArmoredGloveTexture(256);

    const M = {};
    M.carbon = new THREE.MeshPhysicalMaterial({
      color: 0x13161a, metalness: 0.46, roughness: 0.42,
      bumpMap: carbonTwill, bumpScale: 0.0022,
      roughnessMap: carbonTwill, clearcoat: 0.82, clearcoatRoughness: 0.19,
    });
    M.alloy = new THREE.MeshStandardMaterial({
      color: 0xb9c0c7, metalness: 1.0, roughness: 0.32, roughnessMap: speckleFine,
    });
    M.alloyDark = new THREE.MeshStandardMaterial({
      color: 0x1c2025, metalness: 0.82, roughness: 0.36, roughnessMap: speckleFine,
    });
    M.orangeAno = new THREE.MeshStandardMaterial({
      color: 0xd94f14, metalness: 0.85, roughness: 0.34, roughnessMap: speckleFine,
    });
    M.grip = new THREE.MeshStandardMaterial({
      color: 0x121416, metalness: 0.0, roughness: 0.92, bumpMap: diamondKnurl, bumpScale: 0.0030, roughnessMap: speckleKnurl,
    });
    M.frame = new THREE.MeshPhysicalMaterial({
      map: frameAlbedo, color: 0xffffff, metalness: 0.35, roughness: 0.34,
      clearcoat: 0.92, clearcoatRoughness: 0.12, roughnessMap: speckleFine,
    });
    M.chrome = new THREE.MeshPhysicalMaterial({
      color: 0xc29348, metalness: 0.92, roughness: 0.17, clearcoat: 0.65, clearcoatRoughness: 0.12,
    });
    M.blueAno = new THREE.MeshStandardMaterial({
      color: 0x1680d8, metalness: 0.88, roughness: 0.28,
    });
    M.cable = new THREE.MeshStandardMaterial({
      color: 0x131518, metalness: 0.12, roughness: 0.48,
    });
    M.forkDark = new THREE.MeshStandardMaterial({
      color: 0x191b1e, metalness: 0.55, roughness: 0.44, roughnessMap: speckleFine,
    });
    M.tire = new THREE.MeshStandardMaterial({
      color: 0x0f1011, metalness: 0.0, roughness: 0.97, roughnessMap: speckleCloth,
    });
    M.rim = new THREE.MeshStandardMaterial({
      color: 0x15171a, metalness: 0.85, roughness: 0.36, roughnessMap: speckleFine,
    });
    M.rotor = new THREE.MeshStandardMaterial({
      color: 0xaab0b6, metalness: 1.0, roughness: 0.26, bumpMap: rotorTex, bumpScale: 0.002, roughnessMap: rotorTex,
    });
    M.gloveFab = new THREE.MeshStandardMaterial({
      map: gloveAlbedo, color: 0xffffff, metalness: 0.04, roughness: 0.90, bumpMap: ripstop, bumpScale: 0.0024, roughnessMap: speckleCloth,
    });
    M.gloveRub = new THREE.MeshStandardMaterial({
      color: 0x16181c, metalness: 0.04, roughness: 0.72,
    });
    M.gloveStripe = new THREE.MeshStandardMaterial({
      color: 0xe2e8ee, metalness: 0.08, roughness: 0.55,
    });
    M.sleeve = new THREE.MeshStandardMaterial({
      map: sleeveAlbedo, color: 0xffffff, metalness: 0.0, roughness: 0.84, bumpMap: ripstop, bumpScale: 0.0026, roughnessMap: speckleCloth,
    });
    M.sleeveDark = new THREE.MeshStandardMaterial({
      color: 0x24262b, metalness: 0.0, roughness: 0.86, roughnessMap: speckleCloth,
    });
    this.M = M;
  }

  // -------------------------------------------------------------------------
  _buildRig() {
    const M = this.M;
    const rig = new THREE.Group();
    rig.name = 'cockpit-rig';
    this.rig = rig;
    this.camera.add(rig);

    const chassis = new THREE.Group();
    this.chassis = chassis;
    rig.add(chassis);

    // ---- geometry constants ------------------------------------------------
    const headRad = 66 * D2R;                                // head-tube angle
    const steerAxis = new THREE.Vector3(0, Math.sin(headRad), Math.cos(headRad));
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(1, 0, 0),
      steerAxis,
      new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), steerAxis)
    );
    const basisQ = new THREE.Quaternion().setFromRotationMatrix(basis);
    this.headRad = headRad;
    this.steerAxis = steerAxis;

    const P0 = new THREE.Vector3(0, -0.205, -0.52);          // head-tube top (chassis space)

    const steerBase = new THREE.Group();
    steerBase.position.copy(P0);
    steerBase.quaternion.copy(basisQ);
    chassis.add(steerBase);
    this.steerBase = steerBase;

    const steerGroup = new THREE.Group();
    steerBase.add(steerGroup);
    this.steerGroup = steerGroup;

    // ======================================================================
    // 1. FRAME: head tube + top tube + down tube stub (static on the chassis)
    // ======================================================================
    const headTube = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.029, 0.125, 20, 1), M.frame);
    headTube.position.copy(P0).addScaledVector(steerAxis, -0.055);
    headTube.quaternion.copy(basisQ);
    chassis.add(headTube);

    // head badge / top cap (alloy)
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.008, 16), M.alloyDark);
    topCap.position.copy(P0).addScaledVector(steerAxis, 0.006);
    topCap.quaternion.copy(basisQ);
    chassis.add(topCap);

    const topTubeA = P0.clone().addScaledVector(steerAxis, -0.10).add(new THREE.Vector3(0, 0.01, 0.0));
    const topTubeB = new THREE.Vector3(0, -0.46, -0.08);
    const topTube = new THREE.Mesh(unitCylinder(0.024, 0.021, 18), M.frame);
    placeLimb(topTube, topTubeA, topTubeB);
    chassis.add(topTube);

    const downTubeA = topTubeA.clone().add(new THREE.Vector3(0, -0.055, -0.012));
    const downTubeB = new THREE.Vector3(0, -0.66, -0.42);
    const downTube = new THREE.Mesh(unitCylinder(0.027, 0.030, 18), M.frame);
    placeLimb(downTube, downTubeA, downTubeB);
    chassis.add(downTube);

    // ======================================================================
    // 2. HANDLEBAR (swept 780 mm riser bar) + STEM
    // ======================================================================
    const BAR_Y = 0.062;
    const barPts = [
      new THREE.Vector3(-0.390, 0.092, 0.074),
      new THREE.Vector3(-0.345, 0.088, 0.062),
      new THREE.Vector3(-0.300, 0.084, 0.050),
      new THREE.Vector3(-0.230, 0.076, 0.030),
      new THREE.Vector3(-0.160, 0.068, 0.012),
      new THREE.Vector3(-0.100, 0.063, 0.001),
      new THREE.Vector3(-0.050, BAR_Y, 0.0),
      new THREE.Vector3(0.000, BAR_Y, 0.0),
      new THREE.Vector3(0.050, BAR_Y, 0.0),
      new THREE.Vector3(0.100, 0.063, 0.001),
      new THREE.Vector3(0.160, 0.068, 0.012),
      new THREE.Vector3(0.230, 0.076, 0.030),
      new THREE.Vector3(0.300, 0.084, 0.050),
      new THREE.Vector3(0.345, 0.088, 0.062),
      new THREE.Vector3(0.390, 0.092, 0.074),
    ];
    const barRadius = (t) => {
      const s = Math.min(1, Math.abs(t - 0.5) * 2.0);         // 0 centre -> 1 ends
      if (s < 0.26) return 0.0159;                            // 31.8 mm clamp
      if (s < 0.56) return THREE.MathUtils.lerp(0.0159, 0.0112, (s - 0.26) / 0.30);
      return 0.0112;                                          // 22.2 mm at grips
    };
    const bar = new THREE.Mesh(sweptTube(barPts, barRadius, 90, 16), M.carbon);
    steerGroup.add(bar);

    // Sleek CNC Direct-Mount DH Stem (rounded steerer boss + sculpted bar clamp, zero blocky boxes!)
    const stemClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.021, 0.036, 18), M.alloyDark);
    stemClamp.position.set(0, 0.008, 0.000);
    steerGroup.add(stemClamp);

    const stemBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.052, 16), M.alloyDark);
    stemBridge.rotation.z = Math.PI / 2;
    stemBridge.position.set(0, BAR_Y, -0.002);
    steerGroup.add(stemBridge);

    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.042, 4, 10), M.alloyDark);
      arm.position.set(sx * 0.018, 0.034, -0.002);
      arm.rotation.x = 0.08;
      steerGroup.add(arm);
    }

    const stemCap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16), M.orangeAno);
    stemCap.position.set(0, 0.028, 0.0);
    steerGroup.add(stemCap);

    // Low-profile MTB Trail GPS Computer flush-mounted right over the stem
    const gpsBody = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.008, 0.046), M.alloyDark);
    gpsBody.position.set(0, 0.042, 0.004);
    gpsBody.rotation.x = 0.22;
    steerGroup.add(gpsBody);

    this._gpsCanvas = document.createElement('canvas');
    this._gpsCanvas.width = 128;
    this._gpsCanvas.height = 160;
    this._gpsCtx = this._gpsCanvas.getContext('2d');
    this._gpsTex = new THREE.CanvasTexture(this._gpsCanvas);
    this._gpsTex.colorSpace = THREE.SRGBColorSpace;
    this._gpsTex.anisotropy = 4;
    this._drawGpsOled(0, 0, 1.0, '01', true, false);
    const gpsScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.030, 0.038),
      new THREE.MeshStandardMaterial({
        map: this._gpsTex,
        emissiveMap: this._gpsTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.90,
        roughness: 0.16,
        metalness: 0.18,
      })
    );
    gpsScreen.position.set(0, 0.047, 0.005);
    gpsScreen.rotation.x = -Math.PI / 2 + 0.22;
    steerGroup.add(gpsScreen);
    this.gpsLedMat = new THREE.MeshStandardMaterial({
      color: 0x38e8b0,
      emissive: new THREE.Color(0x2ce0a8),
      emissiveIntensity: 1.10,
      roughness: 0.2,
    });
    const gpsLed = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.0025, 0.004), this.gpsLedMat);
    gpsLed.position.set(0, 0.050, -0.011);
    gpsLed.rotation.x = 0.22;
    steerGroup.add(gpsLed);

    // Compact Sleek Cylindrical CNC LED Trail Headlamp pitched DOWN onto the trail ahead!
    // Cancels the +24° head-tube rake (PI/2 - headRad) and adds -8.5° downward trail aim!
    const lampGrp = new THREE.Group();
    lampGrp.position.set(0.056, BAR_Y + 0.015, -0.018);
    lampGrp.rotation.x = -(Math.PI / 2 - headRad) - 0.148;
    steerGroup.add(lampGrp);

    const lampMount = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.010, 14), M.alloyDark);
    lampMount.rotation.z = Math.PI / 2;
    lampMount.position.set(0, -0.014, 0.012);
    lampGrp.add(lampMount);

    const lampBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0105, 0.042, 16), M.alloyDark);
    lampBarrel.rotation.x = Math.PI / 2;
    lampGrp.add(lampBarrel);

    const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.0112, 0.0018, 8, 18), M.alloy);
    lampBezel.position.set(0, 0, -0.021);
    lampGrp.add(lampBezel);

    this.headlightLensMat = new THREE.MeshStandardMaterial({
      color: 0x222830,
      emissive: new THREE.Color(0xf4f9ff),
      emissiveIntensity: 0.0,
      roughness: 0.14,
    });
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.0098, 0.0098, 0.003, 16), this.headlightLensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0, -0.022);
    lampGrp.add(lens);

    // Soft feathered volumetric headlight haze aimed straight down onto the trail!
    const beamTex = makeHeadlightBeamTexture(128);
    const beamGeo = new THREE.ConeGeometry(0.72, 4.4, 20, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -2.24);
    this.headlightConeMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xeaf4ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.headlightCone = new THREE.Mesh(beamGeo, this.headlightConeMat);
    lampGrp.add(this.headlightCone);

    // Real dynamic Trail SpotLight aimed down onto the road 10-25 m ahead!
    this.headlight = new THREE.SpotLight(0xf6f9ff, 0, 95, Math.PI * 0.34, 0.72, 1.25);
    this.headlight.position.set(0, 0, -0.04);
    const hlTarget = new THREE.Object3D();
    hlTarget.position.set(0, -0.65, -22.0);
    lampGrp.add(hlTarget);
    this.headlight.target = hlTarget;
    lampGrp.add(this.headlight);

    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.008, 8), M.alloy);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(sx * 0.018, BAR_Y + sy * 0.009, -0.016);
      steerGroup.add(bolt);
    }

    // ======================================================================
    // 3. GRIPS, BRAKE LEVERS, SHIFTERS on both sides
    // ======================================================================
    const gripAxisR = new THREE.Vector3(0.963, 0.086, 0.257).normalize();
    const gripCentreR = new THREE.Vector3(0.345, 0.088, 0.062);
    const gripAxisL = new THREE.Vector3(-0.963, 0.086, 0.257).normalize();
    const gripCentreL = new THREE.Vector3(-0.345, 0.088, 0.062);

    const gripGeo = this._makeGripGeometry(0.092);
    this.handGroups = [];
    this.levers = [];
    this.indexFingers = [];
    this.wristAnchors = [];

    for (const side of [1, -1]) {
      const axis = side === 1 ? gripAxisR : gripAxisL;
      const centre = side === 1 ? gripCentreR : gripCentreL;
      // Local frame: +X = outward along the grip, +Y = up, +Z = X x Y.
      // For the right grip +Z aims at the rider; for the left grip +Z aims
      // forward. All contents are authored in the right-hand convention and the
      // left copy is mirrored in Z (three handles mirrored winding + normals).
      const yA = _v5.copy(_up).addScaledVector(axis, -axis.y).normalize().clone();
      const zA = new THREE.Vector3().crossVectors(axis, yA).normalize();
      const hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, yA, zA));

      const hand = new THREE.Group();
      hand.position.copy(centre);
      hand.quaternion.copy(hq);
      steerGroup.add(hand);

      const inner = new THREE.Group();
      if (side === -1) inner.scale.z = -1;
      hand.add(inner);

      // --- rubber grip with ribs + lock-on collars
      const grip = new THREE.Mesh(gripGeo, M.grip);
      inner.add(grip);
      for (const gx of [-0.048, 0.048]) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0168, 0.0168, 0.007, 18), M.orangeAno);
        collar.rotation.z = Math.PI / 2;
        collar.position.set(gx, 0, 0);
        inner.add(collar);
      }

      // --- sleek contoured hydraulic brake perch + slim curved aluminum lever blade
      const clampRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0142, 0.0142, 0.016, 16), M.alloyDark);
      clampRing.rotation.z = Math.PI / 2;
      clampRing.position.set(-0.068, 0.0, 0.0);
      inner.add(clampRing);

      const masterCyl = new THREE.Mesh(new THREE.CapsuleGeometry(0.0082, 0.032, 4, 10), M.alloyDark);
      masterCyl.rotation.z = Math.PI / 2;
      masterCyl.rotation.y = 0.24;
      masterCyl.position.set(-0.086, 0.004, -0.015);
      inner.add(masterCyl);

      const cylCap = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.003, 0.011), M.alloy);
      cylCap.position.set(-0.086, 0.012, -0.015);
      cylCap.rotation.y = 0.24;
      inner.add(cylCap);

      const leverPivot = new THREE.Group();
      leverPivot.position.set(-0.062, -0.002, -0.021);
      inner.add(leverPivot);
      const blade = new THREE.Mesh(new THREE.CapsuleGeometry(0.0038, 0.068, 4, 8), M.alloy);
      blade.rotation.z = Math.PI / 2;
      blade.position.set(0.036, 0, -0.003);
      leverPivot.add(blade);
      const bladeTip = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 8, 8), M.alloy);
      bladeTip.position.set(0.072, -0.002, 0.002);
      leverPivot.add(bladeTip);
      const leverPin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.030, 8), M.orangeAno);
      leverPin.position.set(0.0, 0.004, 0.0);
      leverPivot.add(leverPin);
      this.levers.push(leverPivot);

      // --- shifter pod tucked under the bar
      const shifter = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.020, 0.026), M.alloyDark);
      shifter.position.set(-0.052, -0.020, -0.006);
      inner.add(shifter);

      // --- gloved hand around the grip
      this._buildHand(inner, side);

      // wrist anchor (glove cuff) -> used by the arm IK
      const anchor = new THREE.Object3D();
      anchor.position.set(-0.004, 0.020, 0.088);
      inner.add(anchor);
      this.wristAnchors.push(anchor);
      this.handGroups.push(hand);
    }

    // ======================================================================
    // 4. FORK + FRONT WHEEL (steers with the bar; wheel travels in the lowers)
    // ======================================================================
    const crown = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.118, 4, 12), M.forkDark);
    crown.rotation.z = Math.PI / 2;
    crown.position.set(0, -0.138, -0.008);
    steerGroup.add(crown);

    const steerer = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.10, 14), M.alloy);
    steerer.position.set(0, -0.085, 0);
    steerGroup.add(steerer);

    // Sculpted CNC Dual-Crown DH upper bridge (rounded clamp barrels + slim crossbar)
    const upperCrown = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.116, 4, 12), M.alloyDark);
    upperCrown.rotation.z = Math.PI / 2;
    upperCrown.position.set(0, -0.010, -0.008);
    steerGroup.add(upperCrown);

    // 100% Coaxial Fox-40 Dual-Crown Stanchions & Clamps (exact Z = -0.012 alignment!)
    const STANCHION_Z = -0.012;
    for (const sx of [-1, 1]) {
      const upClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.0225, 0.018, 18), M.alloyDark);
      upClamp.position.set(sx * 0.058, -0.010, STANCHION_Z);
      steerGroup.add(upClamp);
      const loClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.028, 18), M.forkDark);
      loClamp.position.set(sx * 0.058, -0.138, STANCHION_Z);
      steerGroup.add(loClamp);

      const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 20), M.chrome);
      stanchion.position.set(sx * 0.058, -0.215, STANCHION_Z);
      steerGroup.add(stanchion);

      const capRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.009, 18), M.alloyDark);
      capRing.position.set(sx * 0.058, 0.003, STANCHION_Z);
      steerGroup.add(capRing);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.008, 14), sx > 0 ? M.blueAno : M.forkDark);
      dial.position.set(sx * 0.058, 0.010, STANCHION_Z);
      steerGroup.add(dial);
    }

    for (let si = 0; si < 2; si++) {
      const spRing = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.005, 16), si === 0 ? M.orangeAno : M.alloyDark);
      spRing.position.set(0, -0.022 - si * 0.006, 0.000);
      steerGroup.add(spRing);
    }

    this.forkORing = new THREE.Mesh(new THREE.TorusGeometry(0.0186, 0.0020, 8, 18), M.orangeAno);
    this.forkORing.rotation.x = Math.PI / 2;
    this.forkORing.position.set(0.058, -0.320, STANCHION_Z);
    steerGroup.add(this.forkORing);

    const cableCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.242, 0.080, 0.018),
        new THREE.Vector3(-0.155, 0.072, -0.036),
        new THREE.Vector3(-0.045, 0.026, -0.052),
        new THREE.Vector3( 0.016, -0.068, -0.034),
        new THREE.Vector3( 0.028, -0.148, -0.016),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3( 0.242, 0.080, 0.018),
        new THREE.Vector3( 0.155, 0.068, -0.042),
        new THREE.Vector3( 0.040, 0.018, -0.056),
        new THREE.Vector3(-0.018, -0.074, -0.034),
        new THREE.Vector3(-0.028, -0.152, -0.016),
      ]),
    ];
    for (const cv of cableCurves) {
      steerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 20, 0.0026, 6, false), M.cable));
    }

    // Telescopic Lower Fork Assembly (dust wiper seals + Fox Arch Brace + lowers + mudguard + wheel!)
    const forkTravel = new THREE.Group();
    steerGroup.add(forkTravel);
    this.forkTravel = forkTravel;

    for (const sx of [-1, 1]) {
      const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.0228, 0.0238, 0.014, 18), M.gloveRub);
      seal.position.set(sx * 0.058, -0.335, STANCHION_Z);
      forkTravel.add(seal);

      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.0242, 0.0220, 0.205, 18), M.forkDark);
      lower.position.set(sx * 0.058, -0.440, STANCHION_Z);
      forkTravel.add(lower);

      const axleBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.022, 14), M.alloyDark);
      axleBoss.rotation.z = Math.PI / 2;
      axleBoss.position.set(sx * 0.058, -0.530, -0.030);
      forkTravel.add(axleBoss);
    }

    // Sculpted Fox-style tubular Fork Arch Brace connecting left & right lowers over the front tire
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.058, -0.348, STANCHION_Z),
      new THREE.Vector3(-0.044, -0.332, -0.058),
      new THREE.Vector3( 0.000, -0.324, -0.072),
      new THREE.Vector3( 0.044, -0.332, -0.058),
      new THREE.Vector3( 0.058, -0.348, STANCHION_Z),
    ]);
    forkTravel.add(new THREE.Mesh(new THREE.TubeGeometry(archCurve, 16, 0.0095, 8, false), M.forkDark));

    // Sleek low-profile carbon DH fork mudguard tucked cleanly under the fork arch
    const fenderGeo = new THREE.CylinderGeometry(0.382, 0.382, 0.064, 14, 1, true, -0.28, 0.54);
    fenderGeo.rotateZ(Math.PI / 2);
    const fenderMat = M.carbon.clone();
    fenderMat.side = THREE.DoubleSide;
    const fender = new THREE.Mesh(fenderGeo, fenderMat);
    fender.position.set(0, -0.530, -0.030);
    forkTravel.add(fender);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.160, 12), M.alloy);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, -0.530, -0.030);
    forkTravel.add(axle);

    // Hydraulic 4-piston disc brake caliper on lower leg gripping the rotor
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.056, 0.040), M.alloyDark);
    caliper.position.set(0.036, -0.465, 0.018);
    forkTravel.add(caliper);

    // wheel (axis = local X after the torus is rotated): spin group about X
    const wheelSpin = new THREE.Group();
    wheelSpin.position.set(0, -0.530, -0.030);
    forkTravel.add(wheelSpin);
    this.wheelSpin = wheelSpin;

    const WHEEL_R = 0.368;
    this.wheelR = WHEEL_R;

    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.332, 0.036, 14, 72), M.tire);
    tire.rotation.y = Math.PI / 2;
    wheelSpin.add(tire);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.297, 0.013, 8, 60), M.rim);
    rim.rotation.y = Math.PI / 2;
    wheelSpin.add(rim);

    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.090, 0.090, 0.003, 28), M.rotor);
    rotor.rotation.z = Math.PI / 2;
    rotor.position.set(0.026, 0, 0);
    wheelSpin.add(rotor);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.110, 14), M.alloyDark);
    hub.rotation.z = Math.PI / 2;
    wheelSpin.add(hub);

    // 6-bolt ISO disc brake rotor fasteners
    const rBoltGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.006, 6);
    rBoltGeo.rotateZ(Math.PI / 2);
    for (let bi = 0; bi < 6; bi++) {
      const ba = (bi / 6) * Math.PI * 2;
      const rb = new THREE.Mesh(rBoltGeo, M.alloy);
      rb.position.set(0.029, Math.cos(ba) * 0.022, Math.sin(ba) * 0.022);
      wheelSpin.add(rb);
    }

    // spokes (24, crossed)
    const spokeGeo = new THREE.CylinderGeometry(0.0017, 0.0017, 0.282, 5);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const side = (i % 2 === 0) ? 1 : -1;
      const radial = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
      const sp = new THREE.Mesh(spokeGeo, M.alloy);
      sp.position.set(side * 0.020, radial.y * 0.160, radial.z * 0.160);
      sp.quaternion.setFromUnitVectors(_up, radial);
      wheelSpin.add(sp);
    }

    // knobby tread blocks
    const knobGeo = new THREE.BoxGeometry(0.022, 0.017, 0.013);
    const knobs = new THREE.InstancedMesh(knobGeo, M.tire, 2 * 56);
    const dummy = new THREE.Object3D();
    let ki = 0;
    for (const rowX of [-0.014, 0.014]) {
      for (let i = 0; i < 56; i++) {
        const a = ((i + (rowX > 0 ? 0.5 : 0)) / 56) * Math.PI * 2;
        dummy.position.set(rowX, Math.cos(a) * 0.358, Math.sin(a) * 0.358);
        dummy.rotation.set(a, 0, 0);
        dummy.updateMatrix();
        knobs.setMatrixAt(ki++, dummy.matrix);
      }
    }
    knobs.instanceMatrix.needsUpdate = true;
    knobs.frustumCulled = false;
    wheelSpin.add(knobs);

    // ======================================================================
    // 5. ARMS (two-bone IK from fixed shoulders to the wrist anchors)
    // ======================================================================
    this.shoulders = [new THREE.Vector3(0.205, -0.255, 0.085), new THREE.Vector3(-0.205, -0.255, 0.085)];
    this.armL1 = 0.285;   // shoulder -> elbow
    this.armL2 = 0.270;   // elbow -> wrist
    this.arms = [];

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      // Sculpted unit-length forearm sleeve with organic jacket cloth folds (replaces smooth tube!)
      const foldPts = [];
      for (let fi = 0; fi <= 18; fi++) {
        const ft = fi / 18;
        const baseR = THREE.MathUtils.lerp(0.031, 0.044, ft);
        const crease = Math.sin(ft * Math.PI * 7.5 + i * 1.4) * 0.0032 * Math.sin(ft * Math.PI);
        foldPts.push(new THREE.Vector2(baseR + crease, ft - 0.5));
      }
      const foreFoldGeo = new THREE.LatheGeometry(foldPts, 18);
      const upper = new THREE.Mesh(unitCylinder(0.059, 0.051, 16), M.sleeve);
      const fore  = new THREE.Mesh(foreFoldGeo, M.sleeve);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.051, 14, 10), M.sleeve);
      const cuff  = new THREE.Mesh(unitCylinder(0.040, 0.036, 16), M.gloveRub);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.060, 14, 10), M.sleeveDark);
      shoulder.position.copy(this.shoulders[i]);
      chassis.add(shoulder);
      chassis.add(upper); chassis.add(fore); chassis.add(elbow); chassis.add(cuff);
      this.arms.push({ side, upper, fore, elbow, cuff, elbowPos: new THREE.Vector3() });
    }

    // ======================================================================
    // 6. camera-attached fill (bounce from the rider's body, radius-limited)
    // ======================================================================
    this.fill = new THREE.PointLight(0xdfe8f2, 0.16, 1.5, 2.0);
    this.fill.position.set(0.05, 0.02, 0.10);
    this.camera.add(this.fill);

    rig.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
  }

  // Grip: ribbed lathe profile along local X, length L.
  _makeGripGeometry(L) {
    const pts = [];
    const half = L / 2;
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const y = -half + (i / steps) * L;
      const edge = Math.min(1, Math.min(i, steps - i) / 2.2);
      const rib = 0.0011 * Math.abs(Math.sin(i * 0.9));
      const r = (0.0148 + rib) * (0.45 + 0.55 * Math.min(1, edge));
      pts.push(new THREE.Vector2(Math.max(0.004, r), y));
    }
    const g = new THREE.LatheGeometry(pts, 22);
    g.rotateZ(-Math.PI / 2);   // lathe Y axis -> +X
    g.computeVertexNormals();
    return g;
  }

  // Gloved hand in grip-local frame: +X outward along the grip, +Y up, +Z toward the rider.
  _buildHand(hand, side) {
    const M = this.M;
    const GRIP_R = 0.0170;

    // Slim anatomical back-of-hand & contoured palm (realistic MTB racing glove!)
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), M.gloveFab);
    palm.scale.set(0.040, 0.019, 0.039);
    palm.position.set(0.000, 0.020, 0.020);
    hand.add(palm);

    const heel = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), M.gloveFab);
    heel.scale.set(0.022, 0.016, 0.024);
    heel.position.set(-0.022, 0.011, 0.028);
    hand.add(heel);

    // Low-profile molded knuckle protector + crisp piping stripe
    const guard = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.054, 4, 10), M.gloveRub);
    guard.rotation.z = Math.PI / 2;
    guard.position.set(0.000, 0.031, -0.004);
    hand.add(guard);
    const kStripe = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.003, 0.006), M.gloveStripe);
    kStripe.position.set(0.000, 0.034, 0.014);
    kStripe.rotation.x = 0.22;
    hand.add(kStripe);

    // Slim tapered fingers wrapping tightly around the grip
    const fingers = [
      { x: -0.027, r: 0.0076 },
      { x: -0.009, r: 0.0079 },
      { x:  0.009, r: 0.0074 },
      { x:  0.025, r: 0.0066 },
    ];
    const arcAngles = [0.95, 1.45, 1.95, 2.45, 2.90];   // radians: 54° -> 166° around the grip
    fingers.forEach((f, fi) => {
      const targetParent = fi === 0 ? new THREE.Group() : hand;
      if (fi === 0) {
        hand.add(targetParent);
        this.indexFingers.push(targetParent);
      }
      const R = GRIP_R + f.r * 0.86;
      const kA = 0.72;
      const kn = new THREE.Mesh(new THREE.SphereGeometry(f.r * 1.12, 10, 8), M.gloveFab);
      kn.position.set(f.x, Math.cos(kA) * R, -Math.sin(kA) * R);
      targetParent.add(kn);
      for (let s = 0; s < arcAngles.length - 1; s++) {
        const a0 = arcAngles[s], a1 = arcAngles[s + 1];
        const am = (a0 + a1) / 2;
        const p0 = new THREE.Vector3(f.x, Math.cos(a0) * R, -Math.sin(a0) * R);
        const p1 = new THREE.Vector3(f.x, Math.cos(a1) * R, -Math.sin(a1) * R);
        const chord = p0.distanceTo(p1);
        const seg = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * 0.97, Math.max(0.002, chord - f.r * 1.5), 4, 9), M.gloveFab);
        seg.position.set(f.x, Math.cos(am) * R, -Math.sin(am) * R);
        seg.quaternion.setFromUnitVectors(_up, _v1.subVectors(p0, p1).normalize());
        targetParent.add(seg);
      }
      const aTip = arcAngles[arcAngles.length - 1] + 0.16;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(f.r * 0.95, 10, 8), M.gloveRub);
      tip.position.set(f.x, Math.cos(aTip) * R, -Math.sin(aTip) * R);
      targetParent.add(tip);
    });

    // thumb: along the back/underside of the grip from the inner side
    const thumbPts = [
      new THREE.Vector3(-0.040, 0.024, 0.030),
      new THREE.Vector3(-0.036, 0.003, 0.036),
      new THREE.Vector3(-0.031, -0.015, 0.022),
      new THREE.Vector3(-0.027, -0.023, 0.004),
    ];
    for (let i = 0; i < thumbPts.length - 1; i++) {
      const a = thumbPts[i], b = thumbPts[i + 1];
      const len = a.distanceTo(b);
      const seg = new THREE.Mesh(new THREE.CapsuleGeometry(0.0108 - i * 0.0011, Math.max(0.002, len - 0.012), 4, 10), M.gloveFab);
      seg.position.addVectors(a, b).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(_up, _v1.subVectors(a, b).normalize());
      hand.add(seg);
    }
    // thumb tip
    const ttip = new THREE.Mesh(new THREE.SphereGeometry(0.0086, 10, 8), M.gloveRub);
    ttip.position.copy(thumbPts[thumbPts.length - 1]);
    hand.add(ttip);

    // glove cuff: the wrist that meets the sleeve
    const cuffBlob = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), M.gloveRub);
    cuffBlob.scale.set(0.031, 0.025, 0.028);
    cuffBlob.position.set(-0.002, 0.018, 0.064);
    hand.add(cuffBlob);
    // Molded Velcro wrist closure strap + orange rubber pull-tab
    const velcroStrap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.008, 0.014), M.gloveRub);
    velcroStrap.position.set(0.0, 0.041, 0.060);
    hand.add(velcroStrap);
    const pullTab = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.012), M.orangeAno);
    pullTab.position.set(0.024, 0.041, 0.060);
    hand.add(pullTab);
  }


  // Render crisp live telemetry directly onto the bike's stem GPS OLED screen (~8 Hz, dirty-checked)
  _drawGpsOled(kmh, grade, stamina, zoneCode, grounded, boosting) {
    const ctx = this._gpsCtx;
    if (!ctx) return;
    const W = 128, H = 160;
    ctx.fillStyle = '#080d12';
    ctx.fillRect(0, 0, W, H);
    // Subtle outer OLED bezel border
    ctx.strokeStyle = '#1f2c38';
    ctx.lineWidth = 3;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    // Top bar: ZONE + GPS tag
    ctx.fillStyle = '#101a24';
    ctx.fillRect(5, 5, W - 10, 22);
    ctx.fillStyle = '#ff8c38';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Z${zoneCode}`, 10, 20);
    ctx.fillStyle = grounded ? (boosting ? '#ff7418' : '#38e8b0') : '#7ce8ff';
    ctx.textAlign = 'right';
    ctx.fillText(grounded ? (boosting ? 'BOOST' : 'FLOW') : 'AIR!', W - 10, 20);

    // Giant digital KM/H readout
    ctx.fillStyle = '#f4f9ff';
    ctx.font = '900 46px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(kmh), W / 2, 78);
    ctx.fillStyle = '#7e93a8';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('KM/H', W / 2, 95);

    // Live slope / grade readout
    const gp = Math.round(Math.abs(grade) * 100);
    const isClimb = grade < -0.025;
    ctx.fillStyle = isClimb ? '#ffd166' : (grade > 0.17 ? '#ff8b3d' : '#94adc4');
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(`${isClimb ? '▲' : '▼'} ${gp}%`, W / 2, 120);

    // Bottom stamina bar
    ctx.fillStyle = '#182430';
    ctx.fillRect(14, 134, W - 28, 10);
    ctx.fillStyle = boosting ? '#ff7418' : '#38e8b0';
    ctx.fillRect(14, 134, Math.round((W - 28) * Math.max(0, Math.min(1, stamina))), 10);

    this._gpsTex.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  update(dt, physics, worldPos, sample, biome, tunnelWeight, lampProximity, isStartScreen = false) {
    this.time += dt;
    const time = this.time;
    const speedRatio = THREE.MathUtils.clamp(physics.speed / 28.0, 0, 1);
    const grounded = physics.grounded;

    // Smoothly blend between Chest-Cam (0) and Helmet-Cam (1)
    this.camModeBlend = THREE.MathUtils.damp(this.camModeBlend, this.cameraMode === 'helmet' ? 1 : 0, 8.0, dt);
    this.boostSmooth = THREE.MathUtils.damp(this.boostSmooth, physics.boosting ? 1 : 0, 9.0, dt);

    // ---- 1. dynamic GoPro wide-angle FOV (82° -> 100° at top speed + boost) ----------
    let targetFov = 82 + speedRatio * 15 + this.boostSmooth * 3.8 + (physics.tucking ? 1.2 : 0) + this.camModeBlend * 3.0;
    // Portrait phones: hold the familiar 82° field horizontally by widening the
    // vertical FOV as the aspect ratio narrows below 1.05.
    const aspect = this.camera.aspect || 1.6;
    if (aspect < 1.05) {
      const refAspect = 1.6;                       // landscape reference framing
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(targetFov / 2)) * refAspect / Math.max(0.42, aspect);
      targetFov = Math.min(120, THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfV)));
    }
    this.smoothFov = THREE.MathUtils.lerp(this.smoothFov, targetFov, Math.min(1, dt * 6.0));
    if (Math.abs(this.camera.fov - this.smoothFov) > 0.02) {
      this.camera.fov = this.smoothFov;
      this.camera.updateProjectionMatrix();
    }
    // keep the cockpit the same angular size while the world FOV widens
    const tanHalf = Math.tan((this.smoothFov * D2R) / 2);
    // FOV compensation: uniform scale about the eye cancels the world widening,
    // so the bar keeps a steady angular size. On top of that, a 16% enlargement
    // ABOUT THE BAR PLANE (pivot 0.52 m ahead) makes the cockpit fill the frame
    // width like a chest-mounted GoPro instead of shrinking to the centre.
    const kCockpit = 1.04 - this.camModeBlend * 0.14;
    this.rig.scale.setScalar(kCockpit * Math.tan(41 * D2R) / tanHalf);
    this.rig.position.set(0, 0.008 - this.camModeBlend * 0.068, -0.52 * (1 - kCockpit) - this.boostSmooth * 0.018);

    // ---- 2. trail chatter + impact shake -----------------------------------
    const chatterAmp = grounded ? biome.chatter * speedRatio * 0.042 : 0;
    const vibY = (Math.sin(time * 43.0) * 0.6 + Math.cos(time * 71.0) * 0.4) * chatterAmp
               + (Math.random() - 0.5) * physics.shake * 0.14;
    const vibX = Math.sin(time * 31.0) * chatterAmp * 0.55
               + (Math.random() - 0.5) * physics.shake * 0.12;

    // ---- 3. camera (rider's eyes + apex anticipation look-ahead!) -----------
    const eyeHeight = 1.46 + this.camModeBlend * 0.20 - (physics.tucking ? 0.15 : 0) - physics.landingDip * 0.22;
    this.camera.position.set(
      worldPos.x + sample.right.x * vibX,
      worldPos.y + eyeHeight + vibY,
      worldPos.z + sample.right.z * vibX
    );

    // Subtle head look-into-corner apex anticipation so sweeping S-bends feel fluid & natural
    const targetApex = THREE.MathUtils.clamp(sample.curvature * 140.0 * speedRatio, -2.6, 2.6);
    this.smoothApex = THREE.MathUtils.damp(this.smoothApex, targetApex, 5.5, dt);

    const airPitch = physics.airPitch || 0;
    const lookAhead = _v1.copy(sample.pos)
      .addScaledVector(sample.tangent, 24.0)
      .addScaledVector(sample.right, physics.u * 0.85 + physics.steer * 2.3 + this.smoothApex);
    lookAhead.y = worldPos.y + eyeHeight + sample.tangent.y * 24.0
      - (physics.braking ? 0.65 : 0)
      + (grounded ? 0 : physics.vY * 0.09 + airPitch * 16.0);

    if (isStartScreen) {
      // Gentle living alpine horizon pan behind the full-bleed Start Screen
      lookAhead.x += sample.right.x * Math.sin(time * 0.38) * 1.4;
      lookAhead.z += sample.right.z * Math.sin(time * 0.38) * 1.4;
      lookAhead.y += Math.cos(time * 0.52) * 0.35 + 0.55;
    }
    this.camera.lookAt(lookAhead);

    // bank into corners: negative rotateZ dips right side of camera for a right-hand turn (D)
    const targetRoll = physics.lean * 0.22;
    this.smoothRoll = THREE.MathUtils.lerp(this.smoothRoll, targetRoll, Math.min(1, dt * 7.5));
    this.camera.rotateZ(-this.smoothRoll);

    // ---- 4. handlebar steering angle + 3D Air Tricks (Barspin, X-Up, Whip!) ---
    const steerIn = grounded ? physics.steer : physics.steer * 0.55;
    const maxSteer = THREE.MathUtils.lerp(0.46, 0.16, speedRatio);
    const counter = physics.lean * 0.045 * speedRatio;
    const wobble = grounded ? Math.sin(time * 27.0) * 0.011 * biome.chatter * speedRatio : 0;
    const airWhip = physics.airWhip || 0;
    const barspinAngle = physics.barspinAngle || 0;
    const tabletop = physics.tabletop || 0;
    const xup = physics.xup || 0;
    const manual = physics.manual || 0;

    const targetSteerAngle = -(steerIn * maxSteer) + counter + wobble - (grounded ? 0 : airWhip * 0.52);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteerAngle, 14.0, dt);
    this.steerGroup.rotation.y = this.steerAngle + barspinAngle + xup * 2.55;

    // ---- 5. TRUE Fox Grip2 Spring-Damper Suspension Solver -----------------
    this.brakeSmooth = THREE.MathUtils.damp(this.brakeSmooth, physics.braking ? 1 : 0, 14.0, dt);
    const dip = physics.landingDip;
    const dipDelta = Math.max(0, dip - this.prevDipImp);
    this.prevDipImp = dip;
    if (dip > this.prevLandingDip + 0.02) this.landKick = Math.min(1, dip);
    this.prevLandingDip = Math.max(this.prevLandingDip - dt * 2.4, dip);
    this.landKick = Math.max(0, this.landKick - dt * 2.2);

    if (this.prevGrounded && !grounded) this.pitchSpringV -= 1.6;
    if (!this.prevGrounded && grounded) {
      this.pitchSpringV += 2.6 * Math.min(1, dip + 0.25);
      this.forkVel += 4.2 * Math.min(1, dip + 0.22);
    }
    this.prevGrounded = grounded;

    const k = 70, c = 9;
    this.pitchSpringV += (-k * this.pitchSpring - c * this.pitchSpringV) * dt;
    this.pitchSpring += this.pitchSpringV * dt;
    this.pitchSpring = THREE.MathUtils.clamp(this.pitchSpring, -0.16, 0.16);

    const bumpTarget = grounded
      ? (0.08 + this.brakeSmooth * 0.26 + dip * 0.55 + Math.max(0, Math.sin(time * 24.0) * 0.5 + 0.5) * biome.chatter * speedRatio * 0.22)
      : -0.16;
    if (dipDelta > 0.03) this.forkVel += dipDelta * 5.0;
    const fk = 135, fc = 18;
    this.forkVel += (fk * (bumpTarget - this.forkPos) - fc * this.forkVel) * dt;
    this.forkPos = THREE.MathUtils.clamp(this.forkPos + this.forkVel * dt, -0.18, 1.0);

    // ---- 6. chassis motion in camera space (+ Tabletop & Manual tricks!) ----
    const tuck = physics.tucking ? 1 : 0;
    this.tuck = THREE.MathUtils.damp(this.tuck || 0, tuck, 8.0, dt);

    const pedalEffort = (grounded && physics.tucking && manual < 0.2) ? THREE.MathUtils.clamp(1.15 - speedRatio * 0.85, 0.18, 1.0) : 0;
    this.pedalPhase = (this.pedalPhase || 0) + dt * (6.2 + speedRatio * 4.5) * (pedalEffort > 0 ? 1 : 0.2);
    const pedalRock = Math.sin(this.pedalPhase) * 0.042 * pedalEffort;
    const pedalBob  = Math.abs(Math.sin(this.pedalPhase)) * 0.010 * pedalEffort;

    const airDrop = grounded ? 0 : Math.min(0.115, physics.height * 0.052 + Math.max(0, physics.vY) * 0.008);
    const chassis = this.chassis;
    chassis.position.set(
      physics.lean * 0.024 + vibX * 0.35 + this.steerAngle * 0.028 + pedalRock * 0.32 - tabletop * 0.095,
      -vibY * 0.55 - dip * 0.050 - this.tuck * 0.018 - airDrop - this.landKick * 0.012 - pedalBob + tabletop * 0.065 + manual * 0.048,
      0.020 + this.tuck * 0.028 - this.landKick * 0.010 + manual * 0.045
    );
    chassis.rotation.set(
      Math.abs(this.steerAngle) * 0.04
      + this.pitchSpring * 0.85
      + airPitch * 0.9
      + manual * 0.26
      + (grounded ? 0 : THREE.MathUtils.clamp(physics.vY * 0.010, -0.10, 0.10))
      - dip * 0.030
      - this.tuck * 0.026,
      this.steerAngle * 0.08 - airWhip * 0.26 + tabletop * 0.22,
      -physics.lean * 0.18 + this.steerAngle * 0.08 + airWhip * 0.38 + pedalRock + tabletop * 0.92
    );

    // Telescopic lower fork travel (0.062 m max visible stroke, zero seal/crown clipping!)
    const travelM = this.forkPos * 0.062;
    this.forkTravel.position.y = travelM;
    if (this.forkORing) {
      this.oRingPeak = Math.max(Math.max(0, this.forkPos), this.oRingPeak - dt * 0.18);
      this.forkORing.position.y = -0.324 + this.oRingPeak * 0.064;
    }

    // ---- 7. brake levers + wheel spin --------------------------------------
    const squeeze = this.brakeSmooth;
    this.levers[0].rotation.y = -squeeze * 0.22;
    this.levers[1].rotation.y = -squeeze * 0.22;   // built mirrored by hand-local frame
    for (const idxF of this.indexFingers) {
      idxF.rotation.x = -squeeze * 0.22;
      idxF.position.z = squeeze * 0.006;
    }
    // Live stem GPS LED color feedback (air = electric white, boost/90+ km/h = fiery orange, brake = red, flow = emerald)
    if (this.gpsLedMat) {
      if (!grounded) {
        this.gpsLedMat.emissive.setHex(0x88e8ff);
        this.gpsLedMat.emissiveIntensity = 1.6;
      } else if (physics.braking) {
        this.gpsLedMat.emissive.setHex(0xff2a1a);
        this.gpsLedMat.emissiveIntensity = 1.5;
      } else if (physics.boosting || physics.speed > 24.5) {
        this.gpsLedMat.emissive.setHex(0xff7418);
        this.gpsLedMat.emissiveIntensity = 1.55;
      } else {
        this.gpsLedMat.emissive.setHex(0x2ce0a8);
        this.gpsLedMat.emissiveIntensity = 1.05;
      }
    }
    // Update live stem GPS OLED canvas at ~8 Hz (only when displayed values change!)
    this._gpsTimer += dt;
    if (this._gpsTimer >= 0.12) {
      this._gpsTimer = 0;
      const kmh = Math.round(physics.speed * 3.6);
      const gr = Math.round((physics.grade || 0) * 100);
      const stBucket = Math.round(physics.stamina * 20);
      const key = `${kmh}|${gr}|${stBucket}|${biome.code}|${grounded ? 1 : 0}|${physics.boosting ? 1 : 0}`;
      if (key !== this._gpsLastKey) {
        this._gpsLastKey = key;
        this._drawGpsOled(kmh, physics.grade || 0, physics.stamina, biome.code, grounded, physics.boosting);
      }
    }

    if (grounded) this.odo += physics.speed * dt;
    else this.odo += physics.speed * dt * 0.985;   // wheels keep spinning in the air
    this.wheelSpin.rotation.x = -(this.odo / this.wheelR);

    // ---- 8. arm IK: shoulders -> moving wrist anchors ----------------------
    this.camera.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      const S = this.shoulders[i];
      const anchor = this.wristAnchors[i];
      // wrist position in chassis space
      anchor.getWorldPosition(_v5);
      const W = this.chassis.worldToLocal(_v6.copy(_v5));
      if (barspinAngle > 0.08 && barspinAngle < Math.PI * 2 - 0.08) {
        const spinLift = Math.sin((barspinAngle / (Math.PI * 2)) * Math.PI);
        W.set(arm.side * 0.31, -0.14 + spinLift * 0.06, -0.44 + spinLift * 0.10);
      }
      _pole.set(arm.side * 0.55, -0.80, 0.28);
      const target = solveTwoBone(S, W, this.armL1, this.armL2, _pole, arm.elbowPos, _v7);

      placeLimb(arm.upper, S, arm.elbowPos);
      const wristCuff = _v8.copy(target).lerp(arm.elbowPos, 0.10); // cuff ends just short of the glove
      placeLimb(arm.fore, arm.elbowPos, wristCuff);
      arm.elbow.position.copy(arm.elbowPos);
      placeLimb(arm.cuff, wristCuff, target);
    }

    // ---- 9. camera-attached fill + bar-mounted LED headlight beam --------
    this.fill.intensity = 0.16 + lampProximity * 0.05;
    const autoDark = biome.id === 2 ? 1.0 : (biome.id === 3 ? 0.88 : 0.0);
    const targetLamp = this.headlightOverride === null ? autoDark : (this.headlightOverride ? 1.0 : 0.0);
    this.headlightLevel = THREE.MathUtils.damp(this.headlightLevel, targetLamp, 7.0, dt);
    this.headlightOn = this.headlightLevel > 0.25;
    if (this.headlight) {
      const beamPow = biome.id === 2 ? 78.0 : (biome.id === 3 ? 64.0 : 48.0);
      this.headlight.intensity = this.headlightLevel * beamPow;
      this.headlightLensMat.emissiveIntensity = this.headlightLevel * 3.4;
      this.headlightConeMat.opacity = this.headlightLevel * (biome.id === 3 ? 0.085 : (biome.id === 2 ? 0.065 : 0.028));
    }
  }
}
