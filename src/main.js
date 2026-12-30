import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

import { DownhillTrack, BIOMES } from './track.js';
import { ApexWorld } from './world.js';
import { BikePhysics } from './physics.js';
import { GoProCockpit } from './cockpit.js';
import { TrailParticles } from './particles.js';
import { BikeAudio } from './audio.js';
import { GameHUD } from './hud.js';

const BEST_TIME_KEY = 'apex_descent_best_time_v2';

// Biome atmosphere presets — NOTE Zone 3 Tunnel is DARK CHARCOAL (#121110), ZERO yellow fog blowout!
const ATMOSPHERE = [
  // 0: Glacier Peak (crisp bright cold alpine overcast)
  { fogHex: 0xb7c6d4, fogDensity: 0.00145, sunInt: 1.95, hemiInt: 1.25, sunHex: 0xf4f8ff, hemiSky: 0xcbd9ea, hemiGnd: 0x6f7f8c, exposure: 1.02 },
  // 1: Canyon Highway (cool dramatic overcast mountain pass)
  { fogHex: 0x9aa9b6, fogDensity: 0.00120, sunInt: 1.80, hemiInt: 1.05, sunHex: 0xf5f2ea, hemiSky: 0xb6c5d4, hemiGnd: 0x4b534d, exposure: 1.00 },
  // 2: Mountain Tunnel (dark cool interior so discrete sodium PointLights pop cleanly!)
  { fogHex: 0x131110, fogDensity: 0.00520, sunInt: 0.06, hemiInt: 0.11, sunHex: 0x302820, hemiSky: 0x26201a, hemiGnd: 0x141210, exposure: 0.98 },
  // 3: Root Singletrack (misty moody Pacific Northwest dark pine forest)
  { fogHex: 0x7e8d84, fogDensity: 0.00660, sunInt: 1.55, hemiInt: 0.88, sunHex: 0xdfe8df, hemiSky: 0x9db2a5, hemiGnd: 0x2f3b2a, exposure: 0.97 },
];

class ApexDescentGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.state = 'start'; // 'start' | 'playing' | 'paused' | 'finish'
    this.runTime = 0;

    this.input = { forward: false, brake: false, left: false, right: false, boost: false, hop: false };
    this._setupRenderer();
    this._setupSceneAndLights();

    this.track = new DownhillTrack();
    this.world = new ApexWorld(this.scene, this.track);
    this.physics = new BikePhysics(this.track);
    this.cockpit = new GoProCockpit(this.camera);
    this.particles = new TrailParticles(this.scene);
    this.audio = new BikeAudio();
    this.hud = new GameHUD((zoneIdx) => this.jumpToBiome(zoneIdx));

    this._bindEvents();
    this._updateBestLine();

    this.clock = new THREE.Clock();
    this.debugFreeze = false; // QA hook: hold the simulation while still rendering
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
    document.getElementById('overlay-start').classList.remove('visible');
    document.getElementById('overlay-finish').classList.remove('visible');
    document.getElementById('overlay-pause').classList.remove('visible');
    this.clock.getDelta();
  }

  _setupRenderer() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Real-time PCF soft shadows from a lightweight rider-following sun frustum
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(82, window.innerWidth / window.innerHeight, 0.15, 3400);

    // Subtle selective bloom (high threshold 1.08, low strength 0.22 -> NEVER washes out tunnel!)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene || new THREE.Scene(), this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.22,  // strength
      0.42,  // radius
      1.08   // threshold
    );
    this.composer.addPass(this.bloomPass);
  }

  _setupSceneAndLights() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xb7c6d4, 0.00145);

    // Re-bind RenderPass to real scene
    this.composer.passes[0].scene = this.scene;

    this.hemiLight = new THREE.HemisphereLight(0xcbd9ea, 0x6f7f8c, 1.25);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xf4f8ff, 1.95);
    this.sunLight.position.set(180, 260, -140);
    this.scene.add(this.sunLight);

    // ---- Rider-following shadow rig ---------------------------------------
    // 2048 x 2048 map over a small (+/- 44 m) ortho box: about 4.3 cm per texel,
    // crisp cliff / tree / guardrail / kicker shadows at one extra depth pass.
    this.SHADOW_HALF = 44;
    this.SHADOW_SIZE = 2048;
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
      switch (e.code) {
        case 'KeyW': case 'ArrowUp':    this.input.forward = down; break;
        case 'KeyS': case 'ArrowDown':  this.input.brake = down; break;
        case 'KeyA': case 'ArrowLeft':  this.input.left = down; break;
        case 'KeyD': case 'ArrowRight': this.input.right = down; break;
        case 'ShiftLeft': case 'ShiftRight': this.input.boost = down; break;
        case 'Space':
          if (down) this.input.hop = true;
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

    document.getElementById('btn-start').addEventListener('click', () => this.startRun(0));
    document.getElementById('btn-restart').addEventListener('click', () => this.startRun(0));
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-reset-top').addEventListener('click', () => this.startRun(0));

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
    });
  }

  startRun(startT = 0) {
    this.audio.init();
    this.audio.resume();
    this.physics.reset(startT);
    this.runTime = 0;
    this.state = 'playing';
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
    this.physics.reset(t);
    this.state = 'playing';
    document.getElementById('overlay-start').classList.remove('visible');
    document.getElementById('overlay-finish').classList.remove('visible');
    document.getElementById('overlay-pause').classList.remove('visible');
    const b = BIOMES[zoneIdx];
    this.hud.showToast(`${b.code} · ${b.name}`, 1.6);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      document.getElementById('overlay-pause').classList.add('visible');
    } else if (this.state === 'paused') {
      this.state = 'playing';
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

  _updateAtmosphere(t) {
    const weights = this.track.getBiomeWeights(t);
    const fogCol = new THREE.Color(0, 0, 0);
    const sunCol = new THREE.Color(0, 0, 0);
    const skyCol = new THREE.Color(0, 0, 0);
    const gndCol = new THREE.Color(0, 0, 0);
    const tmp = new THREE.Color();

    let fogD = 0, sunI = 0, hemiI = 0, exp = 0;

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
    }

    this.scene.fog.color.copy(fogCol);
    this.scene.fog.density = fogD;
    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = sunI;
    this.hemiLight.color.copy(skyCol);
    this.hemiLight.groundColor.copy(gndCol);
    this.hemiLight.intensity = hemiI;
    this.renderer.toneMappingExposure = exp;

    return weights[2]; // tunnelWeight
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());

    if (this.state === 'playing' && !this.debugFreeze) {
      this.runTime += dt;
      const ev = this.physics.update(dt, this.input);
      this.input.hop = false; // consume single-frame hop trigger

      if (ev.newBiome) {
        this.hud.showToast(`${ev.newBiome.code} · ${ev.newBiome.name}`, 2.0);
      }
      if (ev.landed) {
        this.audio.playLandingThud(this.physics.landingDip);
        if (ev.airTime >= 0.55) {
          this.hud.showToast(`AIRTIME  ${ev.airTime.toFixed(1)}s`, 1.4);
        }
      }
      if (ev.finished) {
        this._onFinish();
      }
    }

    const { pos, sample } = this.physics.getWorldPosition();
    const biome = this.track.getBiomeAt(sample.t);
    const tunnelWeight = this._updateAtmosphere(sample.t);
    this._updateSunShadow(pos, sample);
    const lampProximity = this.world.update(pos, sample.s, tunnelWeight, this.track.getBiomeWeights(sample.t));

    this.cockpit.update(dt, this.physics, pos, sample, biome, tunnelWeight, lampProximity);
    this.particles.update(dt, pos, sample, biome, this.physics.speed);
    this.audio.update(dt, this.physics, biome);
    this.hud.update(dt, this.runTime, sample.t, biome, this.physics);

    this.composer.render();
  }
}

window.__apex = new ApexDescentGame();
