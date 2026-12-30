#!/usr/bin/env node
// APEX DESCENT v2 project self-check (no test framework): `npm test`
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

console.log('\nAPEX DESCENT v2 project check\n');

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
check('no post-process speed/vignette FX pass (only RenderPass + bloom)',
  !/ShaderPass|FilmPass|AfterimagePass/.test(mainJs) && /UnrealBloomPass/.test(mainJs));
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
  check('six kickers (3 snow + 3 wooden)', track.kickers.length === 6 && track.kickers.filter((k) => k.style === 'snow').length === 3);
  let maxCurv = 0, bad2 = 0;
  for (const s of track.samples) {
    if (![s.pos.x, s.pos.y, s.pos.z, s.curvature, s.halfW, s.bank].every(Number.isFinite)) bad2++;
    maxCurv = Math.max(maxCurv, Math.abs(s.curvature));
  }
  check('samples finite', bad2 === 0);
  check('curvature bounded (R >= 90 m so every sweep is rideable wide)', maxCurv < 1 / 90, 'Rmin ' + (1 / maxCurv).toFixed(0) + ' m');
  const drop = track.samples[0].pos.y - track.samples[track.sampleCount].pos.y;
  check('one continuous descent (500-600 m drop)', drop > 500 && drop < 600, drop.toFixed(0) + ' m');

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
  let t = 0, landed = 0, bounced = 0, maxAir = 0, maxU = 0, splits = [0, 0, 0, 0];
  while (!ph.finished && t < 400) {
    const cmd = -(ph.u * 0.6 + ph.vLat * 0.26);
    const ev = ph.update(dt, { forward: true, brake: false, left: cmd < -0.08, right: cmd > 0.08, boost: false, hop: false });
    if (ev.bounced) bounced++;
    if (ev.landed) { landed++; maxAir = Math.max(maxAir, ev.airTime); }
    maxU = Math.max(maxU, Math.abs(ph.u));
    splits[track.getBiomeAt(ph.s / track.totalLength).id] += dt;
    t += dt;
  }
  check('autopilot finishes the 4.2 km line', ph.finished, ph.finished ? `${t.toFixed(1)} s` : 'did not finish');
  check('finish time 120-175 s', t > 120 && t < 175, t.toFixed(1) + ' s');
  check('spends time in all four biomes', splits.every((v) => v > 10), splits.map((v) => v.toFixed(0)).join('/') + ' s');
  check('top speed 90-106 km/h (never above the 29.5 m/s cap)', ph.topSpeedKmh > 90 && ph.topSpeedKmh <= 29.5 * 3.6 + 0.01, ph.topSpeedKmh.toFixed(1) + ' km/h');
  check('kickers launch the bike (>= 5 landings, max air > 0.9 s)', landed >= 5 && maxAir > 0.9, `${landed} landings, ${maxAir.toFixed(2)} s`);
  check('holds the line without wall bounces', bounced === 0 && maxU < 0.6, `max |u| ${maxU.toFixed(2)} m`);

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
