#!/usr/bin/env node
// APEX DESCENT project self-check (no test framework): `npm test`
//   1. syntax-check every JS module
//   2. every asset referenced by the source exists on disk
//   3. every DOM id the code uses exists in index.html
//   4. import map + vendored Three.js addons resolve
//   5. static guards for the v2 "do not break" architecture list
//   6. deterministic autopilot down the full 4.2 km line on the real Track + BikePhysics
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p);
let failures = 0;
const ok = (msg) => console.log(`  ok   ${msg}`);
const bad = (msg) => { failures++; console.error(`  FAIL ${msg}`); };
const check = (name, pass, info = '') => (pass ? ok(`${name}${info ? ' (' + info + ')' : ''}`) : bad(`${name}${info ? ' (' + info + ')' : ''}`));

console.log('\nAPEX DESCENT project check\n');

// 1. syntax -------------------------------------------------------------------
const jsFiles = [];
for (const dir of ['src', 'scripts']) {
  for (const f of readdirSync(path.join(ROOT, dir))) {
    if (f.endsWith('.js') || f.endsWith('.mjs')) jsFiles.push(path.join(ROOT, dir, f));
  }
}
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status === 0) ok(`syntax ${rel(f)}`);
  else bad(`syntax ${rel(f)}\n${r.stderr}`);
}

// 2. assets ---------------------------------------------------------------------
const srcText = {};
for (const f of readdirSync(path.join(ROOT, 'src'))) {
  if (f.endsWith('.js')) srcText[f] = readFileSync(path.join(ROOT, 'src', f), 'utf8');
}
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const assetRefs = new Set();
for (const text of [...Object.values(srcText), html, css]) {
  for (const m of text.matchAll(/assets\/[A-Za-z0-9_\-./]+\.(?:png|jpg|jpeg|webp|glb|json)/g)) assetRefs.add(m[0]);
}
let missingAssets = 0;
for (const a of [...assetRefs].sort()) {
  if (existsSync(path.join(ROOT, a))) ok(`asset ${a} (${Math.round(statSync(path.join(ROOT, a)).size / 1024)} KB)`);
  else { bad(`missing asset ${a}`); missingAssets++; }
}
if (assetRefs.size < 12) bad(`expected 12+ referenced assets, found ${assetRefs.size}`);

