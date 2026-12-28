/*
 * Ridge Runner - game orchestration.
 *
 * Boots Three.js, builds the world, then runs the state machine:
 * menu -> countdown -> race -> finished, with pause and a results panel.
 * Input: keyboard and touch. HUD text, audio and camera all hang off here.
 */
(function (root) {
  "use strict";
  var AR = root.AR;
  var T = root.THREE;
  var doc = root.document;
  var clamp = AR.clamp, lerp = AR.lerp, formatTime = AR.formatTime;
  var COURSE = AR.COURSE;
  var LAPS = COURSE.laps;

  var dom = {};
  var renderer, path, course, world, carApi, hud, car, camera;
  var hint = -1;
  var camPos = null, camTarget = null, desiredPos = null, desiredTarget = null;
  var sunProj = null, camFwdTmp = null;
  var camInit = false, curFov = 62;
  var lastNow = 0, time = 0;
  var CAMS = ["Chase", "Close", "Hood", "Cinematic"];
  var postfx = null; // EffectComposer pipeline on desktop, null on touch / if it fails

  // final colour grade in display space: small radial speed blur, unsharp
  // clarity, chromatic fringe, volumetric sun shafts (god rays), filmic contrast,
  // lift/gamma/gain, teal-peach split tone, film grain + dither and a
  // speed-reactive vignette.
  var GradeShader = {
    uniforms: {
      tDiffuse: { value: null },
      uVig: { value: 0.34 },
      uSat: { value: 1.2 },
      uCon: { value: 1.12 },
      uSpeed: { value: 0.0 },
      uAb: { value: 0.006 },
      uSunUV: { value: { x: 0.5, y: 0.5 } },
      uSunVis: { value: 0.0 },
      uTime: { value: 0.0 },
      uTexel: { value: new T.Vector2(1 / 1280, 1 / 720) },
      uGamma: { value: 1.03 },
      uGain: { value: new T.Vector3(1.015, 1.015, 1.02) },
      uLift: { value: new T.Vector3(0.012, 0.018, 0.034) },
      uSharpen: { value: 0.16 },
    },
    vertexShader: [
      "varying vec2 vUv;",
      "void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    ].join("\n"),
    fragmentShader: [
      "uniform sampler2D tDiffuse;",
      "uniform float uVig, uSat, uCon, uSpeed, uAb, uSunVis, uTime, uGamma, uSharpen;",
      "uniform vec2 uSunUV, uTexel;",
      "uniform vec3 uGain, uLift;",
      "varying vec2 vUv;",
      "void main(){",
      "  vec2 dir = vUv - 0.5;",
      "  float dist = length(dir);",
      "  // a touch of edge stretch at speed (the camera motion blur pass does the rest)",
      "  float blur = uSpeed * 0.026 * smoothstep(0.08, 0.55, dist);",
      "  vec3 col = vec3(0.0);",
      "  for (int i = 0; i < 5; i++) {",
      "    float t = (float(i) - 2.0) * 0.5;",
      "    col += texture2D(tDiffuse, vUv - dir * blur * t).rgb;",
      "  }",
      "  col /= 5.0;",
      "  // unsharp clarity: recover the micro contrast the bloom softens",
      "  vec3 nb = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb",
      "          + texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;",
      "  col = clamp(col + (col - nb * 0.25) * uSharpen, 0.0, 1.5);",
      "  // finer fringe at full speed, a hint of chromatic split on the edges",
      "  float ab = uAb * (0.4 + uSpeed * 0.6) * dist * dist * 4.0;",
      "  col.r = mix(col.r, texture2D(tDiffuse, vUv + dir * ab).r, 0.8);",
      "  col.b = mix(col.b, texture2D(tDiffuse, vUv - dir * ab).b, 0.8);",
      "  // volumetric sun shafts: march toward the sun's screen position and collect the bright sky",
      "  if (uSunVis > 0.01) {",
      "    vec2 sdir = (uSunUV - vUv) * 0.62;",
      "    vec3 rays = vec3(0.0);",
      "    for (int j = 1; j <= 10; j++) {",
      "      float tj = float(j) / 10.0;",
      "      vec2 sp = vUv + sdir * tj;",
      "      vec3 sc = texture2D(tDiffuse, sp).rgb;",
      "      float br = max(0.0, dot(sc, vec3(0.299, 0.587, 0.114)) - 0.76);",
      "      rays += sc * br * (1.0 - tj * 0.65);",
      "    }",
      "    col += rays * uSunVis * 0.05 * vec3(1.0, 0.82, 0.58);",
      "  }",
      "  // filmic contrast around mid grey, then display lift/gamma/gain",
      "  col = clamp((col - 0.5) * uCon + 0.5, 0.0, 1.0);",
      "  col = pow(max(col, vec3(0.0)), vec3(1.0 / uGamma));",
      "  col = col * uGain + uLift * (1.0 - col);",
      "  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));",
      "  col = mix(vec3(l), col, uSat);",
      "  // dusk split tone: blue-violet shadows, warm peach highlights",
      "  col += vec3(0.016, 0.028, 0.068) * (1.0 - l) * (1.0 - l);",
      "  col += vec3(0.05, 0.016, 0.0) * smoothstep(0.5, 1.0, l);",
      "  // fine film grain plus a sub-LSB dither so gradients never band",
      "  float gr = fract(sin(dot(vUv + fract(uTime) * 0.37, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;",
      "  col += gr * 0.02;",
      "  col += (fract(sin(dot(gl_FragCoord.xy, vec2(0.2432, 0.7719)) + uTime) * 43758.5453) - 0.5) / 255.0;",
      "  // speed-reactive vignette",
      "  vec2 q = vUv - 0.5;",
      "  float v = 1.0 - dot(q, q) * uVig * 2.1;",
      "  col *= clamp(v, 0.0, 1.0);",
      "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
      "}",
    ].join("\n"),
  };

  /* --------------------------- graphics tiers --------------------------- */

  // Every tier can be switched live from the menu or the pause screen. Terrain
  // and forest density are baked while loading, so Ultra and Performance also
  // change how much gets built on the next load (the note under the buttons
  // says so).
  var TIERS = {
    ultra: {
      label: "Ultra", blurb: "2x pixels, 3k shadows, full mirrors, thicker mist",
      pixelCap: 2.0, budget: 4200000, minPr: 0.8,
      shadow: 3072, planar: "full", particles: 1.15,
      postfx: true, bloom: 0.5, ssao: 1.05, motion: 0.66,
    },
    high: {
      label: "High", blurb: "Full post chain, half-res mirrors, 2k shadows",
      pixelCap: 1.75, budget: 2600000, minPr: 0.75,
      shadow: 2048, planar: "half", particles: 1.0,
      postfx: true, bloom: 0.45, ssao: 1.0, motion: 0.62,
    },
    balanced: {
      label: "Balanced", blurb: "No post chain or mirrors, shadows and mist kept",
      pixelCap: 1.15, budget: 1400000, minPr: 0.75,
      shadow: 1536, planar: "off", particles: 0.75,
      postfx: false,
    },
    performance: {
      label: "Performance", blurb: "Low resolution, no shadows, no mist",
      pixelCap: 0.85, budget: 700000, minPr: 0.6,
      shadow: 0, planar: "off", particles: 0,
      postfx: false,
    },
  };
  var TIER_ORDER = ["ultra", "high", "balanced", "performance"];

  function tier() { return TIERS[state.quality] || TIERS.high; }

  /** First visit: guess a tier from the GPU string, core count and memory. */
  function pickQuality() {
    if (state.isTouch) return "balanced";
    try {
      var gl = renderer.getContext();
      var ext = gl.getExtension("WEBGL_debug_renderer_info");
      var name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
      if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return "balanced";
      if (/rtx|radeon rx|apple m[1-9]|iris xe|arc a|radeon pro/i.test(name)) return "ultra";
      if (/intel.*(hd|uhd) graphics/i.test(name)) return "balanced";
    } catch (err) {}
    var cores = (root.navigator && root.navigator.hardwareConcurrency) || 4;
    var mem = (root.navigator && root.navigator.deviceMemory) || 0;
    if (cores >= 8 && (mem === 0 || mem >= 8)) return "ultra";
    if (cores <= 4 || (mem && mem <= 4)) return "balanced";
    return "high";
  }

  /* --------------------------- loading screen --------------------------- */

  var TIPS = [
    "Cold tyres, damp tarmac: steer before the apex, not at it.",
    "R puts you back on the road without losing your lap.",
    "Space is the handbrake: a quick tap rotates the car into a hairpin.",
    "The lake side is open in Sport mode. Grass is slow, water is slower.",
    "C cycles chase, close, hood and cinematic cameras.",
    "Easy in, fast out: brake in a straight line, squeeze the throttle at the apex.",
  ];
  var loader = {
    target: 0, shown: 0, done: false, failed: false, startedAt: 0, lastT: 0, raf: 0,
    tipTimer: 0, tipIndex: 0, el: null, pct: null, fill: null, step: null, tip: null, bar: null,
    minMs: 900, onDone: null,
  };

  function loaderInit() {
    loader.el = doc.getElementById("panel");
    loader.pct = doc.getElementById("loadPct");
    loader.fill = doc.getElementById("loadFill");
    loader.step = doc.getElementById("loadStep");
    loader.tip = doc.getElementById("loadTip");
    loader.bar = doc.getElementById("loadBar");
    loader.startedAt = root.performance ? root.performance.now() : Date.now();
    loader.tipIndex = Math.floor(Math.random() * TIPS.length);
    if (loader.tip) loader.tip.textContent = TIPS[loader.tipIndex];
  }

  function loaderNow() { return root.performance ? root.performance.now() : Date.now(); }

  function loaderPaint() {
    if (!loader.pct) return;
    var p = Math.round(loader.shown);
    if (loader.pct.textContent !== p + "%") loader.pct.textContent = p + "%";
    if (loader.fill) loader.fill.style.transform = "scaleX(" + (loader.shown / 100).toFixed(4) + ")";
    if (loader.bar) loader.bar.setAttribute("aria-valuenow", String(p));
  }

  function loaderLoop() {
    loader.raf = 0;
    if (loader.failed) return;
    var now = loaderNow();
    var dt = Math.min(0.12, Math.max(0.001, (now - loader.lastT) / 1000));
    loader.lastT = now;
    // frame-rate independent ease toward the real figure, so the count never jumps
    var k = 1 - Math.exp(-dt * 6.5);
    loader.shown += (loader.target - loader.shown) * k;
    if (loader.target - loader.shown < 0.08) loader.shown = loader.target;
    if (loader.shown > loader.target) loader.shown = loader.target;
    loaderPaint();
    // rotate the tip while the loader is on screen
    loader.tipTimer += dt;
    if (loader.tip && loader.tipTimer > 3.4 && !loader.done) {
      loader.tipTimer = 0;
      loader.tipIndex = (loader.tipIndex + 1) % TIPS.length;
      (function (tip, idx) {
        tip.classList.add("is-swap");
        root.setTimeout(function () {
          tip.textContent = TIPS[idx];
          tip.classList.remove("is-swap");
        }, 300);
      })(loader.tip, loader.tipIndex);
    }
    if (loader.done && loader.shown >= 99.95) { loaderFinish(); return; }
    loader.raf = root.requestAnimationFrame(loaderLoop);
  }

  /** Set the real progress figure (0..100) and the stage label. */
  function loaderSet(pct, label) {
    if (loader.failed) return;
    if (pct > loader.target) loader.target = Math.min(100, pct);
    if (label && loader.step && loader.step.textContent !== label) loader.step.textContent = label;
    if (!loader.raf) {
      loader.lastT = loaderNow();
      loader.raf = root.requestAnimationFrame(loaderLoop);
    }
  }

  function loaderFinish() {
    if (loader.raf) { root.cancelAnimationFrame(loader.raf); loader.raf = 0; }
    if (loader.fill) loader.fill.style.transform = "scaleX(1)";
    if (loader.pct) loader.pct.textContent = "100%";
    if (loader.step) loader.step.textContent = "Ready";
    var cb = loader.onDone;
    loader.onDone = null;
    if (cb) cb();
  }

  /** Ease to 100%, honour a short minimum hold, then call cb. */
  function loaderComplete(cb) {
    loader.onDone = cb;
    var waitMs = Math.max(0, loader.minMs - (loaderNow() - loader.startedAt));
    root.setTimeout(function () {
      if (loader.failed) return;
      loader.done = true;
      loader.target = 100;
      if (!loader.raf) {
        loader.lastT = loaderNow();
        loader.raf = root.requestAnimationFrame(loaderLoop);
      }
    }, waitMs);
  }

  /** Yield to the browser so the loader repaints between build stages. */
  function nextPaint() {
    return new Promise(function (res) {
      var done = false;
      function go() { if (done) return; done = true; res(); }
      if (root.requestAnimationFrame) root.requestAnimationFrame(function () { root.setTimeout(go, 0); });
      root.setTimeout(go, 120); // background tabs throttle rAF: never stall the build
    });
  }

  function wait(ms) { return new Promise(function (res) { root.setTimeout(res, ms); }); }

  /** Apply the current graphics tier: post chain, mirrors, shadows, mist, pixels. */
  function applyQuality() {
    var t = tier();
    state.perfScale = 1;
    state.adapt = 0;
    state.goodAcc = 0;
    if (t.postfx && !state.isTouch) setupPostFX();
    else postfx = null;
    if (world) {
      if (world.setPlanarQuality) world.setPlanarQuality(state.isTouch ? "off" : t.planar);
      if (world.setShadowQuality) world.setShadowQuality(state.isTouch ? 0 : t.shadow);
      if (world.setParticlesDensity) world.setParticlesDensity(state.isTouch ? 0.6 : t.particles);
      if (world.setPlanarCadence) world.setPlanarCadence(0);
      if (postfx && postfx.motion) postfx.motion.enabled = true;
    }
    // without the post chain the raw tone-mapped frame is flatter: a cheap CSS
    // grade keeps the light tiers close to the desktop look for almost no cost
    var cv = doc.getElementById("scene");
    if (cv) cv.style.filter = postfx ? "" : "saturate(1.16) contrast(1.1) brightness(0.96)";
    resize();
  }

  /**
   * Adaptive ladder when the frame rate dips. Level 0 is the tier as chosen.
   * Level 1 drops the pixel ratio to 0.78 and halves the mirror cadence.
   * Level 2 drops to 0.62, quarters the mirrors and turns motion blur off
   * (bloom, SSAO, grade, shadows and the scene itself stay: the look holds).
   * Level recovers the same way once the frame rate sits above 54 fps.
   */
  function applyAdaptive(level) {
    level = Math.max(0, Math.min(2, level | 0));
    if (level === state.adapt) return;
    state.adapt = level;
    state.perfScale = level === 0 ? 1 : (level === 1 ? 0.78 : 0.62);
    if (world && world.setPlanarCadence) world.setPlanarCadence(level);
    if (postfx && postfx.motion) postfx.motion.enabled = level < 2;
    resize();
  }

  /** Live tier change from the menu or the pause screen. */
  function setQuality(q) {
    if (!TIERS[q] || q === state.quality) return;
    state.quality = q;
    AR.writeStore("quality", q);
    applyQuality();
    if (state.phase === "paused") showPause();
    else if (state.phase === "menu") showMenu();
  }

  function setupPostFX() {
    postfx = null;
    var P = root.POSTFX;
    if (!P || state.isTouch) return; // touch devices draw straight to the canvas
    try {
      var w = root.innerWidth || 1280, h = root.innerHeight || 720;
      // 4x MSAA scene target. With a depth texture attached, the SSAO and
      // camera motion blur passes can reconstruct view-space position.
      var target = null, hasDepth = false;
      try {
        var depthTex = new T.DepthTexture(w, h);
        depthTex.minFilter = T.NearestFilter;
        depthTex.magFilter = T.NearestFilter;
        target = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4, depthTexture: depthTex });
        hasDepth = true;
      } catch (e) { target = null; hasDepth = false; }
      if (!target) {
        try { target = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 }); } catch (e2) { target = null; }
      }
      var composer = target ? new P.EffectComposer(renderer, target) : new P.EffectComposer(renderer);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      composer.addPass(new P.RenderPass(world.scene, camera));

      var qt = tier();
      var ssao = null, motion = null;
      if (hasDepth && AR.createSSAOPass) {
        try {
          ssao = AR.createSSAOPass({ radius: 1.5, bias: 0.03, intensity: qt.ssao || 1.0 });
          composer.addPass(ssao);
        } catch (e3) { ssao = null; }
      }

      var bloom = AR.createBloom(T, w, h, { strength: qt.bloom || 0.45, radius: 0.76, threshold: 0.92, knee: 0.3 });
      composer.addPass(bloom);

      if (hasDepth && AR.createMotionBlurPass) {
        try {
          motion = AR.createMotionBlurPass({ strength: qt.motion || 0.62, maxBlur: 0.03 });
          composer.addPass(motion);
        } catch (e4) { motion = null; }
      }

      composer.addPass(new P.OutputPass());
      var grade = new P.ShaderPass(GradeShader);
      grade.renderToScreen = true;
      composer.addPass(grade);
      postfx = { composer: composer, bloom: bloom, grade: grade, ssao: ssao, motion: motion, hasDepth: hasDepth };
    } catch (err) {
      postfx = null;
      state.postfxError = String((err && err.message) || err);
    }
  }

  var state = {
    phase: "loading",
    mode: "cruise",
    camMode: 0,
    lap: 1,
    laps: LAPS,
    raceTime: 0,
    lapTime: 0,
    lapTimes: [],
    prevS: 0,
    cd: 0,
    cdLabel: "",
    goTimer: 0,
    topKmh: 0,
    wrongTime: 0,
    shake: 0,
    groundY: 0,
    grade: 0,
    frame: null,
    storedBest: null,
    isTouch: false,
    // lap distance, sector splits and the delta vs the record
    lapDist: 0,
    splits: [],
    nextCp: 0,
    deltaTimer: 0,
    // graphics quality and the adaptive resolution scale
    quality: "high",
    perfScale: 1,
    adapt: 0,
    goodAcc: 0,
    frameNo: 0,
    perfAcc: 0,
    perfFrames: 0,
  };

  // sector checkpoints as a fraction of the lap
  var CP = [0.25, 0.5, 0.75];

  var keys = {};
  var touchState = { left: false, right: false, gas: false, brake: false };

  var input = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  /* ------------------------------ boot ------------------------------ */

  function detectTouch() {
    var coarse = !!(root.matchMedia && root.matchMedia("(pointer: coarse)").matches);
    var touchPoints = (root.navigator && root.navigator.maxTouchPoints) || 0;
    return coarse || touchPoints > 0;
  }

  async function init() {
    state.isTouch = detectTouch();
    var canvas = doc.getElementById("scene");
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    } catch (err) {
      showError("This browser could not start WebGL, which the 3D world needs.", err && err.message);
      return;
    }
    // the stored tier (or a guess from the GPU) decides the pixel cap, the
    // shadow size and how dense the forest gets built
    var storedQ = AR.readStore("quality", null);
    state.quality = storedQ && TIERS[storedQ] ? storedQ : pickQuality();
    var t0 = tier();
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, t0.pixelCap));
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    // the planar mirror renders draw the same scene again; refresh the shadow
    // map exactly once per frame (frame loop sets needsUpdate) instead of three
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    loaderSet(3, "Fetching the sky and textures");
    await nextPaint();

    // real file progress: 11 ground maps plus the HDRI pair count toward the bar
    var filesDone = 0, filesTotal = 13;
    function fileLoaded() {
      filesDone++;
      loaderSet(3 + 19 * Math.min(1, filesDone / filesTotal), "Fetching the sky and textures");
    }
    // fetch the CC0 ground textures and the ez-tree leaf/bark maps first (the
    // tree impostors are baked from real trees, so their maps must be decoded)
    var assets = AR.loadWorldTextures ? AR.loadWorldTextures(renderer, fileLoaded) : Promise.resolve(null);
    // the real sky: photograph dome + HDRI radiance for the environment light
    var skyJob = AR.loadSky ? AR.loadSky(renderer, { onProgress: fileLoaded }) : Promise.resolve({ ok: false });
    var res = await Promise.all([assets, waitEzTextures(), skyJob]);
    var tex = res[0], sky = res[2];

    loaderSet(24, "Shaping the mountain pass");
    await nextPaint();
    try {
      path = new AR.RacePath(COURSE.ctrl);
      course = AR.makeCourse(path);
    } catch (err) {
      showError("The world could not be built.", err && err.message);
      return;
    }

    var worldOpts = {
      low: state.isTouch || state.quality === "performance",
      ultra: state.quality === "ultra" && !state.isTouch,
      shadowSize: state.isTouch ? 0 : t0.shadow,
      tex: tex,
      sky: sky,
    };
    try {
      if (AR.createWorldGen) {
        // staged build: paint one frame between every stage so the percent is honest
        var gen = AR.createWorldGen(renderer, course, worldOpts);
        var step = gen.next();
        while (!step.done) {
          var st = step.value || {};
          loaderSet(24 + 56 * (st.p || 0), st.label || "Building the mountain pass");
          await nextPaint();
          step = gen.next();
        }
        world = step.value;
      } else {
        world = AR.createWorld(renderer, course, worldOpts);
      }
    } catch (err) {
      showError("The world could not be built.", err && err.message);
      return;
    }

    loaderSet(81, "Lighting the lake");
    await nextPaint();
    try {
      if (world.applyEnvironment) world.applyEnvironment(renderer);
      else world.scene.environment = AR.makeEnvCube();
    } catch (err) { /* the fallback environment stays */ }
    await nextPaint();

    loaderSet(86, "Building the race car");
    await nextPaint();
    try {
      carApi = AR.createCar();
      world.scene.add(carApi.group);
      // volumetric beams in the evening mist, and a soft contact shadow that
      // grounds the car on the wet tarmac
      if (!state.isTouch) {
        if (AR.makeLightCone) {
          world.cones = [];
          [-0.62, 0.62].forEach(function (cx) {
            var cone = AR.makeLightCone([1.3, 1.0, 0.68], { length: 16, nearR: 0.11, farR: 1.15, intensity: 0.4 });
            cone.position.set(cx, 0.64, 2.02);
            cone.rotation.x = 0.055; // dip the beam onto the road
            carApi.body.add(cone);
            world.cones.push(cone);
          });
        }
        if (AR.makeContactShadow) {
          var contact = AR.makeContactShadow(2.5, 5.0);
          carApi.group.add(contact);
        }
      }
      camera = world.camera;
    } catch (err) {
      showError("The car could not be built.", err && err.message);
      return;
    }
    await nextPaint();

    // shader warm-up: compile the whole scene's programs while the bar finishes,
    // so the first race frame does not hitch
    loaderSet(91, "Compiling shaders");
    await nextPaint();
    try {
      if (renderer.compileAsync) await Promise.race([renderer.compileAsync(world.scene, camera), wait(9000)]);
    } catch (err) { /* the regular first-frame compile takes over */ }

    loaderSet(97, "Warming the first frame");
    await nextPaint();
    finishBoot();
  }

  /**
   * ez-tree creates its leaf and bark textures with inline data URLs when the
   * script runs; decode them before the forest bakes its impostors, otherwise
   * the alpha-tested leaf cards would bake as empty.
   */
  function waitEzTextures() {
    var EZT = root["@dgreenheck/ez-tree"];
    if (!EZT || !EZT.Tree || !doc) return Promise.resolve();
    try {
      var probe = new EZT.Tree();
      probe.loadPreset("Pine Small");
      var maps = [];
      probe.traverse(function (o) {
        var m = o.material;
        if (m) {
          if (m.map) maps.push(m.map);
          if (m.normalMap) maps.push(m.normalMap);
          if (m.roughnessMap) maps.push(m.roughnessMap);
          if (m.aoMap) maps.push(m.aoMap);
        }
      });
      var waits = [];
      maps.forEach(function (t) {
        var img = t && t.image;
        if (img && img.complete === false) {
          waits.push(new Promise(function (res) {
            img.addEventListener("load", function () { res(); }, { once: true });
            img.addEventListener("error", function () { res(); }, { once: true });
            setTimeout(res, 6000);
          }));
        }
      });
      return Promise.all(waits);
    } catch (err) {
      return Promise.resolve();
    }
  }

  function finishBoot() {
    car = new AR.Vehicle();
    hud = AR.createHUD(course);
    camPos = new T.Vector3(); camTarget = new T.Vector3();
    desiredPos = new T.Vector3(); desiredTarget = new T.Vector3();

    bindUI();
    if (!TIERS[state.quality]) state.quality = state.isTouch ? "balanced" : "high";
    applyQuality();
    root.addEventListener("resize", resize);
    root.addEventListener("orientationchange", resize);

    state.storedBest = readBest(state.mode);
    resetCar(0);
    updateCamera(0.016, 0, true);
    state.phase = "menu";
    lastNow = root.performance ? root.performance.now() : Date.now();
    root.requestAnimationFrame(frame);

    // handle for debugging and the automated smoke test
    AR.game = {
      state: state, car: car, course: course, path: path, world: world, camera: camera,
      renderer: renderer, beginRace: beginRace, resetCar: resetCar, updateCamera: updateCamera,
      postfx: function () { return postfx; }, carApi: function () { return carApi; },
      applyQuality: applyQuality, setQuality: setQuality, tier: tier, pickQuality: pickQuality,
      applyAdaptive: applyAdaptive, loader: loader,
    };

    // let the bar ease to 100%, then swap the loader for the menu
    loaderSet(99, "Ready");
    loaderComplete(function () {
      dom.overlay.classList.remove("is-loading");
      showMenu();
    });
  }

  function showError(title, detail) {
    loader.failed = true;
    loader.done = true;
    if (loader.raf) { root.cancelAnimationFrame(loader.raf); loader.raf = 0; }
    dom.overlay.classList.remove("is-loading", "is-hidden", "is-clear");
    dom.panel.classList.remove("loader");
    dom.panel.innerHTML = '<p class="eyebrow">Unable to start</p><h1>Ridge Runner</h1><p>' + title +
      "</p><p>" + (detail ? String(detail).replace(/</g, "&lt;") : "") + "</p>";
  }

  function wireCredit() {
    var link = doc.getElementById("creditLink");
    if (!link) return;
    var url = link.getAttribute("data-url");
    if (url) link.setAttribute("href", url);
  }

  /* ------------------------------ DOM ------------------------------ */

  function cacheDom() {
    dom.hud = doc.getElementById("hud");
    dom.overlay = doc.getElementById("overlay");
    dom.panel = doc.getElementById("panel");
    dom.countdown = doc.getElementById("countdown");
    dom.vignette = doc.getElementById("vignette");
    dom.lapNum = doc.getElementById("lapNum");
    dom.lapTotal = doc.getElementById("lapTotal");
    dom.timeVal = doc.getElementById("timeVal");
    dom.timePill = doc.getElementById("timePill");
    dom.bestVal = doc.getElementById("bestVal");
    dom.modeName = doc.getElementById("modeName");
    dom.modePill = doc.querySelector(".mode-pill");
    dom.camName = doc.getElementById("camName");
    dom.wrongWay = doc.getElementById("wrongWay");
    dom.touch = doc.getElementById("touch");
    dom.lapFill = doc.getElementById("lapFill");
    dom.lapDot = doc.getElementById("lapDot");
    dom.delta = doc.getElementById("delta");
    dom.cdRing = doc.getElementById("cdRing");
    dom.cdText = doc.getElementById("cdText");
  }

  function readBest(mode) {
    var v = AR.readStore("best-" + mode, null);
    return v && typeof v.lap === "number" ? v : null;
  }

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function showOverlay(html, clear) {
    dom.panel.innerHTML = html;
    dom.overlay.classList.remove("is-hidden");
    dom.overlay.classList.toggle("is-clear", !!clear);
    // tiny rise-and-fade so loader -> menu and pause swaps feel intentional
    dom.panel.classList.remove("is-enter");
    void dom.panel.offsetWidth;
    dom.panel.classList.add("is-enter");
  }

  function hideOverlay(clear) {
    dom.overlay.classList.add("is-hidden");
    dom.overlay.classList.toggle("is-clear", !!clear);
  }

  /* ------------------------------ panels ------------------------------ */

  function modeButton(m, title, note) {
    return '<button type="button" class="mode-btn' + (state.mode === m ? " is-on" : "") + '" data-mode="' + m + '">' +
      title + "<small>" + note + "</small></button>";
  }

  function qualityRow(suffix) {
    var html = '<div class="quality-row"><span class="q-label">Graphics</span>';
    for (var i = 0; i < TIER_ORDER.length; i++) {
      var k = TIER_ORDER[i];
      html += '<button type="button" class="seg' + (state.quality === k ? " is-on" : "") + '" data-quality="' + k +
        '" title="' + TIERS[k].blurb + '">' + TIERS[k].label + "</button>";
    }
    html += "</div>";
    html += '<p class="q-note">' + tier().blurb + (suffix || "") + "</p>";
    return html;
  }

  function showMenu() {
    var bc = AR.readStore("best-cruise", null), bs = AR.readStore("best-sport", null);
    function rec(title, data) {
      return '<div class="rec' + (data ? "" : " is-empty") + '"><span>' + title + " record</span><b>" +
        (data ? formatTime(data.lap) : "--") + "</b></div>";
    }
    showOverlay(
      '<p class="eyebrow">Mountain pass &middot; time attack &middot; ' + LAPS + " laps</p>" +
      '<h1 class="wordmark"><span class="w1">Ridge</span> <span class="w2">Runner</span></h1>' +
      '<p class="lede">After-rain dusk on a lakeside pass: rainwater lying in silver patches on the grey tarmac, a pink cloud deck and a low sun. Three switchbacks to the summit, two laps, one best time.</p>' +
      '<div class="mode-row">' +
      modeButton("cruise", "Cruise", "Guardrails on both sides") +
      modeButton("sport", "Sport", "Open lake side, grass slows you") +
      "</div>" +
      '<div class="records">' + rec("Cruise", bc) + rec("Sport", bs) + "</div>" +
      qualityRow(" \u00b7 forest and mirrors apply on next load") +
      '<button type="button" class="btn btn-primary" id="startBtn">Start race</button>' +
      '<ul class="keys"><li>W / &uarr; gas</li><li>S / &darr; brake</li><li>A D / &larr; &rarr; steer</li>' +
      "<li>Space handbrake</li><li>C camera</li><li>R reset</li><li>Esc pause</li></ul>"
    );
    dom.hud.classList.add("is-hidden");
    dom.wrongWay.hidden = true;
    dom.countdown.classList.remove("is-on", "is-go");
  }

  function showPause() {
    showOverlay(
      '<p class="eyebrow">Paused</p><h2>Take a breath</h2>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + formatTime(state.lapTime) + "</b><span>Lap time</span></div>" +
      '<div class="stat"><b>' + state.lap + " / " + state.laps + "</b><span>Lap</span></div>" +
      "</div>" +
      qualityRow(" \u00b7 applies live") +
      '<button type="button" class="btn btn-primary" id="resumeBtn">Resume</button>' +
      '<button type="button" class="btn btn-secondary" id="restartBtn">Restart</button>' +
      '<button type="button" class="btn btn-secondary" id="menuBtn">Change mode</button>'
    );
  }

  function showResults() {
    var total = state.raceTime;
    var bestLap = Math.min.apply(null, state.lapTimes);
    var bestIdx = state.lapTimes.indexOf(bestLap);
    var bestSplits = state.lapSplitsList && state.lapSplitsList[bestIdx] ? state.lapSplitsList[bestIdx].slice() : null;
    var prev = state.storedBest;
    var record = !prev || bestLap < prev.lap;
    var improvement = prev ? prev.lap - bestLap : 0;
    var bestEver = record ? bestLap : prev.lap;
    if (record) {
      var next = { lap: bestLap, total: prev && prev.total < total ? prev.total : total, splits: bestSplits };
      AR.writeStore("best-" + state.mode, next);
      state.storedBest = next;
    } else if (total < (prev.total || Infinity)) {
      var next2 = { lap: prev.lap, total: total, splits: prev.splits || null };
      AR.writeStore("best-" + state.mode, next2);
      state.storedBest = next2;
    }
    var lapRows = state.lapTimes.map(function (t, i) {
      return '<div class="stat' + (t === bestLap ? " is-record" : "") + '"><b>' + formatTime(t) + "</b><span>Lap " + (i + 1) + "</span></div>";
    }).join("");
    var sectorText = "";
    if (bestSplits && bestSplits.length === 3) {
      var s1 = bestSplits[0], s2 = bestSplits[1] - bestSplits[0], s3 = bestSplits[2] - bestSplits[1];
      sectorText = '<p class="improve">Best lap sectors: ' + s1.toFixed(2) + " &middot; " + s2.toFixed(2) + " &middot; " + s3.toFixed(2) + " s</p>";
    }
    showOverlay(
      '<p class="eyebrow">' + (state.mode === "sport" ? "Sport" : "Cruise") + " &middot; " + state.laps + " laps</p>" +
      "<h2>" + (record ? "New best lap" : "Run complete") + "</h2>" +
      (record ? '<span class="record-badge">Record saved</span>' : "") +
      (record && prev && improvement > 0.05 ? '<p class="improve">' + improvement.toFixed(2) + " s faster than your previous record</p>" : "") +
      '<div class="stats">' +
      '<div class="stat"><b>' + formatTime(total) + "</b><span>Total time</span></div>" +
      '<div class="stat' + (record ? " is-record" : "") + '"><b>' + formatTime(bestLap) + "</b><span>Best lap</span></div>" +
      lapRows +
      '<div class="stat"><b>' + Math.round(state.topKmh) + " km/h</b><span>Top speed</span></div>" +
      '<div class="stat"><b>' + formatTime(bestEver) + "</b><span>Record</span></div>" +
      "</div>" + sectorText +
      '<button type="button" class="btn btn-primary" id="againBtn">Race again</button>' +
      '<button type="button" class="btn btn-secondary" id="menuBtn">Change mode</button>'
    );
  }

  /* ------------------------------ UI events ------------------------------ */

  function bindUI() {
    cacheDom();
    wireCredit();

    dom.panel.addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("button") : null;
      if (!btn) return;
      if (btn.dataset.quality) {
        AR.Audio.unlock();
        AR.Audio.beep(600, 0.06, 0.1);
        setQuality(btn.dataset.quality);
        return;
      }
      if (btn.dataset.mode) {
        state.mode = btn.dataset.mode;
        state.storedBest = readBest(state.mode);
        world.setMode(state.mode);
        AR.Audio.unlock();
        AR.Audio.beep(520, 0.06, 0.1);
        showMenu();
        return;
      }
      switch (btn.id) {
        case "startBtn":
        case "againBtn":
          beginRace();
          break;
        case "resumeBtn":
          resume();
          break;
        case "restartBtn":
          beginRace();
          break;
        case "menuBtn":
          toMenu();
          break;
      }
    });

    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    doc.addEventListener("visibilitychange", function () {
      if (doc.hidden && state.phase === "race") pause();
    });

    // touch pads
    var btns = dom.touch.querySelectorAll(".tbtn");
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        var k = b.dataset.key;
        var on = function (ev) {
          ev.preventDefault();
          touchState[k] = true;
          b.classList.add("is-down");
          if (state.phase === "race") AR.Audio.unlock();
        };
        var off = function () {
          touchState[k] = false;
          b.classList.remove("is-down");
        };
        b.addEventListener("pointerdown", on);
        b.addEventListener("pointerup", off);
        b.addEventListener("pointercancel", off);
        b.addEventListener("pointerleave", off);
      })(btns[i]);
    }
    state.isTouch = detectTouch();
    if (state.isTouch) doc.body.classList.add("is-touch");
  }

  function onKeyDown(ev) {
    var c = ev.code;
    if (c === "ArrowUp" || c === "ArrowDown" || c === "ArrowLeft" || c === "ArrowRight" || c === "Space") ev.preventDefault();
    if (ev.repeat) return;
    keys[c] = true;
    AR.Audio.unlock();

    if (c === "Escape" || c === "KeyP") {
      if (state.phase === "race") pause();
      else if (state.phase === "paused") resume();
      return;
    }
    if (c === "KeyC") {
      state.camMode = (state.camMode + 1) % CAMS.length;
      setText(dom.camName, CAMS[state.camMode]);
      // cut straight to the new angle, as a racing game should, instead of
      // easing through the bodywork on the way to the hood camera
      camInit = false;
      return;
    }
    if (state.phase === "menu" && (c === "Enter" || c === "Space")) {
      beginRace();
      return;
    }
    if (state.phase === "finished" && c === "Enter") {
      beginRace();
      return;
    }
    if (c === "KeyR" && state.phase === "race") {
      resetCar(state.frame ? state.frame.s : 0);
    }
  }

  function onKeyUp(ev) {
    keys[ev.code] = false;
  }

  function readInput() {
    var k = keys;
    var left = (k.KeyA || k.ArrowLeft ? 1 : 0) + (touchState.left ? 1 : 0) > 0;
    var right = (k.KeyD || k.ArrowRight ? 1 : 0) + (touchState.right ? 1 : 0) > 0;
    var gas = (k.KeyW || k.ArrowUp ? 1 : 0) + (touchState.gas ? 1 : 0) > 0;
    var brake = (k.KeyS || k.ArrowDown ? 1 : 0) + (touchState.brake ? 1 : 0) > 0;
    input.throttle = gas ? 1 : 0;
    input.brake = brake ? 1 : 0;
    input.steer = (left ? 1 : 0) - (right ? 1 : 0);
    input.handbrake = !!k.Space;
    return input;
  }

  /* ------------------------------ race flow ------------------------------ */

  function beginRace() {
    AR.Audio.unlock();
    world.setMode(state.mode);
    state.lap = 1;
    state.lapTimes = [];
    state.lapSplitsList = [];
    state.splits = [];
    state.nextCp = 0;
    state.lapDist = 0;
    state.deltaTimer = 0;
    state.raceTime = 0;
    state.lapTime = 0;
    state.topKmh = 0;
    state.wrongTime = 0;
    state.goTimer = 0;
    state.cd = 4.0;
    state.cdLabel = "";
    resetCar(0.4);
    state.phase = "countdown";
    dom.hud.classList.remove("is-hidden");
    hideOverlay(true);
    setText(dom.modeName, state.mode === "sport" ? "Sport" : "Cruise");
    dom.modePill.classList.toggle("is-sport", state.mode === "sport");
    setText(dom.lapTotal, String(state.laps));
    setText(dom.bestVal, state.storedBest ? formatTime(state.storedBest.lap) : "--");
    dom.wrongWay.hidden = true;
    dom.countdown.classList.remove("is-on", "is-go");
    if (dom.cdText) dom.cdText.textContent = "";
    if (dom.delta) { dom.delta.textContent = ""; dom.delta.classList.remove("is-on", "is-neg", "is-pos"); }
    if (dom.lapFill) dom.lapFill.style.width = "0%";
    if (dom.lapDot) dom.lapDot.style.left = "0%";
  }

  function pause() {
    if (state.phase !== "race") return;
    state.phase = "paused";
    AR.Audio.silence();
    showPause();
  }

  function resume() {
    if (state.phase !== "paused") return;
    state.phase = "race";
    hideOverlay(true);
    lastNow = root.performance ? root.performance.now() : Date.now();
  }

  function toMenu() {
    state.phase = "menu";
    AR.Audio.silence();
    state.storedBest = readBest(state.mode);
    resetCar(0.4);
    showMenu();
  }

  function resetCar(s) {
    var p = path.at(s, 0);
    var yaw = Math.atan2(p.tx, p.tz);
    car.reset(p.x, p.z, yaw);
    // a reset teleports the camera: drop the motion blur history so the cut
    // does not smear the next frame
    if (postfx && postfx.motion && postfx.motion.reset) postfx.motion.reset();
    hint = -1;
    state.prevS = s;
    state.lapDist = s;
    state.nextCp = CP.length;
    for (var ci = 0; ci < CP.length; ci++) {
      if (s < CP[ci] * path.length) { state.nextCp = ci; break; }
    }
    state.frame = course.frameAt(p.x, p.z, -1);
    state.groundY = course.elevAt(s);
    state.grade = state.frame.grade;
    camInit = false;
    carApi.tailMat.emissiveIntensity = 0.7;
  }

  function finishRace() {
    state.phase = "finished";
    AR.Audio.silence();
    AR.Audio.fanfare();
    state.raceTime = state.raceTime;
    showResults();
  }

  function updateCountdown(dt) {
    state.cd -= dt;
    if (state.cd <= 1) {
      // GO
      state.phase = "race";
      state.goTimer = 0.75;
      if (dom.cdText) dom.cdText.textContent = "GO!";
      if (dom.cdRing) dom.cdRing.style.setProperty("--p", "0");
      dom.countdown.classList.add("is-on", "is-go");
      AR.Audio.beep(900, 0.3, 0.18);
      lastNow = root.performance ? root.performance.now() : Date.now();
      return;
    }
    var label = String(Math.ceil(state.cd - 1));
    if (label !== state.cdLabel) {
      state.cdLabel = label;
      if (dom.cdText) dom.cdText.textContent = label;
      dom.countdown.classList.remove("is-on");
      // restart the pop animation
      void dom.countdown.offsetWidth;
      dom.countdown.classList.add("is-on");
      AR.Audio.beep(520, 0.12, 0.16);
    }
    // the ring drains over each second of the countdown
    if (dom.cdRing) {
      var rem = state.cd - 1;
      var frac = rem - Math.floor(rem);
      dom.cdRing.style.setProperty("--p", String(Math.max(0, Math.min(1, 1 - frac))));
    }
  }

  function updateRace(dt) {
    state.raceTime += dt;
    state.lapTime += dt;

    var inp = readInput();
    var f = course.frameAt(car.x, car.z, hint);
    hint = f.i;
    var off = !f.onRoad;
    car.step(dt, inp, { grip: off ? 0.56 : 1, offroad: off });

    // refresh after moving
    f = course.frameAt(car.x, car.z, hint);
    hint = f.i;

    // guardrails: mountain side always, lake side only in cruise mode
    var lim = course.half - 1.22;
    var side = 0;
    if (f.lateral > lim) side = 1;
    else if (state.mode === "cruise" && f.lateral < -lim) side = -1;
    if (side !== 0) {
      var fix = path.at(f.s, side * lim);
      car.x = fix.x; car.z = fix.z;
      var nx = f.nx * side, nz = f.nz * side;
      var vOut = car.vx * nx + car.vz * nz;
      if (vOut > 0) {
        car.vx -= nx * vOut * 1.3;
        car.vz -= nz * vOut * 1.3;
        car.vx *= 0.95; car.vz *= 0.95;
        car.speed *= 0.95;
        if (vOut > 5) {
          AR.Audio.thud();
          state.shake = Math.min(0.5, state.shake + 0.18);
        }
      }
      f = course.frameAt(car.x, car.z, hint);
      hint = f.i;
    }

    // ground height and grade under the car
    var ad = Math.abs(f.lateral);
    var gy;
    if (ad <= course.half) gy = f.roadY;
    else {
      var t = AR.smoothstep(course.half, course.half + 3, ad);
      gy = lerp(f.roadY, course.heightAt(car.x, car.z), t);
    }
    // drove into the lake, or far down the valley: back on the road
    if (gy < 0.45 || ad > 95) {
      resetCar(f.s);
      AR.Audio.thud();
      state.shake = 0.3;
      f = state.frame;
    }
    state.frame = f;
    state.groundY = gy;
    car.braking = inp.brake > 0 && car.speed > 0.5;
    var fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    state.grade = f.grade * (fx * f.tx + fz * f.tz);

    // lap counting, sector splits and the live delta against the record
    var L = course.length;
    var ds = f.s - state.prevS;
    if (ds < -L / 2) {
      // crossed the line forward
      state.lapTimes.push(state.lapTime);
      state.lapSplitsList.push(state.splits.slice());
      state.splits = [];
      state.nextCp = 0;
      state.lapDist = f.s;
      if (state.lap >= state.laps) {
        state.prevS = f.s;
        finishRace();
        return;
      }
      state.lap++;
      state.lapTime = 0;
      AR.Audio.lap();
    } else {
      state.lapDist += ds;
      var recSplits = state.storedBest && state.storedBest.splits;
      while (state.nextCp < CP.length && state.lapDist >= CP[state.nextCp] * L) {
        state.splits.push(state.lapTime);
        if (recSplits && recSplits.length > state.nextCp) {
          var dlt = state.lapTime - recSplits[state.nextCp];
          state.deltaText = (dlt <= 0 ? "-" : "+") + Math.abs(dlt).toFixed(2);
          state.deltaNeg = dlt <= 0;
        } else {
          state.deltaText = "SECTOR " + (state.nextCp + 1);
          state.deltaNeg = true;
        }
        state.deltaTimer = 2.8;
        state.nextCp++;
        AR.Audio.beep(760, 0.07, 0.1);
      }
    }
    state.prevS = f.s;

    // delta popup timer
    if (state.deltaTimer > 0 && state.phase === "race") {
      state.deltaTimer -= dt;
      if (dom.delta) {
        setText(dom.delta, state.deltaText || "");
        dom.delta.classList.add("is-on");
        dom.delta.classList.toggle("is-neg", !!state.deltaNeg);
        dom.delta.classList.toggle("is-pos", !state.deltaNeg);
      }
    } else if (dom.delta && dom.delta.classList.contains("is-on")) {
      dom.delta.classList.remove("is-on");
    }

    // wrong way detector
    var along = fx * f.tx + fz * f.tz;
    if (along < -0.35 && Math.abs(car.speed) > 3) state.wrongTime += dt;
    else state.wrongTime = Math.max(0, state.wrongTime - dt * 2);
    dom.wrongWay.hidden = state.wrongTime < 1.1;

    var kmh = car.kmh();
    if (kmh > state.topKmh) state.topKmh = kmh;

    // steering angle shown on the front wheels
    carApi.update(car, gy, state.grade, car.steer * 0.42);

    // audio
    var s01 = clamp(Math.abs(car.speed) / 60, 0, 1);
    var slip01 = clamp(Math.abs(car.slip) / 9, 0, 1);
    AR.Audio.engine(s01, inp.throttle, slip01, true);

    // HUD
    updateHudText(kmh);
  }

  var lastGear = 1;
  function gearFor(kmh, speed) {
    if (speed < -0.5) return "R";
    var th = [0, 28, 55, 85, 118, 152, 188];
    var g = 1;
    for (var i = 1; i < th.length; i++) if (kmh >= th[i]) g = i + 1;
    return g;
  }

  function updateHudText(kmh) {
    setText(dom.lapNum, String(state.lap));
    setText(dom.timeVal, formatTime(state.lapTime));
    var frac = clamp(state.lapDist / course.length, 0, 1);
    if (dom.lapFill) dom.lapFill.style.width = (frac * 100).toFixed(1) + "%";
    if (dom.lapDot) dom.lapDot.style.left = (frac * 100).toFixed(1) + "%";
    var g = gearFor(kmh, car.speed);
    lastGear = g;
    hud.drawSpeedo(kmh, g);
    hud.drawMinimap(car);
  }

  /* ------------------------------ camera ------------------------------ */

  function updateCamera(dt, t, orbit) {
    var fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    var speed = Math.abs(car.speed);
    var s01 = clamp(speed / 60, 0, 1);
    var gy = state.groundY;
    var mode = orbit ? 3 : state.camMode;

    if (mode === 0) {
      var d = 6.9 + s01 * 1.3;
      desiredPos.set(car.x - fx * d, gy + 2.45 + s01 * 0.45, car.z - fz * d);
      desiredTarget.set(car.x + fx * (6 + s01 * 6), gy + 1.38, car.z + fz * (6 + s01 * 6));
    } else if (mode === 1) {
      desiredPos.set(car.x - fx * 5.0, gy + 1.85, car.z - fz * 5.0);
      desiredTarget.set(car.x + fx * (7 + s01 * 5), gy + 1.1, car.z + fz * (7 + s01 * 5));
    } else if (mode === 2) {
      // hood camera: just above the bonnet, ahead of the windscreen so the
      // body shell is never in front of the lens
      desiredPos.set(car.x + fx * 2.52, gy + 1.1, car.z + fz * 2.52);
      desiredTarget.set(car.x + fx * 24, gy + 1.02, car.z + fz * 24);
    } else {
      var a = t * 0.2 + 0.7;
      desiredPos.set(car.x + Math.cos(a) * 12, gy + 3.5 + Math.sin(a * 0.7) * 0.9, car.z + Math.sin(a) * 12);
      desiredTarget.set(car.x, gy + 1.08, car.z);
    }
    // never let the camera sink into the mountain
    var gh = course.heightAt(desiredPos.x, desiredPos.z);
    if (desiredPos.y < gh + 1.1) desiredPos.y = gh + 1.1;

    if (!camInit) {
      camPos.copy(desiredPos);
      camTarget.copy(desiredTarget);
      camInit = true;
    }
    var kp = 1 - Math.exp(-dt * (mode === 2 ? 40 : 7.5));
    var kt = 1 - Math.exp(-dt * (mode === 2 ? 40 : 11));
    camPos.lerp(desiredPos, kp);
    camTarget.lerp(desiredTarget, kt);

    state.shake = Math.max(0, state.shake - dt * 0.9);
    var shake = s01 * s01 * 0.05 + state.shake * 0.25;
    camera.position.set(
      camPos.x + (Math.random() - 0.5) * shake,
      camPos.y + (Math.random() - 0.5) * shake,
      camPos.z + (Math.random() - 0.5) * shake
    );
    camera.lookAt(camTarget);

    var baseFov = mode === 1 ? 66 : mode === 2 ? 70 : mode === 3 ? 50 : 60;
    var targetFov = baseFov + (orbit ? 0 : s01 * 9);
    curFov = lerp(curFov, targetFov, 1 - Math.exp(-dt * 4));
    if (Math.abs(camera.fov - curFov) > 0.02) {
      camera.fov = curFov;
      camera.updateProjectionMatrix();
    }
    if (dom.vignette) dom.vignette.style.opacity = String(0.78 + s01 * 0.22);
    if (postfx && postfx.grade) {
      var gu = postfx.grade.uniforms;
      gu.uVig.value = 0.3 + s01 * 0.28;
      gu.uSpeed.value = s01 * s01;
      gu.uTime.value = t;
      // where the sun sits on screen, for the god-ray pass
      var sv = sunProj || (sunProj = new T.Vector3());
      sv.copy(camera.position).addScaledVector(world.sunDir, 1200).project(camera);
      gu.uSunUV.value.x = sv.x * 0.5 + 0.5;
      gu.uSunUV.value.y = sv.y * 0.5 + 0.5;
      var fwdv = camFwdTmp || (camFwdTmp = new T.Vector3());
      camera.getWorldDirection(fwdv);
      var facing = fwdv.dot(world.sunDir);
      var inFrame = Math.max(0, 1 - Math.max(Math.abs(sv.x), Math.abs(sv.y)) * 0.85);
      gu.uSunVis.value = clamp(facing, 0, 1) * inFrame;
    }
  }

  /* ------------------------------ frame loop ------------------------------ */

  function frame(now) {
    root.requestAnimationFrame(frame);
    var dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    state.frameNo++;
    // adaptive ladder: if a live phase runs below 38 fps for over a second,
    // step the ladder down instead of letting the game stutter; climb back
    // once it holds above 54 fps for four seconds
    if (state.phase !== "paused" && state.phase !== "loading") {
      state.perfAcc += dt;
      state.perfFrames++;
      if (state.perfAcc >= 1.2) {
        var fps = state.perfFrames / state.perfAcc;
        if (fps < 38 && state.adapt < 2) {
          applyAdaptive(state.adapt + 1);
          state.goodAcc = 0;
        } else if (fps >= 54) {
          state.goodAcc += state.perfAcc;
          if (state.goodAcc >= 4 && state.adapt > 0) {
            applyAdaptive(state.adapt - 1);
            state.goodAcc = 0;
          }
        } else {
          state.goodAcc = 0;
        }
        state.perfAcc = 0;
        state.perfFrames = 0;
      }
    }

    if (state.phase === "countdown") {
      updateCountdown(dt);
      if (dt > 0) time += dt;
      updateCamera(dt, time, false);
      carApi.update(car, state.groundY, state.grade, car.steer * 0.42);
    } else if (state.phase === "race") {
      time += dt;
      if (state.goTimer > 0) {
        state.goTimer -= dt;
        if (state.goTimer <= 0) dom.countdown.classList.remove("is-on", "is-go");
      }
      updateRace(dt);
      updateCamera(dt, time, false);
    } else if (state.phase === "menu" || state.phase === "finished") {
      time += dt;
      updateCamera(dt, time, true);
      carApi.update(car, state.groundY, state.grade, car.steer * 0.42);
      if (hud) hud.drawMinimap(car);
    } else if (state.phase === "paused") {
      // frozen: no simulation and no redraw unless something forced one
      // (resize or a quality change); the canvas keeps the last frame
      if (!state.redraw) return;
    }
    state.redraw = false;

    if (world && camera) {
      var focus = world._focus || (world._focus = new T.Vector3());
      focus.set(car.x, state.groundY, car.z);
      var cp = camera.position;
      var pose = state.pose || (state.pose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, s: 0 });
      pose.x = car.x; pose.y = state.groundY; pose.z = car.z;
      pose.yaw = car.yaw; pose.speed = car.speed;
      pose.s = state.frame ? state.frame.s : 0;
      // shadow map: once per race frame (shared by the mirrors and the main
      // view), every other frame in the menu where the car never moves, and
      // not at all while paused
      if (state.phase === "paused") renderer.shadowMap.needsUpdate = false;
      else if (state.phase === "race" || state.phase === "countdown") renderer.shadowMap.needsUpdate = true;
      else renderer.shadowMap.needsUpdate = (state.frameNo & 1) === 1;
      world.update(dt, time, focus, cp, pose);
      if (world.particles) {
        world.particles.setViewport(renderer.domElement.height, camera.projectionMatrix.elements[5]);
      }
      if (world.renderPlanar && postfx) {
        try { world.renderPlanar(renderer, camera, state.groundY); } catch (e5) { /* mirrors off */ }
      }
      if (postfx) {
        try {
          if (postfx.ssao && postfx.ssao.setCamera) postfx.ssao.setCamera(camera);
          if (postfx.motion && postfx.motion.setCamera) postfx.motion.setCamera(camera);
          postfx.composer.render(dt);
          if (postfx.motion && postfx.motion.endFrame) postfx.motion.endFrame(camera);
        } catch (err) {
          // some GPUs cannot render to a half-float target: fall back to direct rendering
          state.postfxError = String((err && err.message) || err);
          postfx = null;
          renderer.render(world.scene, camera);
        }
      } else {
        renderer.render(world.scene, camera);
      }
    }
  }

  function resize() {
    if (!renderer || !camera) return;
    var w = root.innerWidth || doc.documentElement.clientWidth;
    var h = root.innerHeight || doc.documentElement.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    // cap the pixel count per tier (and on touch), and the adaptive scale
    // shrinks it further if the frame rate drops below 40 fps
    var qt = tier();
    var cap = state.isTouch ? 1.15 : qt.pixelCap;
    var budget = state.isTouch ? 1400000 : qt.budget;
    var pr = Math.min(root.devicePixelRatio || 1, cap);
    if (w * h * pr > budget) pr = Math.max(state.isTouch ? 0.75 : (qt.minPr || 0.7), Math.sqrt(budget / (w * h)));
    pr = Math.max(0.5, pr * state.perfScale);
    renderer.setPixelRatio(pr);
    if (postfx) {
      postfx.composer.setPixelRatio(pr);
      postfx.composer.setSize(w, h);
      var gu = postfx.grade && postfx.grade.uniforms;
      if (gu && gu.uTexel) gu.uTexel.value.set(1 / Math.max(1, Math.round(w * pr)), 1 / Math.max(1, Math.round(h * pr)));
    }
    if (world && world.resize) world.resize(Math.round(w * pr), Math.round(h * pr));
    state.redraw = true;
  }

  /* ------------------------------ start ------------------------------ */

  function start() {
    cacheDom();
    wireCredit();
    loaderInit();
    loaderSet(1, "Waking the renderer");
    root.requestAnimationFrame(function () {
      // let the loading panel paint once before WebGL starts
      root.setTimeout(function () {
        init().catch(function (err) {
          showError("The world could not be built.", err && err.message);
        });
      }, 30);
    });
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : globalThis);
