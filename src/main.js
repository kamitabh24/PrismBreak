import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GradePass } from './grade.js';

import { DownhillTrack, BIOMES } from './track.js';
import { ApexWorld } from './world.js';
import { BikePhysics } from './physics.js';
import { GoProCockpit } from './cockpit.js';
import { TrailParticles } from './particles.js';
import { BikeAudio } from './audio.js';
import { GameHUD } from './hud.js';
import { detectQuality, pixelRatioFor } from './quality.js';
import { TouchControls } from './touch.js';

const LANDMARK_CALLOUTS = [
  ['wall',    0.320, 0.328, 'THE WALL  ·  90M CLIMB · PEDAL HARD!'],
  ['arch1',   0.367, 0.375, 'GRANITE ARCH  ·  FULL SEND!'],
  ['wfall',   0.383, 0.391, 'CANYON WATERFALL  ·  MIST SPRAY'],
  ['shed',    0.484, 0.491, 'ROCKFALL GALLERY  ·  TUNNEL AHEAD'],
  ['chicane', 0.604, 0.613, 'KEEP RIGHT  ·  TUNNEL WORKZONE'],
  ['forestL', 0.688, 0.696, 'ROOT SINGLETRACK  ·  HEADLIGHT ON'],
  ['cedar1',  0.759, 0.767, 'FALLEN CEDAR ARCH  ·  DUCK!'],
  ['bridge',  0.818, 0.826, 'NORTH SHORE  ·  CREEK BRIDGE'],
];

const BEST_TIME_KEY = 'apex_descent_best_time_v2';

// Biome atmosphere presets — NOTE Zone 3 Tunnel is DARK CHARCOAL (#121110), ZERO yellow fog blowout!
// Besides light + fog, each preset carries its colour-grade recipe used by GradePass:
//   env      sky-environment (IBL) strength   contrast / saturation   temp (-1 cold .. +1 warm)
//   lift     black point lift                sTint / hTint = additive split-tone (shadows / highlights), display space 0..1
//   vignette lens vignette                   grain  sensor grain
//   bounce   upward bounce fill (light bounced off snow / rock onto the bike and under the cliffs)
const ATMOSPHERE = [
  // 0: Glacier Peak (crisp bright cold alpine overcast): glacial blue shadows, clean luminous snow
  { fogHex: 0xb9c9d8, fogDensity: 0.00145, sunInt: 2.10, hemiInt: 1.14, sunHex: 0xf4f8ff, hemiSky: 0xd0deef, hemiGnd: 0x738492, exposure: 1.08, bounce: 0.48,
    env: 0.48, contrast: 1.13, filmic: 0.17, saturation: 1.04, vibrance: 0.26, temp: -0.18, tint: 0.0, lift: 0.009,
    sTint: [0.002, 0.018, 0.058], mTint: [0.003, 0.004, 0.005], hTint: [0.036, 0.018, -0.004], vignette: 0.26, grain: 0.020, sharpen: 0.34, halation: 0.58, distort: 0.022,
    hiDesat: 0.28, shDens: 0.12, fShift: 0.05 },
  // 1: Canyon Highway (dramatic overcast pass): deep slate shadows against warm ochre granite
  { fogHex: 0xaab7c2, fogDensity: 0.00120, sunInt: 2.42, hemiInt: 1.12, sunHex: 0xf7f3eb, hemiSky: 0xc5d3e0, hemiGnd: 0x545d56, exposure: 1.26, bounce: 0.24,
    env: 0.54, contrast: 1.15, filmic: 0.18, saturation: 1.06, vibrance: 0.32, temp: 0.09, tint: 0.0, lift: 0.010,
    sTint: [0.000, 0.018, 0.044], mTint: [0.014, 0.008, 0.000], hTint: [0.044, 0.024, 0.000], vignette: 0.30, grain: 0.024, sharpen: 0.34, halation: 0.52, distort: 0.020,
    hiDesat: 0.24, shDens: 0.15, fShift: 0.12 },
  // 2: Mountain Tunnel (dark cool interior so discrete sodium PointLights & wet asphalt pop cleanly!):
  //    rich golden sodium highlights, deep cool-shadowed charcoal concrete, heavy vignette
  { fogHex: 0x131110, fogDensity: 0.00520, sunInt: 0.06, hemiInt: 0.14, sunHex: 0x302820, hemiSky: 0x2a231c, hemiGnd: 0x161311, exposure: 1.18, bounce: 0.00,
    env: 0.07, contrast: 1.16, filmic: 0.18, saturation: 1.04, vibrance: 0.16, temp: 0.12, tint: 0.0, lift: 0.006,
    sTint: [0.000, 0.010, 0.026], mTint: [0.020, 0.012, 0.002], hTint: [0.068, 0.030, 0.000], vignette: 0.46, grain: 0.038, sharpen: 0.28, halation: 0.22, distort: 0.024,
    hiDesat: 0.34, shDens: 0.18, fShift: 0.00 },
  // 3: Root Singletrack (misty Pacific Northwest deep pine forest): emerald shadows, warm canopy shafts
  { fogHex: 0x899990, fogDensity: 0.00660, sunInt: 2.15, hemiInt: 1.24, sunHex: 0xe2ece0, hemiSky: 0xaabca9, hemiGnd: 0x364632, exposure: 1.26, bounce: 0.12,
    env: 0.54, contrast: 1.12, filmic: 0.16, saturation: 1.10, vibrance: 0.30, temp: -0.02, tint: 0.025, lift: 0.012,
    sTint: [0.000, 0.020, 0.028], mTint: [0.006, 0.014, 0.002], hTint: [0.048, 0.034, -0.004], vignette: 0.34, grain: 0.026, sharpen: 0.36, halation: 0.56, distort: 0.022,
    hiDesat: 0.22, shDens: 0.16, fShift: 0.26 },
];

class ApexDescentGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.state = 'start'; // 'start' | 'playing' | 'paused' | 'finish'
    this.runTime = 0;

    // Device capability tier: high (desktop) / mobile (phone, tablet) / low (small phones)
    this.quality = detectQuality();
    document.documentElement.dataset.quality = this.quality.tier;

    this.input = { forward: false, brake: false, left: false, right: false, boost: false, hop: false, steerAxis: 0 };
    this.keys = { forward: false, brake: false, left: false, right: false, boost: false };
    this.steerAxis = 0;
    this._fogCol = new THREE.Color();
    this._sunCol = new THREE.Color();
    this._skyCol = new THREE.Color();
    this._gndCol = new THREE.Color();
    this._tmpCol = new THREE.Color();
    this._setupRenderer();
    this._setupSceneAndLights();

    this.track = new DownhillTrack();
    this.world = new ApexWorld(this.scene, this.track);
    this.physics = new BikePhysics(this.track);
    this.cockpit = new GoProCockpit(this.camera, this.scene);
    this.particles = new TrailParticles(this.scene);
    this.audio = new BikeAudio();
    this.hud = new GameHUD((zoneIdx) => this.jumpToBiome(zoneIdx));

    // Touch UI only when the primary pointer is a finger (phones, tablets)
    this.touchControls = new TouchControls(this);
    if (this.quality.isTouch) this.touchControls.attach();

    this._applyAnisotropy();
    this._bindEvents();
    this._updateBestLine();

    this.clock = new THREE.Clock();
    this.debugFreeze = false; // QA hook: hold the simulation while still rendering
    this.debugGrade = null;   // QA hook: { uHalation: 0 } overrides grade uniforms after the biome blend
    this.setShadows = (on) => { this.sunLight.castShadow = !!on; }; // QA hook
    this._animate();
  }

  // ---------------------------------------------------------------------------
  // QA / debug hooks (window.__apex). debugJump(t, speed) teleports the rider to
  // a fraction of the line with a given speed; set __apex.debugFreeze = true to
  // hold the simulation while the scene keeps rendering.
  // ---------------------------------------------------------------------------
  debugJump(t, speed = 16, u = 0) {
    this.physics.reset(t);
    this.physics.s = t * this.track.totalLength;
    this.physics.speed = speed;
    this.physics.u = u;
    this.physics.lastBiomeId = this.track.getBiomeAt(t).id;
    this.state = 'playing';
    this.runTime = 0;
    this._snapExposure = true;
    document.body.classList.remove('paused');
    document.getElementById('overlay-start').classList.remove('visible');
    document.getElementById('overlay-finish').classList.remove('visible');
    document.getElementById('overlay-pause').classList.remove('visible');
    this.clock.getDelta();
  }

  _setupRenderer() {
    const q = this.quality;
    // antialias: false on the default framebuffer: the scene renders into the HDR
    // composer buffer instead, and that buffer carries MSAA (q.msaa samples), so
    // edges are smoothed where the pixels are actually produced.
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(pixelRatioFor(q, window.innerWidth, window.innerHeight));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Real-time PCF soft shadows from a lightweight rider-following sun frustum
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(82, window.innerWidth / window.innerHeight, 0.15, 3400);

    // A lost WebGL context (backgrounded tab on a phone, GPU reset) should say so
    // instead of leaving a frozen frame with no explanation.
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.hud?.showToast('GRAPHICS RESET — REOPEN THE TAB', 4);
    }, false);
  }

  /**
   * Post chain: RenderPass renders the scene into a linear HDR half-float buffer,
   * UnrealBloomPass adds optical bloom on that HDR buffer, and GradePass does
   * exposure -> ACES tone map -> sRGB -> colour grade -> vignette -> grain.
   */
  _setupPostFX() {
    // HDR half-float targets with MSAA (4x desktop, 2x mobile, off on low tier).
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      samples: this.quality.msaa,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rt.texture.name = 'ApexComposer.rt1';
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(64, 64),
      0.28,  // strength
      0.54,  // radius
      0.96   // threshold
    );
    this.composer.addPass(this.bloomPass);
    this.gradePass = new GradePass();
    this.composer.addPass(this.gradePass);
    this._applyComposerSize();
  }

  /**
   * Size everything from the CSS viewport: renderer, composer, bloom, camera.
   * Pixel ratio comes from the quality tier (DPR cap + pixel budget) times the
   * adaptive scale, so a mid-range phone can drop resolution instead of frames.
   */
  _applyComposerSize() {
    const w = Math.max(2, window.innerWidth);
    const h = Math.max(2, window.innerHeight);
    const pr = pixelRatioFor(this.quality, w, h) * (this._adaptiveScale || 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const bs = this.quality.bloomScale || 1;
    this.bloomPass.setSize(Math.max(2, w * pr * bs), Math.max(2, h * pr * bs));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Adaptive resolution: if a phone cannot hold a playable frame rate at the
   * tier's pixel ratio, step the internal resolution down (never below 0.6x).
   * Disabled with ?fixed=1 and while QA frame-freeze is active.
   */
  _adaptResolution(dt) {
    if (this.quality.fixedResolution) return;
    if (this.debugFreeze || document.hidden) { this._perfT = 0; this._perfN = 0; return; }
    if (this.state !== 'playing') { this._perfT = 0; this._perfN = 0; return; }
    this._perfT = (this._perfT || 0) + dt;
    this._perfN = (this._perfN || 0) + 1;
    if (this._perfT < 2.5) return;
    const avg = this._perfT / this._perfN;
    this._perfT = 0; this._perfN = 0;
    const scale = this._adaptiveScale || 1;
    if (avg > 1 / 26 && scale > 0.61) {
      this._adaptiveScale = Math.max(0.6, scale * 0.84);
      this._applyComposerSize();
    }
  }

  /** Max anisotropic filtering on every material texture the scene owns. */
  _applyAnisotropy() {
    const max = Math.min(this.quality.anisotropy || 8, this.renderer.capabilities.getMaxAnisotropy());
    const seen = new Set();
    const bump = (tex) => {
      if (!tex || !tex.isTexture || seen.has(tex)) return;
      seen.add(tex);
      if (tex.anisotropy >= max) return;
      tex.anisotropy = max;
      // Re-upload only textures that already have pixels; a texture still loading
      // (or an empty placeholder) picks the value up on its first upload.
      if (tex.image) tex.needsUpdate = true;
    };
    this.scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        for (const k in mat) {
          const v = mat[k];
          if (v && v.isTexture) bump(v);
        }
        if (mat.uniforms) for (const k in mat.uniforms) {
          const v = mat.uniforms[k] && mat.uniforms[k].value;
          if (v && v.isTexture) bump(v);
        }
      }
    });
  }

  /**
   * Image-based lighting: the same 360° alpine sky texture the dome uses is
   * pre-filtered once into a PMREM environment map. Every PBR material (wet
   * tunnel asphalt, guardrail, chrome fork stanchions, the cockpit) now picks up
   * sky reflections instead of relying on flat hemisphere fill alone.
   */
  _setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const tex = new THREE.TextureLoader().load('assets/sky/alpine_sky.jpg', (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      const envRT = pmrem.fromEquirectangular(t);
      this.scene.environment = envRT.texture;
      this.scene.environmentIntensity = ATMOSPHERE[0].env;
      this.envReady = true;
      pmrem.dispose();
    });
    tex.colorSpace = THREE.SRGBColorSpace;
  }

  _setupSceneAndLights() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xb7c6d4, 0.00145);
    // The cockpit rig is parented to the camera, so the camera must be in the scene graph.
    this.scene.add(this.camera);
    this._setupPostFX();
    this._setupEnvironment();

    this.hemiLight = new THREE.HemisphereLight(0xcbd9ea, 0x6f7f8c, 1.25);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xf4f8ff, 1.95);
    this.sunLight.position.set(180, 260, -140);
    this.scene.add(this.sunLight);

    // Bounce fill: light coming back UP off the snow, rock and asphalt onto the
    // undersides of the bike, arms and cliffs. No shadows, blended per biome.
    this.bounceLight = new THREE.DirectionalLight(0xdbe6f2, 0.4);
    this.bounceLight.position.set(-0.18, -1.0, 0.32);
    this.scene.add(this.bounceLight);
    this.scene.add(this.bounceLight.target);

    // ---- Rider-following shadow rig ---------------------------------------
    // 2048 x 2048 map over a small (+/- 44 m) ortho box: about 4.3 cm per texel,
    // crisp cliff / tree / guardrail / kicker shadows at one extra depth pass.
    this.SHADOW_HALF = 44;
    this.SHADOW_SIZE = 2048;
    // Phones and small devices get a smaller shadow map and a tighter frustum
    // (the same 2048 default is kept for desktops).
    if (this.quality.shadowHalf) this.SHADOW_HALF = this.quality.shadowHalf;
    if (this.quality.shadowSize) this.SHADOW_SIZE = this.quality.shadowSize;
    // High midday sun (~64 deg elevation): shadows stay short and grounded under
    // trees, rails, rocks and kickers instead of blacking out whole canyon stretches.
    this.sunDir = new THREE.Vector3(0.30, 0.90, -0.32).normalize(); // from scene toward the sun
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.SHADOW_SIZE, this.SHADOW_SIZE);
    const sc = this.sunLight.shadow.camera;
    sc.left = -this.SHADOW_HALF;
    sc.right = this.SHADOW_HALF;
    sc.top = this.SHADOW_HALF;
    sc.bottom = -this.SHADOW_HALF;
    sc.near = 20;
    sc.far = 340;
    sc.updateProjectionMatrix();
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.05;
    this.sunLight.shadow.radius = 1.6;
    this.scene.add(this.sunLight.target);
  }

  // Keep the shadow frustum centred slightly ahead of the rider and snapped to
  // the shadow texel grid so shadows do not shimmer as the bike moves.
  _updateSunShadow(pos, sample) {
    const ahead = 17;
    const cx = pos.x + sample.tangent.x * ahead;
    const cz = pos.z + sample.tangent.z * ahead;
    const texel = (this.SHADOW_HALF * 2) / this.SHADOW_SIZE * 4;
    const sx = Math.round(cx / texel) * texel;
    const sz = Math.round(cz / texel) * texel;
    const d = 165;
    this.sunLight.target.position.set(sx, pos.y, sz);
    this.sunLight.position.set(sx + this.sunDir.x * d, pos.y + this.sunDir.y * d, sz + this.sunDir.z * d);
    this.sunLight.target.updateMatrixWorld();
  }

  _bindEvents() {
    const setKey = (e, down) => {
      if (down && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
        if (this.state === 'playing') e.preventDefault();
      }
      if (e.repeat && e.code === 'Space') return;
      switch (e.code) {
        case 'KeyW': case 'ArrowUp':    this.keys.forward = down; break;
        case 'KeyS': case 'ArrowDown':  this.keys.brake = down; break;
        case 'KeyA': case 'ArrowLeft':  this.keys.left = down; break;
        case 'KeyD': case 'ArrowRight': this.keys.right = down; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.boost = down; break;
        case 'Space':
          if (down) this.input.hop = true;
          break;
        case 'KeyL':
          if (down && this.state === 'playing') {
            const next = !this.cockpit.headlightOn;
            this.cockpit.headlightOverride = next;
            this.hud.showToast(next ? 'HEADLIGHT · ON' : 'HEADLIGHT · OFF', 1.1);
          }
          break;
        case 'KeyR':
          if (down && this.state === 'playing') {
            this.physics.respawnAtCheckpoint();
            this.hud.showToast('CHECKPOINT RESPAWN', 1.2);
          }
          break;
        case 'Escape':
          if (down) this.togglePause();
          break;
        case 'Digit1': if (down) this.jumpToBiome(0); break;
        case 'Digit2': if (down) this.jumpToBiome(1); break;
        case 'Digit3': if (down) this.jumpToBiome(2); break;
        case 'Digit4': if (down) this.jumpToBiome(3); break;
      }
    };

    window.addEventListener('keydown', (e) => setKey(e, true));
    window.addEventListener('keyup',   (e) => setKey(e, false));

    document.getElementById('btn-start').addEventListener('click', (e) => { e.currentTarget.blur(); this.startRun(0); });
    document.getElementById('btn-restart').addEventListener('click', (e) => { e.currentTarget.blur(); this.startRun(0); });
    document.getElementById('btn-resume').addEventListener('click', (e) => { e.currentTarget.blur(); this.togglePause(); });
    document.getElementById('btn-reset-top').addEventListener('click', (e) => { e.currentTarget.blur(); this.startRun(0); });

    // ---- viewport changes: resize, rotation, mobile URL-bar show/hide ------
    this._resizeQueued = false;
    const queueResize = () => {
      if (this._resizeQueued) return;
      this._resizeQueued = true;
      requestAnimationFrame(() => {
        this._resizeQueued = false;
        this._applyComposerSize();
      });
    };
    window.addEventListener('resize', queueResize);
    window.addEventListener('orientationchange', () => {
      setTimeout(queueResize, 120);
      setTimeout(queueResize, 420);
    });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', queueResize);

    // ---- leaving the tab: release every input and pause a live run ----------
    const letGo = () => {
      for (const k of Object.keys(this.keys)) this.keys[k] = false;
      this.input.hop = false;
      if (this.touchControls.enabled) this.touchControls.releaseAll();
    };
    window.addEventListener('blur', letGo);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        letGo();
        if (this.state === 'playing') this.togglePause();
      }
    });
  }

  startRun(startT = 0) {
    this.audio.init();
    this.audio.resume();
    this.audio.setMuted(false);
    this.physics.reset(startT);
    this.runTime = 0;
    this.state = 'playing';
    this._seenLandmarks = new Set();
    this._snapExposure = true;
    this.touchControls.releaseAll();
    document.body.classList.remove('paused');
    document.getElementById('overlay-start').classList.remove('visible');
    document.getElementById('overlay-finish').classList.remove('visible');
    document.getElementById('overlay-pause').classList.remove('visible');
    const b = this.track.getBiomeAt(startT);
    this.hud.showToast(`${b.code} · ${b.name}`, 1.8);
  }

  jumpToBiome(zoneIdx) {
    const startTs = [0.02, 0.30, 0.54, 0.75];
    const t = startTs[zoneIdx] ?? 0.02;
    this.audio.init();
    this.audio.resume();
    this.audio.setMuted(false);
    this.physics.reset(t);
    this.state = 'playing';
    this._snapExposure = true;
    this._seenLandmarks = new Set();
    this.touchControls.releaseAll();
    document.body.classList.remove('paused');
    document.getElementById('overlay-start').classList.remove('visible');
    document.getElementById('overlay-finish').classList.remove('visible');
    document.getElementById('overlay-pause').classList.remove('visible');
    const b = BIOMES[zoneIdx];
    this.hud.showToast(`${b.code} · ${b.name}`, 1.6);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.audio.setMuted(true);
      document.body.classList.add('paused');
      for (const k of Object.keys(this.keys)) this.keys[k] = false;
      this.touchControls.releaseAll();
      document.getElementById('overlay-pause').classList.add('visible');
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.audio.setMuted(false);
      document.body.classList.remove('paused');
      document.getElementById('overlay-pause').classList.remove('visible');
      this.clock.getDelta();
    }
  }

  _updateBestLine() {
    const best = Number(localStorage.getItem(BEST_TIME_KEY) || 0);
    const el = document.getElementById('best-run-line');
    el.textContent = best > 0 ? `BEST DESCENT TIME: ${GameHUD.formatTime(best)}` : 'FIRST DESCENT — SET YOUR RECORD';
  }

  _onFinish() {
    this.state = 'finish';
    this.audio.setMuted(true);
    this.touchControls.releaseAll();
    let best = Number(localStorage.getItem(BEST_TIME_KEY) || 0);
    if (best === 0 || this.runTime < best) {
      best = this.runTime;
      localStorage.setItem(BEST_TIME_KEY, String(best));
    }
    document.getElementById('fin-time').textContent  = GameHUD.formatTime(this.runTime);
    document.getElementById('fin-speed').textContent = `${Math.round(this.physics.topSpeedKmh)} KM/H`;
    document.getElementById('fin-air').textContent   = `${this.physics.maxAirTime.toFixed(1)} s`;
    document.getElementById('fin-best').textContent  = GameHUD.formatTime(best);
    document.getElementById('overlay-finish').classList.add('visible');
    this._updateBestLine();
  }

  _updateAtmosphere(t, dt = 0) {
    const weights = this.track.getBiomeWeights(t);
    const fogCol = this._fogCol.setRGB(0, 0, 0);
    const sunCol = this._sunCol.setRGB(0, 0, 0);
    const skyCol = this._skyCol.setRGB(0, 0, 0);
    const gndCol = this._gndCol.setRGB(0, 0, 0);
    const tmp    = this._tmpCol;

    let fogD = 0, sunI = 0, hemiI = 0, exp = 0, env = 0, bounce = 0;
    let contrast = 0, sat = 0, temp = 0, tint = 0, lift = 0, vig = 0, grain = 0;
    let vibrance = 0, filmic = 0, sharpen = 0, halation = 0, distort = 0;
    let hiDesat = 0, shDens = 0, fShift = 0;
    let sr = 0, sg = 0, sb = 0, mr = 0, mg = 0, mb = 0, hr = 0, hg = 0, hb = 0;

    for (let i = 0; i < 4; i++) {
      const w = weights[i];
      const a = ATMOSPHERE[i];
      fogCol.add(tmp.setHex(a.fogHex).multiplyScalar(w));
      sunCol.add(tmp.setHex(a.sunHex).multiplyScalar(w));
      skyCol.add(tmp.setHex(a.hemiSky).multiplyScalar(w));
      gndCol.add(tmp.setHex(a.hemiGnd).multiplyScalar(w));
      fogD  += a.fogDensity * w;
      sunI  += a.sunInt * w;
      hemiI += a.hemiInt * w;
      exp   += a.exposure * w;
      env   += a.env * w;
      bounce += a.bounce * w;
      contrast += a.contrast * w;
      sat      += a.saturation * w;
      temp     += a.temp * w;
      tint     += a.tint * w;
      lift     += a.lift * w;
      vig      += a.vignette * w;
      grain    += a.grain * w;
      vibrance += a.vibrance * w;
      filmic   += a.filmic * w;
      sharpen  += a.sharpen * w;
      halation += a.halation * w;
      distort  += a.distort * w;
      hiDesat  += a.hiDesat * w;
      shDens   += a.shDens * w;
      fShift   += a.fShift * w;
      sr += a.sTint[0] * w; sg += a.sTint[1] * w; sb += a.sTint[2] * w;
      mr += a.mTint[0] * w; mg += a.mTint[1] * w; mb += a.mTint[2] * w;
      hr += a.hTint[0] * w; hg += a.hTint[1] * w; hb += a.hTint[2] * w;
    }

    this.scene.fog.color.copy(fogCol);
    this.scene.fog.density = fogD;
    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = sunI;
    this.hemiLight.color.copy(skyCol);
    this.hemiLight.groundColor.copy(gndCol);
    this.hemiLight.intensity = hemiI;
    this.bounceLight.intensity = bounce;
    this.scene.environmentIntensity = env;

    // Eye adaptation: the camera's "iris" follows the biome exposure with a lag,
    // slower into the dark tunnel than back out into daylight, so leaving the
    // tunnel gives a short natural over-bright settle instead of a hard cut.
    if (this._eyeExp === undefined || this._snapExposure) {
      this._eyeExp = exp;
      this._snapExposure = false;
    } else if (dt > 0) {
      const rate = exp < this._eyeExp ? 1.4 : 3.8;
      this._eyeExp += (exp - this._eyeExp) * (1 - Math.exp(-rate * dt));
    }
    const exposure = this._eyeExp;

    this.renderer.toneMappingExposure = exposure;

    // colour grade (display space, see grade.js)
    const g = this.gradePass.uniforms;
    g.uExposure.value = exposure;
    g.uContrast.value = contrast;
    g.uSaturation.value = sat;
    g.uVibrance.value = vibrance;
    g.uFilmic.value = filmic;
    g.uTemp.value = temp;
    g.uTint.value = tint;
    g.uLift.value = lift;
    g.uVignette.value = vig;
    g.uGrain.value = grain;
    g.uSharpen.value = sharpen;
    g.uHalation.value = halation;
    g.uDistort.value = distort;
    g.uHighlightDesat.value = hiDesat;
    g.uShadowDensity.value = shDens;
    g.uForestShift.value = fShift;
    g.uShadowTint.value.setRGB(sr, sg, sb);
    g.uMidTint.value.setRGB(mr, mg, mb);
    g.uHighTint.value.setRGB(hr, hg, hb);
    // QA override: force individual grade uniforms (used to A/B a single stage)
    if (this.debugGrade) {
      for (const key of Object.keys(this.debugGrade)) {
        if (g[key]) g[key].value = this.debugGrade[key];
      }
    }
    this._tunnelWeight = weights[2];

    return weights[2]; // tunnelWeight
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());

    if (this.state === 'playing' && !this.debugFreeze) {
      this.runTime += dt;

      // Compose keyboard + touch into one input snapshot for this frame.
      if (this.touchControls.enabled) {
        this.touchControls.update(dt);
        this.touchControls.apply(this, this.keys);
      } else {
        const k = this.keys;
        this.steerAxis = (k.right ? 1 : 0) - (k.left ? 1 : 0);
        this.input.left = k.left; this.input.right = k.right;
        this.input.brake = k.brake; this.input.forward = k.forward; this.input.boost = k.boost;
      }
      this.input.steerAxis = this.steerAxis;

      const ev = this.physics.update(dt, this.input);
      this.input.hop = false; // consume single-frame hop trigger

      if (ev.newBiome) {
        this.hud.showToast(`${ev.newBiome.code} · ${ev.newBiome.name}`, 2.0);
      }
      if (ev.launched) {
        this.audio.playLaunchPop(ev.popped ? 0.85 : 0.7);
        if (ev.popped) this.hud.showToast('CREST LAUNCH!', 1.0);
      }
      if (ev.bounced) {
        this.audio.playBounce();
      }
      if (ev.closeCall) {
        this.audio.playWhoosh(760);
        this.hud.showToast('CLOSE CALL  ·  FLOW +', 1.2);
      }
      if (ev.landed) {
        this.audio.playLandingThud(this.physics.landingDip);
        this.particles.burst(
          this.physics.getWorldPosition().pos,
          this.track.getBiomeAt(this.physics.s / this.track.totalLength).id,
          this.physics.landingDip
        );
        if (ev.whipStomped) {
          this.audio.playWhoosh(840);
          this.hud.showToast(`SICK WHIP  ·  ${ev.airTime.toFixed(1)}s AIR  ·  SPRINT +`, 1.8);
        } else if (ev.airTime >= 1.15) {
          this.hud.showToast(
            `BIG AIR  ${ev.airTime.toFixed(1)}s` + (ev.perfect ? '  ·  STOMPED  ·  SPRINT +' : '  ·  CASED'),
            1.7
          );
        } else if (ev.airTime >= 0.55) {
          this.hud.showToast(
            ev.perfect
              ? `PERFECT LANDING  ·  ${ev.airTime.toFixed(1)}s AIR  ·  SPRINT +`
              : `AIRTIME  ${ev.airTime.toFixed(1)}s  ·  CASED`,
            1.5
          );
        } else if (ev.perfect) {
          this.hud.showToast('CLEAN LANDING', 0.9);
        }
      }
      if (ev.finished) {
        this._onFinish();
      }
    }

    const { pos, sample } = this.physics.getWorldPosition();
    const biome = this.track.getBiomeAt(sample.t);
    const tunnelWeight = this._updateAtmosphere(sample.t, this.debugFreeze ? 0 : dt);
    this._updateSunShadow(pos, sample);
    this._gradeTime = (this._gradeTime || 0) + dt;
    const lampProximity = this.world.update(pos, sample.s, tunnelWeight, this.track.getBiomeWeights(sample.t), this._gradeTime, this.physics.height, sample, this.sunLight.color);
    const gu = this.gradePass.uniforms;
    gu.uTime.value = this._gradeTime;
    gu.uWarmWash.value = tunnelWeight * (0.30 + lampProximity * 0.60);
    gu.uAberration.value = 0.0012 + Math.min(0.0016, this.physics.speed * 0.00007);
    gu.uEdgeSoftness.value = THREE.MathUtils.clamp((this.physics.speed - 17.0) / 13.0, 0, 1) * 0.45;
    gu.uAnamorphic.value = 0.14 + tunnelWeight * 0.28;
    // Gentle optical mist bloom right beside the Canyon Waterfall (t=0.388) or North-Shore Creek (t=0.822)
    const nearWf = Math.exp(-Math.pow((sample.t - 0.388) / 0.012, 2));
    const nearCk = Math.exp(-Math.pow((sample.t - 0.822) / 0.012, 2));
    const mistTarget = Math.min(0.65, nearWf * 0.62 + nearCk * 0.46 + (biome.id === 3 ? 0.08 : 0.0));
    this._lensMist = THREE.MathUtils.damp(this._lensMist || 0, mistTarget, mistTarget > (this._lensMist || 0) ? 5.0 : 1.4, dt);
    gu.uLensMist.value = this._lensMist;

    this.cockpit.update(dt, this.physics, pos, sample, biome, tunnelWeight, lampProximity);
    // Spray tire roost when carving hard or locking brakes at speed
    if (this.state === 'playing' && !this.debugFreeze && this.physics.grounded && this.physics.speed > 9.5) {
      const roostForce = Math.max(Math.abs(this.physics.steer) - 0.36, this.physics.braking ? 0.58 : 0);
      if (roostForce > 0.05 && Math.random() < dt * 28) {
        this.particles.roost(pos, sample, this.physics.steer, Math.min(1, roostForce * 1.4));
      }
      // Expedition landmark callouts (once per run)
      const seen = this._seenLandmarks || (this._seenLandmarks = new Set());
      const curT = sample.t;
      for (let ci = 0; ci < LANDMARK_CALLOUTS.length; ci++) {
        const [id, t0, t1, txt] = LANDMARK_CALLOUTS[ci];
        if (curT >= t0 && curT <= t1 && !seen.has(id)) {
          seen.add(id);
          this.audio.playWhoosh(580);
          this.hud.showToast(txt, 1.8);
        }
      }
    }
    this.particles.update(dt, pos, sample, biome, this.physics.speed);
    this.audio.update(dt, this.physics, biome, tunnelWeight, lampProximity);
    this.hud.update(dt, this.runTime, sample.t, biome, this.physics, this.track, sample, pos);

    this.composer.render();
    this._adaptResolution(dt);
  }
}

window.__apex = new ApexDescentGame();