// 3. DOM ids ----------------------------------------------------------------------
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((x) => x[1]));
const codeIds = new Set();
for (const [f, text] of Object.entries(srcText)) {
  for (const x of text.matchAll(/getElementById\('([^']+)'\)/g)) codeIds.add(x[1]);
}
let idsMissing = 0;
for (const id of codeIds) {
  if (!htmlIds.has(id)) { bad(`id #${id} is used in code but missing from index.html`); idsMissing++; }
}
if (!idsMissing) ok(`all ${codeIds.size} DOM ids referenced by code exist in index.html`);

// 4. import map + vendored addons ---------------------------------------------------
const mapMatch = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (!mapMatch) bad('no import map in index.html');
else {
  const map = JSON.parse(mapMatch[1]);
  const imports = map.imports || {};
  if (!imports.three || !imports['three/addons/']) bad('import map needs "three" and "three/addons/"');
  else {
    const threePath = path.join(ROOT, imports.three.replace(/^\.\//, ''));
    if (existsSync(threePath)) ok(`import map three -> ${imports.three} (${Math.round(statSync(threePath).size / 1024)} KB)`);
    else bad(`import map three target missing: ${imports.three}`);
    const addonDir = path.join(ROOT, imports['three/addons/'].replace(/^\.\//, ''));
    const addonRefs = new Set();
    for (const text of Object.values(srcText)) {
      for (const m of text.matchAll(/from '(three\/addons\/[^']+)'/g)) addonRefs.add(m[1]);
    }
    let addonMissing = 0;
    for (const spec of addonRefs) {
      const p = path.join(addonDir, spec.replace('three/addons/', ''));
      if (existsSync(p)) ok(`addon ${spec}`);
      else { bad(`missing vendored addon ${spec}`); addonMissing++; }
    }
    // addons import their own siblings relatively, e.g. '../shaders/CopyShader.js'
    for (const dir of ['postprocessing', 'shaders']) {
      const d = path.join(addonDir, dir);
      if (!existsSync(d)) { bad(`vendor addons folder missing: ${rel(d)}`); continue; }
      for (const f of readdirSync(d)) {
        const t = readFileSync(path.join(d, f), 'utf8');
        for (const m of t.matchAll(/from '(\.[^']+)'/g)) {
          if (!existsSync(path.resolve(d, m[1]))) bad(`${dir}/${f} imports missing ${m[1]}`);
        }
      }
    }
    if (!addonMissing) ok('every addon-relative import resolves');
  }
  const localOnly = !JSON.stringify(imports).includes('http');
  check('no CDN dependency in import map (Three.js vendored locally)', localOnly, localOnly ? 'offline-safe' : 'uses remote URL');
}

// 5. protected architecture (static guards for the v2 brief) --------------------------
const mainJs = srcText['main.js'], worldJs = srcText['world.js'], trackJs = srcText['track.js'];
check('Zone 3 fog stays dark charcoal 0x131110', /fogHex:\s*0x131110/.test(mainJs));
check('Zone 3 sun intensity stays dim (0.06)', /sunInt:\s*0\.06/.test(mainJs));
check('fog density blends across 4 biome presets', /fogDensity:\s*0\.00145/.test(mainJs) && /fogDensity:\s*0\.00520/.test(mainJs) && /fogDensity:\s*0\.00660/.test(mainJs));
check('discrete sodium lamp fixtures + pooled PointLights', /lampPositions/.test(worldJs) && /tunnelPointLights/.test(worldJs) && /PointLight\(0xff9b38/.test(worldJs));
// strip comments so wording like "(NO ugly white speed lines)" never trips the guard
const deComment = (t) => t
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');
const codeNoComments = [html, css, ...Object.values(srcText)].map(deComment);
check('no radial speed-line overlay in markup/styles/code',
  !codeNoComments.some((t) => /speed[-_ ]?lines?|speedlines|motion[-_ ]?lines?|radial[-_ ]?streak|conic-gradient/i.test(t)));
check('one custom grade pass after HDR bloom (no speed-line / afterimage FX passes)',
  !/ShaderPass|FilmPass|AfterimagePass/.test(mainJs) && /UnrealBloomPass/.test(mainJs)
  && /new GradePass\(\)/.test(mainJs) && /class GradePass extends Pass/.test(srcText['grade.js'] || '')
  && /linearToSRGB\(apexACES/.test(srcText['grade.js'] || ''));
check('cockpit is a 3D viewmodel rig parented to the camera (no flat PNG overlay)',
  /class GoProCockpit/.test(srcText['cockpit.js'] || '') && /this\.camera\.add\(rig\)/.test(srcText['cockpit.js'] || '')
  && !/cockpit-img|mtb_pov_cockpit|cockpit-wrap/.test(html + css + mainJs));
check('cockpit steering rotates the bar about the head-tube axis + arm IK',
  /steerGroup\.rotation\.y\s*=\s*this\.steerAngle/.test(srcText['cockpit.js'] || '') && /solveTwoBone/.test(srcText['cockpit.js'] || '')
  && /levers\[0\]\.rotation\.y\s*=\s*-squeeze/.test(srcText['cockpit.js'] || ''));
check('sky PMREM environment feeds PBR reflections',
  /PMREMGenerator/.test(mainJs) && /scene\.environment\s*=/.test(mainJs) && /environmentIntensity/.test(mainJs));
check('air pitch control on jumps (W nose down / S nose up)',
  /airPitch/.test(srcText['physics.js'] || '') && /pitchCmd/.test(srcText['physics.js'] || ''));
// ---- v5: terrain fun (uphill pinches, rollers, crest launches, shared ramps) ----
const physJs = srcText['physics.js'] || '';
check('physics reads the real spline slope (climbs slow the bike, no 0.02 floor)',
  /const slopeDown = -sample\.tangent\.y;/.test(physJs) && !/Math\.max\(0\.02,/.test(physJs));
check('crest launch: the line\'s own vertical curvature pops the bike into the air',
  /Crest launch/.test(physJs) && /dropAway/.test(physJs) && /events\.popped = true/.test(physJs));
check('clean landing on a downslope, casing a flat scrubs speed',
  /landSlope/.test(physJs) && /events\.perfect/.test(physJs) && /caseLoss/.test(physJs));
check('climbs never stall: jogging-speed floor + rider push on a pinch',
  /minClimbSpeed/.test(physJs) && /slopeDown < -0\.0[0-9]+/.test(physJs));
check('kicker profile shared by physics and the world mesh (mesh == physics)',
  /export function kickerProfile/.test(trackJs) && /kickerProfile\(k,/.test(worldJs) && /progress > 0\.86/.test(physJs));
check('kicker ramps fall to trail level at their edges (lateral mask, no floating slabs)',
  /KICKER_EDGE_W/.test(worldJs) && /KICKER_HALF_W/.test(worldJs) && /smoothstep\(KICKER_HALF_W, KICKER_EDGE_W/.test(worldJs));
check('ramp lip stripe + HUD grade readout',
  /lipMat/.test(worldJs) && /id="grade-val"/.test(html) && /grade-val/.test(srcText['hud.js'] || '') && /physics\.grade/.test(srcText['hud.js'] || ''));
// ---- v4: mobile support + credits + realism extras ---------------------------
check('quality tiers: detectQuality + pixel budget + MSAA composer buffer + adaptive resolution',
  /import \{ detectQuality, pixelRatioFor \} from '\.\/quality\.js'/.test(mainJs)
  && /samples:\s*this\.quality\.msaa/.test(mainJs) && /_adaptResolution\(dt\)/.test(mainJs)
  && /presets|PRESETS|dprCap/.test(srcText['quality.js'] || '') && /tier/.test(mainJs));
check('mobile: touch UI in markup (steer, brake, hop, boost, tuck, pause, rotate hint)',
  /id="touch-layer"/.test(html) && ['left', 'right', 'brake', 'hop', 'boost', 'tuck'].every((a) => new RegExp(`data-touch="${a}"`).test(html))
  && /id="btn-pause-touch"/.test(html) && /id="rotate-hint"/.test(html)
  && /class TouchControls/.test(srcText['touch.js'] || '') && /touchControls\.attach\(\)/.test(mainJs));
check('mobile: swipe steering + flick-to-hop + analog steer axis into physics',
  /pointermove/.test(srcText['touch.js'] || '') && /input\.hop = true/.test(srcText['touch.js'] || '')
  && /steerAxis/.test(srcText['touch.js'] || '') && /steerAxis/.test(srcText['physics.js'] || ''));
check('mobile: touch styles only shown on touch devices (body.has-touch), safe-area insets',
  /body\.has-touch #touch-layer/.test(css) && /env\(safe-area-inset-left\)/.test(css) && /touch-action:\s*none/.test(css));
check('mobile: viewport-fit cover + web manifest + resize/orientation handling',
  /viewport-fit=cover/.test(html) && /rel="manifest"/.test(html) && existsSync(path.join(ROOT, 'manifest.webmanifest'))
  && /orientationchange/.test(mainJs) && /visualViewport/.test(mainJs));
check('credits: Developed by Amitabh Kumar linked to LinkedIn in every overlay',
  (html.match(/Developed by <a href="https:\/\/www\.linkedin\.com\/in\/kamitabh\/" target="_blank" rel="noopener noreferrer">Amitabh Kumar<\/a>/g) || []).length >= 3
  && /<meta name="author" content="Amitabh Kumar"/.test(html));
check('realism pass: eye adaptation, bounce fill, 16x anisotropy, dithered 8-bit output',
  /_eyeExp/.test(mainJs) && /bounceLight/.test(mainJs) && /_applyAnisotropy/.test(mainJs) && /d1 - d2\) \/ 255\.0/.test(srcText['grade.js'] || ''));
// ---- v6: ultra-real colour grading (camera pipeline inside the one GradePass) ----
const gradeJs = srcText['grade.js'] || '';
check('grade: linear-space white balance before the filmic tone map (not a display-space guess)',
  /hdr\.r \*= 1\.0 \+ 0\.105 \* uTemp/.test(gradeJs) && /hdr\.b \*= 1\.0 - 0\.145 \* uTemp/.test(gradeJs)
  && gradeJs.indexOf('uTemp') < gradeJs.indexOf('linearToSRGB(apexACES'));
check('grade: micro-contrast (luma high-pass) + halation (warm highlight bleed)',
  /uSharpen/.test(gradeJs) && /float hp = dot\(hdr - blur, LUMA\)/.test(gradeJs)
  && /uHalation/.test(gradeJs) && /clamp\(s1 - 0\.55/.test(gradeJs) && /uSharpen\.value = sharpen/.test(mainJs));
check('grade: vibrance + three-way split toning (shadow / mid / highlight)',
  /uVibrance/.test(gradeJs) && /mix\(vec3\(luma0\), col, vib\)/.test(gradeJs)
  && /uMidTint/.test(gradeJs) && /midW/.test(gradeJs) && /g\.uMidTint\.value\.setRGB/.test(mainJs)
  && /g\.uVibrance\.value = vibrance/.test(mainJs));
check('grade: clip-free filmic S-curve anchored at 0 and 1',
  /float sAmt = clamp\(\(uContrast - 1\.0\) \* 2\.6 \+ uFilmic/.test(gradeJs)
  && /vec3 sCol = col \* col \* \(3\.0 - 2\.0 \* col\)/.test(gradeJs) && /hdr\.r \*= 1\.0 \+ 0\.105/.test(gradeJs));
check('grade: lens barrel distortion with sensor crop (never samples outside the frame)',
  /float rn = sqrt\(r2 \* 0\.5\)/.test(gradeJs) && /vec2 duv = 0\.5 \+ c \* \(1\.0 - uDistort \* \(1\.0 - rn \* rn\)\)/.test(gradeJs));
check('grade: gaussian (two-hash) sensor grain, still shadow-weighted',
  /\(g1 \+ g2 - 1\.0\) \* uGrain \* \(1\.0 - luma2 \* 0\.75\)/.test(gradeJs));
check('grade: per-biome recipes carry the new parameters',
  ['vibrance', 'filmic', 'sharpen', 'halation', 'distort', 'mTint'].every((k) => (mainJs.match(new RegExp(`\\b${k}`, 'g')) || []).length >= 4)
  && (mainJs.match(/mTint: \[/g) || []).length === 4);
check('grade QA hook: debugGrade overrides single uniforms for A/B testing',
  /this\.debugGrade = null/.test(mainJs) && /if \(this\.debugGrade\)/.test(mainJs));
const alphaTests = (worldJs.match(/alphaTest:\s*0\.45/g) || []).length;
const transpFalse = (worldJs.match(/transparent:\s*false/g) || []).length;
const depthWriteTrue = (worldJs.match(/depthWrite:\s*true/g) || []).length;
const foliageMats = (worldJs.match(/= makeFoliageMat\('assets\/tex\//g) || []).length;
const foliageBuilds = (worldJs.match(/^    buildInst\(/gm) || []).length;
check('foliage materials keep alphaTest 0.45 / transparent:false / depthWrite:true', alphaTests >= 2 && transpFalse >= 3 && depthWriteTrue >= 3 && foliageMats === 5 && foliageBuilds === 5, `${alphaTests}/${transpFalse}/${depthWriteTrue}, ${foliageMats} mats, ${foliageBuilds} instanced meshes`);
check('foliage uses crossed-quad InstancedMesh with 3:4 trees and 1:1 ferns/bushes',
  /createCrossedQuadGeometry\(0\.75,\s*1\.0\)/.test(worldJs) && /createCrossedQuadGeometry\(1\.0,\s*1\.0\)/.test(worldJs) && /InstancedMesh/.test(worldJs));
check('unified stitched terrain: one cross-section profile, every strip samples it',
  /getProfileHeightOffset\(sample, u\)/.test(trackJs) && (worldJs.match(/this\.track\.getWorldPoint\(sample,/g) || []).length >= 3);
check('PCFSoftShadowMap enabled', /shadowMap\.enabled\s*=\s*true/.test(mainJs) && /PCFSoftShadowMap/.test(mainJs));
check('2048 shadow map with rider-following frustum', /SHADOW_SIZE\s*=\s*2048/.test(mainJs) && /_updateSunShadow\(pos, sample\)/.test(mainJs) && /sunLight\.target\.position\.set/.test(mainJs));
check('biome transition strips use blended material at 25% and 68%', /createBlendMaterial\(/.test(worldJs) && /iS1\s*=\s*Math\.floor\(N \* 0\.25\)/.test(worldJs) && /iS2\s*=\s*Math\.floor\(N \* 0\.684\)/.test(worldJs) && /aBlend/.test(worldJs));
check('horizon ring is fog-free and hand-tinted', /this\.ringMat[\s\S]{0,240}fog:\s*false/.test(worldJs) && /ringMat\.color\.copy/.test(worldJs));
check('cliff outcrops use cliff_rock.png', /cliff_rock\.png/.test(worldJs) && /_buildCliffOutcrops/.test(worldJs));

// 6. gameplay simulation ---------------------------------------------------------------
try {
  const { DownhillTrack, BIOMES } = await import('../src/track.js');
  const { BikePhysics } = await import('../src/physics.js');
  const track = new DownhillTrack();
  check('line length ~4.2 km', track.totalLength > 4000 && track.totalLength < 4400, track.totalLength.toFixed(1) + ' m');
  check('4 biome bands at 25 / 50 / 68 %', BIOMES.map((b) => `${b.startT}-${b.endT}`).join(' ') === '0-0.25 0.25-0.5 0.5-0.68 0.68-1');
  const snowK = track.kickers.filter((k) => k.style === 'snow').length;
  check('19 kicker ramps (5 snow + 14 timber)', track.kickers.length === 19 && snowK === 5 && track.kickers.filter((k) => k.style === 'wood').length === 14);
  let badRamp = 0;
  for (const k of track.kickers) {
    const sEnd = k.t * track.totalLength + k.len;
    // the ramp must sit on descending ground and its landing zone must be descending too
    if (track.sampleAtS(k.t * track.totalLength - 1).tangent.y > 0.02) badRamp++;
    if (track.sampleAtS(sEnd + 18).tangent.y > 0.005 || track.sampleAtS(sEnd + 35).tangent.y > 0.005) badRamp++;
  }
  check('every kicker stands on a descent and lands on the backside (never on a climb)', badRamp === 0, `${badRamp} bad`);
  let maxCurv = 0, bad2 = 0;
  for (const s of track.samples) {
    if (![s.pos.x, s.pos.y, s.pos.z, s.curvature, s.halfW, s.bank].every(Number.isFinite)) bad2++;
    maxCurv = Math.max(maxCurv, Math.abs(s.curvature));
  }
  check('samples finite', bad2 === 0);
  check('curvature bounded (R >= 90 m so every sweep is rideable wide)', maxCurv < 1 / 90, 'Rmin ' + (1 / maxCurv).toFixed(0) + ' m');
  const drop = track.samples[0].pos.y - track.samples[track.sampleCount].pos.y;
  check('net drop is 555 m across one authored elevation profile', drop > 545 && drop < 565, drop.toFixed(1) + ' m');
  // real climbing: stretches steeper than 5 % uphill, peaks past 8 %
  let climbSamples = 0, maxClimb = 0, crested = 0;
  for (const sm of track.samples) {
    if (sm.tangent.y > 0.05) climbSamples++;
    maxClimb = Math.max(maxClimb, sm.tangent.y);
  }
  for (let i = 0; i + 4 <= track.sampleCount; i++) {
    if (track.samples[i].tangent.y - track.samples[i + 4].tangent.y > 0.14) crested++;
  }
  const climbMetres = climbSamples * (track.totalLength / (track.sampleCount + 1));
  check('uphill sections exist (>= 400 m above 5 % grade, peaks >= 8 %)', climbMetres > 400 && maxClimb > 0.08, `${climbMetres.toFixed(0)} m climbing, peak ${(maxClimb * 100).toFixed(1)} %`);
  check('convex crests exist for automatic launches', crested >= 10, `${crested} crest samples`);

  // watertight seam: height offset is continuous across the road edge
  let seamJump = 0, nanProfile = 0;
  for (let i = 0; i < track.sampleCount; i += 7) {
    const s = track.samples[i];
    for (const side of [-1, 1]) {
      const a = track.getProfileHeightOffset(s, side * (s.halfW - 0.001));
      const b = track.getProfileHeightOffset(s, side * (s.halfW + 0.001));
      if (!Number.isFinite(a) || !Number.isFinite(b)) nanProfile++;
      seamJump = Math.max(seamJump, Math.abs(a - b));
    }
  }
  check('road edges and terrain share exact seam vertices (jump < 1 cm)', nanProfile === 0 && seamJump < 0.01, (seamJump * 1000).toFixed(2) + ' mm');

  // autopilot: full run with a lateral PD controller, tucking the whole way
  const ph = new BikePhysics(track);
  ph.reset(0);
  const dt = 1 / 120;
  let t = 0, landed = 0, bounced = 0, maxAir = 0, maxU = 0, popped = 0, perfect = 0, splits = [0, 0, 0, 0];
  while (!ph.finished && t < 400) {
    const cmd = -(ph.u * 0.6 + ph.vLat * 0.26);
    const ev = ph.update(dt, { forward: true, brake: false, left: cmd < -0.08, right: cmd > 0.08, boost: false, hop: false });
    if (ev.bounced) bounced++;
    if (ev.popped) popped++;
    if (ev.landed) { landed++; maxAir = Math.max(maxAir, ev.airTime); if (ev.perfect) perfect++; }
    maxU = Math.max(maxU, Math.abs(ph.u));
    splits[track.getBiomeAt(ph.s / track.totalLength).id] += dt;
    t += dt;
  }
  check('autopilot finishes the 4.2 km line', ph.finished, ph.finished ? `${t.toFixed(1)} s` : 'did not finish');
  check('finish time 120-175 s', t > 120 && t < 175, t.toFixed(1) + ' s');
  check('spends time in all four biomes', splits.every((v) => v > 10), splits.map((v) => v.toFixed(0)).join('/') + ' s');
  check('top speed 90-106 km/h (never above the 29.5 m/s cap)', ph.topSpeedKmh > 90 && ph.topSpeedKmh <= 29.5 * 3.6 + 0.01, ph.topSpeedKmh.toFixed(1) + ' km/h');
  check('kickers launch the bike (>= 12 landings, max air > 1.0 s)', landed >= 12 && maxAir > 1.0, `${landed} landings, ${maxAir.toFixed(2)} s`);
  check('crests launch the bike by themselves (>= 3 automatic pops)', popped >= 3, `${popped} pops`);
  check('most landings are clean downslope stomps (>= 80 %)', perfect / Math.max(1, landed) >= 0.8, `${perfect}/${landed}`);
  check('holds the line without wall bounces', bounced === 0 && maxU < 0.6, `max |u| ${maxU.toFixed(2)} m`);

  // climbs bleed speed: no pedalling up THE WALL (canyon, ~1.36-1.46 km)
  {
    const c = new BikePhysics(track);
    c.reset(0.318);
    c.speed = 26;
    let started = false, vStart = 0, vEnd = 0, gradeMin = 0;
    for (let i = 0; i < 120 * 10; i++) {
      c.update(dt, { forward: false, brake: false, left: false, right: false, boost: false, hop: false });
      gradeMin = Math.min(gradeMin, c.grade);
      if (!started && c.s >= 0.322 * track.totalLength) { started = true; vStart = c.speed; }
      if (started && c.s >= 0.338 * track.totalLength) { vEnd = c.speed; break; }
    }
    check('climbs bleed speed (no pedalling on the canyon wall)', vEnd < vStart - 1.5 && gradeMin < -0.05, `${(vStart * 3.6).toFixed(0)} -> ${(vEnd * 3.6).toFixed(0)} km/h, grade ${(gradeMin * 100).toFixed(1)} %`);
  }
  // a crawling rider runs the bike up the pinch instead of stalling
  {
    const d = new BikePhysics(track);
    d.reset(0.322);
    d.speed = 5;
    let minV = 99, reached = false;
    for (let i = 0; i < 120 * 60; i++) {
      d.update(dt, { forward: false, brake: false, left: false, right: false, boost: false, hop: false });
      if (d.s > 0.322 * track.totalLength + 10) minV = Math.min(minV, d.speed);
      if (d.s > 0.343 * track.totalLength) { reached = true; break; }
    }
    check('uphill pinch never stalls the rider (jogging floor 2.6 m/s, keeps moving)', reached && minV >= 2.5, `min ${minV.toFixed(2)} m/s`);
  }

  // bunny hop: Space on flat snow at 15 m/s
  {
    const h = new BikePhysics(track);
    h.reset(0.05);
    h.speed = 15;
    let air = 0, hopAir = 0;
    for (let i = 0; i < 360; i++) {
      h.update(dt, { forward: false, brake: false, left: false, right: false, boost: false, hop: i === 2 });
      if (!h.grounded) air++;
      hopAir = Math.max(hopAir, h.airTime);
    }
    check('bunny hop gives a crisp arc (0.5-0.9 s at 15 m/s)', hopAir > 0.5 && hopAir < 0.9, hopAir.toFixed(2) + ' s');
  }
  // brake: from 22 m/s, 1.2 s of braking drops speed sharply
  {
    const b = new BikePhysics(track);
    b.reset(0.34);
    b.speed = 22;
    let v0 = b.speed;
    for (let i = 0; i < 144; i++) b.update(dt, { forward: false, brake: true, left: false, right: false, boost: false, hop: false });
    check('hydraulic brake scrubs speed fast (>= 35% in 1.2 s at 22 m/s)', (v0 - b.speed) / v0 > 0.35, `${(v0 * 3.6).toFixed(0)} -> ${(b.speed * 3.6).toFixed(0)} km/h`);
  }
} catch (e) {
  if (String(e && e.message).includes("Cannot find package 'three'")) {
    console.log('  skip gameplay simulation (run "npm install" once so Node can resolve three)');
  } else {
    bad('gameplay simulation threw: ' + (e && e.stack ? e.stack : e));
  }
}

console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} check(s) failed.\n`);
process.exit(failures === 0 ? 0 : 1);
