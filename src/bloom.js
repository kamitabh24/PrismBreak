/*
 * Ridge Runner - bloom pass.
 *
 * A small, self-contained HDR bloom for the post-processing chain. It replaces
 * the stock UnrealBloomPass with a Call of Duty style dual filter: a bright
 * pass with a soft knee, a chain of progressively smaller half-float targets,
 * a tent-filtered upsample back up the chain, and one additive composite.
 *
 * It exposes the same surface the EffectComposer expects from a pass
 * (enabled / needsSwap / setSize / render / dispose), so main.js can drop it
 * straight into the chain. It only needs the core THREE namespace.
 */
(function (root) {
  "use strict";

  var AR = (root.AR = root.AR || {});

  var QUAD_VERT = [
    "varying vec2 vUv;",
    "void main() {",
    "  vUv = position.xy * 0.5 + 0.5;",
    "  gl_Position = vec4(position.xy, 0.0, 1.0);",
    "}",
  ].join("\n");

  // 4-tap box with Karis weights, then a soft-knee threshold so the glow
  // fades in smoothly instead of popping on at a hard cut-off
  var BRIGHT_FRAG = [
    "uniform sampler2D tSrc;",
    "uniform vec2 uTexel;",
    "uniform float uThreshold;",
    "uniform float uKnee;",
    "varying vec2 vUv;",
    "void main() {",
    "  vec2 t = uTexel;",
    "  vec3 a = texture2D(tSrc, vUv + t * vec2(-0.5, -0.5)).rgb;",
    "  vec3 b = texture2D(tSrc, vUv + t * vec2( 0.5, -0.5)).rgb;",
    "  vec3 c = texture2D(tSrc, vUv + t * vec2(-0.5,  0.5)).rgb;",
    "  vec3 d = texture2D(tSrc, vUv + t * vec2( 0.5,  0.5)).rgb;",
    "  float wa = 1.0 / (1.0 + dot(a, vec3(0.2126, 0.7152, 0.0722)));",
    "  float wb = 1.0 / (1.0 + dot(b, vec3(0.2126, 0.7152, 0.0722)));",
    "  float wc = 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)));",
    "  float wd = 1.0 / (1.0 + dot(d, vec3(0.2126, 0.7152, 0.0722)));",
    "  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);",
    "  // half-float targets turn anything past 65504 into Inf, and Inf / Inf is a",
    "  // NaN that the blur would smear across the whole frame: clamp before use",
    "  col = min(max(col, vec3(0.0)), vec3(64.0));",
    "  float br = max(col.r, max(col.g, col.b));",
    "  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);",
    "  soft = soft * soft / (4.0 * uKnee + 1e-4);",
    "  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);",
    "  gl_FragColor = vec4(col * contrib, 1.0);",
    "}",
  ].join("\n");

  // 13-tap downsample (Jimenez, SIGGRAPH 2014): a smooth, stable box that
  // keeps thin bright features from flickering between mip levels
  var DOWN_FRAG = [
    "uniform sampler2D tSrc;",
    "uniform vec2 uTexel;",
    "varying vec2 vUv;",
    "vec3 tap(vec2 o) { return texture2D(tSrc, vUv + uTexel * o).rgb; }",
    "void main() {",
    "  vec3 a = tap(vec2(-2.0, -2.0));",
    "  vec3 b = tap(vec2( 0.0, -2.0));",
    "  vec3 c = tap(vec2( 2.0, -2.0));",
    "  vec3 d = tap(vec2(-2.0,  0.0));",
    "  vec3 e = tap(vec2( 0.0,  0.0));",
    "  vec3 f = tap(vec2( 2.0,  0.0));",
    "  vec3 g = tap(vec2(-2.0,  2.0));",
    "  vec3 h = tap(vec2( 0.0,  2.0));",
    "  vec3 i = tap(vec2( 2.0,  2.0));",
    "  vec3 j = tap(vec2(-1.0, -1.0));",
    "  vec3 k = tap(vec2( 1.0, -1.0));",
    "  vec3 l = tap(vec2(-1.0,  1.0));",
    "  vec3 m = tap(vec2( 1.0,  1.0));",
    "  vec3 col = e * 0.125;",
    "  col += (a + c + g + i) * 0.03125;",
    "  col += (b + d + f + h) * 0.0625;",
    "  col += (j + k + l + m) * 0.125;",
    "  gl_FragColor = vec4(col, 1.0);",
    "}",
  ].join("\n");

  // upsample: 9-tap tent of the smaller level, added on top of the current one
  var UP_FRAG = [
    "uniform sampler2D tBase;",
    "uniform sampler2D tLow;",
    "uniform vec2 uTexel;",
    "uniform float uRadius;",
    "varying vec2 vUv;",
    "vec3 t(float x, float y) { return texture2D(tLow, vUv + uTexel * uRadius * vec2(x, y)).rgb; }",
    "void main() {",
    "  vec3 low = t(0.0, 0.0) * 4.0;",
    "  low += (t(-1.0, 0.0) + t(1.0, 0.0) + t(0.0, -1.0) + t(0.0, 1.0)) * 2.0;",
    "  low += t(-1.0, -1.0) + t(1.0, -1.0) + t(-1.0, 1.0) + t(1.0, 1.0);",
    "  low *= 0.0625;",
    "  vec3 base = texture2D(tBase, vUv).rgb;",
    "  gl_FragColor = vec4(base + low, 1.0);",
    "}",
  ].join("\n");

  // final additive composite of the widest level over the scene
  var COMPOSITE_FRAG = [
    "uniform sampler2D tSrc;",
    "uniform float uStrength;",
    "varying vec2 vUv;",
    "void main() {",
    "  gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uStrength, 1.0);",
    "}",
  ].join("\n");

  var MAX_LEVELS = 6;

  /** Build a bloom pass. Returns an object the EffectComposer can drive. */
  AR.createBloom = function (T, width, height, options) {
    options = options || {};
    var strength = options.strength == null ? 0.5 : options.strength;
    var radius = options.radius == null ? 0.7 : options.radius;
    var threshold = options.threshold == null ? 0.82 : options.threshold;
    var knee = options.knee == null ? 0.3 : options.knee;

    var geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    var quad = new T.Mesh(geometry, null);
    quad.frustumCulled = false;
    var quadScene = new T.Scene();
    quadScene.add(quad);
    var quadCamera = new T.Camera();

    function material(fragmentShader, uniforms) {
      return new T.ShaderMaterial({
        uniforms: uniforms,
        vertexShader: QUAD_VERT,
        fragmentShader: fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
    }

    var matBright = material(BRIGHT_FRAG, {
      tSrc: { value: null },
      uTexel: { value: new T.Vector2(1, 1) },
      uThreshold: { value: threshold },
      uKnee: { value: knee },
    });
    var matDown = material(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new T.Vector2(1, 1) } });
    var matUp = material(UP_FRAG, {
      tBase: { value: null },
      tLow: { value: null },
      uTexel: { value: new T.Vector2(1, 1) },
      uRadius: { value: radius },
    });
    var matComposite = material(COMPOSITE_FRAG, { tSrc: { value: null }, uStrength: { value: strength } });
    matComposite.blending = T.AdditiveBlending;
    matComposite.transparent = true;

    var down = [];
    var up = [];

    function target(w, h) {
      var rt = new T.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
        type: T.HalfFloatType,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
      });
      rt.texture.generateMipmaps = false;
      return rt;
    }

    function setSize(w, h) {
      // drop the old chain, then rebuild it at half resolution and keep
      // halving until the levels get too small to be useful
      for (var i = 0; i < down.length; i++) { down[i].dispose(); up[i].dispose(); }
      down.length = 0;
      up.length = 0;
      var lw = Math.max(1, Math.round(w / 2));
      var lh = Math.max(1, Math.round(h / 2));
      for (var n = 0; n < MAX_LEVELS; n++) {
        down.push(target(lw, lh));
        up.push(target(lw, lh));
        if (lw < 8 || lh < 8) break;
        lw = Math.max(1, Math.round(lw / 2));
        lh = Math.max(1, Math.round(lh / 2));
      }
    }

    function draw(renderer, mat, rt) {
      quad.material = mat;
      renderer.setRenderTarget(rt);
      renderer.render(quadScene, quadCamera);
    }

    setSize(width || 1, height || 1);

    var pass = {
      enabled: true,
      needsSwap: false,
      renderToScreen: false,
      strength: strength,
      radius: radius,
      threshold: threshold,
      setSize: setSize,

      render: function (renderer, writeBuffer, readBuffer) {
        if (!down.length) return;
        var oldAutoClear = renderer.autoClear;
        renderer.autoClear = false;

        // 1. bright pass: scene -> down[0]
        matBright.uniforms.tSrc.value = readBuffer.texture;
        matBright.uniforms.uTexel.value.set(1 / Math.max(1, readBuffer.width), 1 / Math.max(1, readBuffer.height));
        matBright.uniforms.uThreshold.value = this.threshold;
        draw(renderer, matBright, down[0]);

        // 2. downsample down the chain
        for (var i = 1; i < down.length; i++) {
          matDown.uniforms.tSrc.value = down[i - 1].texture;
          matDown.uniforms.uTexel.value.set(1 / Math.max(1, down[i - 1].width), 1 / Math.max(1, down[i - 1].height));
          draw(renderer, matDown, down[i]);
        }

        // 3. upsample back up, each level blending its own detail over the wider blur
        var last = down.length - 1;
        matUp.uniforms.uRadius.value = this.radius;
        var lowTexture = down[last].texture;
        var lowWidth = down[last].width;
        var lowHeight = down[last].height;
        for (var k = last - 1; k >= 0; k--) {
          matUp.uniforms.tBase.value = down[k].texture;
          matUp.uniforms.tLow.value = lowTexture;
          matUp.uniforms.uTexel.value.set(1 / Math.max(1, lowWidth), 1 / Math.max(1, lowHeight));
          draw(renderer, matUp, up[k]);
          lowTexture = up[k].texture;
          lowWidth = up[k].width;
          lowHeight = up[k].height;
        }

        // 4. add the glow over the scene, still in linear HDR before tone mapping
        var glow = last === 0 ? down[0].texture : up[0].texture;
        matComposite.uniforms.tSrc.value = glow;
        matComposite.uniforms.uStrength.value = this.strength;
        draw(renderer, matComposite, readBuffer);

        renderer.setRenderTarget(null);
        renderer.autoClear = oldAutoClear;
      },

      dispose: function () {
        for (var i = 0; i < down.length; i++) { down[i].dispose(); up[i].dispose(); }
        down.length = 0;
        up.length = 0;
        geometry.dispose();
        matBright.dispose();
        matDown.dispose();
        matUp.dispose();
        matComposite.dispose();
      },
    };

    return pass;
  };
})(typeof window !== "undefined" ? window : globalThis);
