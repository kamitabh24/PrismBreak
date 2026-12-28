/*
 * Ridge Runner - realism effects.
 *
 * Everything here is built on the core THREE namespace (vendor/three.min.js):
 *   - shared GLSL procedural noise (fbm) reused by the water, road and cones
 *   - a planar reflection rig (mirrored camera + oblique clip plane) used by the
 *     lake and by the lying water on the carriageway
 *   - a depth-based SSAO pass and a camera motion blur pass for the composer
 *   - aerial particles: drizzle, lake and verge mist, sunlit dust, tyre spray
 *   - volumetric headlight cones
 * Classic script: attaches to window.AR.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var T = root.THREE;
  var clamp = AR.clamp;

  /* ------------------------------ GLSL noise ------------------------------ */

  AR.GLSL_NOISE = [
    "float fxHash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }",
    "float fxNoise2(vec2 p){",
    "  vec2 i = floor(p), f = fract(p);",
    "  f = f * f * (3.0 - 2.0 * f);",
    "  float a = fxHash21(i), b = fxHash21(i + vec2(1.0, 0.0)), c = fxHash21(i + vec2(0.0, 1.0)), d = fxHash21(i + vec2(1.0, 1.0));",
    "  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);",
    "}",
    "float fxFbm2(vec2 p){",
    "  float s = 0.0, a = 0.5;",
    "  for (int i = 0; i < 4; i++) { s += a * fxNoise2(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }",
    "  return s;",
    "}",
  ].join("\n");

  /* --------------------------- planar reflection --------------------------- */

  /**
   * Mirror the active camera about the horizontal plane y = opts.y and render
   * the scene from the reflected viewpoint into a half-float target. Sample it
   * with `matrix` (a biased world -> uv transform) for a true planar mirror.
   */
  AR.createPlanarReflector = function (renderer, opts) {
    opts = opts || {};
    var scale = opts.scale || 0.5;
    var planeY = opts.y || 0;
    var rt = new T.WebGLRenderTarget(512, 288, {
      type: T.HalfFloatType, depthBuffer: true, stencilBuffer: false,
      minFilter: T.LinearFilter, magFilter: T.LinearFilter,
    });
    rt.texture.generateMipmaps = false;
    var virtualCamera = new T.PerspectiveCamera();
    var matrix = new T.Matrix4();
    var plane = new T.Plane();
    var normal = new T.Vector3(0, 1, 0);
    var planePoint = new T.Vector3(0, planeY, 0);
    var camPos = new T.Vector3(), view = new T.Vector3(), target = new T.Vector3(), lookAtPos = new T.Vector3();
    var rot = new T.Matrix4(), q = new T.Vector4(), clipPlane = new T.Vector4();
    var frameAge = 0;

    var lastW = 0, lastH = 0;
    var api = {
      rt: rt,
      camera: virtualCamera,
      matrix: matrix,
      y: planeY,
      enabled: true,
      every: 1,
      ok: false,
      resize: function (w, h) {
        lastW = w; lastH = h;
        var rw = Math.max(64, Math.round(w * scale));
        var rh = Math.max(36, Math.round(h * scale));
        if (rt.width !== rw || rt.height !== rh) rt.setSize(rw, rh);
      },
      /** Change the mirror resolution factor (0.5 half-res, 0.66 Ultra). */
      setScale: function (s) {
        if (s === scale) return;
        scale = s;
        if (lastW) api.resize(lastW, lastH);
      },
      /** Move the mirror plane (used by the road reflector as the car climbs). */
      setPlaneY: function (y) {
        planeY = y;
        api.y = y;
        planePoint.set(0, y, 0);
      },
      render: function (scene, camera, hide) {
        if (!api.enabled) return false;
        if (frameAge++ % api.every !== 0) return api.ok;
        camera.updateMatrixWorld();
        camPos.setFromMatrixPosition(camera.matrixWorld);
        // camera at or below the plane: nothing sensible to mirror
        if (camPos.y - planeY < 0.05) return false;
        view.subVectors(planePoint, camPos);
        view.reflect(normal).negate();
        view.add(planePoint);
        rot.extractRotation(camera.matrixWorld);
        lookAtPos.set(0, 0, -1).applyMatrix4(rot).add(camPos);
        target.subVectors(planePoint, lookAtPos).reflect(normal).negate().add(planePoint);
        virtualCamera.position.copy(view);
        virtualCamera.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
        virtualCamera.lookAt(target);
        virtualCamera.near = camera.near;
        virtualCamera.far = camera.far;
        virtualCamera.updateMatrixWorld();
        virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

        matrix.set(
          0.5, 0.0, 0.0, 0.5,
          0.0, 0.5, 0.0, 0.5,
          0.0, 0.0, 0.5, 0.5,
          0.0, 0.0, 0.0, 1.0
        );
        matrix.multiply(virtualCamera.projectionMatrix);
        matrix.multiply(virtualCamera.matrixWorldInverse);

        // oblique near clip plane exactly on the mirror, so submerged geometry
        // (the lake bed, the underside of the road) never leaks into the mirror
        plane.setFromNormalAndCoplanarPoint(normal, planePoint);
        plane.applyMatrix4(virtualCamera.matrixWorldInverse);
        clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
        var pm = virtualCamera.projectionMatrix.elements;
        q.x = (Math.sign(clipPlane.x) + pm[8]) / pm[0];
        q.y = (Math.sign(clipPlane.y) + pm[9]) / pm[5];
        q.z = -1.0;
        q.w = (1.0 + pm[10]) / pm[14];
        clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
        pm[2] = clipPlane.x;
        pm[6] = clipPlane.y;
        pm[10] = clipPlane.z + 1.0 - 0.004;
        pm[14] = clipPlane.w;

        var i, vis = null;
        if (hide && hide.length) {
          vis = [];
          for (i = 0; i < hide.length; i++) { vis.push(hide[i].visible); hide[i].visible = false; }
        }
        var oldTarget = renderer.getRenderTarget();
        var oldAutoClear = renderer.autoClear;
        try {
          renderer.setRenderTarget(rt);
          renderer.autoClear = true;
          renderer.clear();
          renderer.render(scene, virtualCamera);
          api.ok = true;
        } catch (err) {
          api.ok = false;
        }
        renderer.setRenderTarget(oldTarget);
        renderer.autoClear = oldAutoClear;
        if (vis) for (i = 0; i < hide.length; i++) hide[i].visible = vis[i];
        return api.ok;
      },
      dispose: function () { rt.dispose(); },
    };
    return api;
  };

  /* ------------------------------ quad helper ------------------------------ */

  var QUAD_VERT = [
    "varying vec2 vUv;",
    "void main() {",
    "  vUv = uv;",
    "  gl_Position = vec4(position.xy, 0.0, 1.0);",
    "}",
  ].join("\n");

  function makeQuad() {
    var g = new T.PlaneGeometry(2, 2);
    var mesh = new T.Mesh(g, null);
    mesh.frustumCulled = false;
    var scene = new T.Scene();
    scene.add(mesh);
    return { geo: g, mesh: mesh, scene: scene, cam: new T.Camera() };
  }

  function shaderMat(frag, uniforms) {
    return new T.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: QUAD_VERT,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
    });
  }

  /* ------------------------------- SSAO pass ------------------------------- */

  var SSAO_FRAG = [
    "uniform sampler2D tDepth;",
    "uniform mat4 uInvProj, uProj;",
    "uniform vec2 uTexel;",
    "uniform float uRadius, uBias, uSize;",
    "uniform vec3 uKernel[12];",
    "varying vec2 vUv;",
    AR.GLSL_NOISE,
    "vec3 viewPos(vec2 uv) {",
    "  float d = texture2D(tDepth, uv).x;",
    "  vec4 c = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
    "  return c.xyz / c.w;",
    "}",
    "void main() {",
    "  float d0 = texture2D(tDepth, vUv).x;",
    "  if (d0 > 0.99999) { gl_FragColor = vec4(1.0); return; }",
    "  vec3 P = viewPos(vUv);",
    "  vec3 Px = viewPos(vUv + vec2(uTexel.x, 0.0));",
    "  vec3 Py = viewPos(vUv + vec2(0.0, uTexel.y));",
    "  vec3 N = normalize(cross(Px - P, Py - P));",
    "  // per-pixel rotation of the hemisphere kernel so the 12 taps do not band",
    "  float ang = fxHash21(vUv * uSize) * 6.2831853;",
    "  vec3 rv = vec3(cos(ang), sin(ang), 0.0);",
    "  vec3 Tn = normalize(rv - N * dot(rv, N));",
    "  vec3 B = cross(N, Tn);",
    "  float occ = 0.0;",
    "  for (int i = 0; i < 12; i++) {",
    "    vec3 k = uKernel[i];",
    "    vec3 S = Tn * k.x + B * k.y + N * k.z;",
    "    vec3 P2 = P + S * uRadius;",
    "    vec4 off = uProj * vec4(P2, 1.0);",
    "    vec2 suv = off.xy / off.w * 0.5 + 0.5;",
    "    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;",
    "    float sd = texture2D(tDepth, suv).x;",
    "    if (sd > 0.99999) continue;",
    "    vec4 sc = uInvProj * vec4(suv * 2.0 - 1.0, sd * 2.0 - 1.0, 1.0);",
    "    float sampleZ = sc.z / sc.w;",
    "    float diff = sampleZ - P2.z;",
    "    float range = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - sampleZ), 0.0001));",
    "    occ += (diff >= uBias ? 1.0 : 0.0) * range;",
    "  }",
    "  float ao = 1.0 - occ / 12.0;",
    "  // contact occlusion only: fade with distance so the far valley stays open",
    "  ao = mix(1.0, ao, 1.0 - smoothstep(55.0, 150.0, -P.z));",
    "  gl_FragColor = vec4(ao, ao, ao, 1.0);",
    "}",
  ].join("\n");

  var SSAO_BLUR_FRAG = [
    "uniform sampler2D tDiffuse, tAO, tDepth;",
    "uniform mat4 uInvProj;",
    "uniform vec2 uTexel, uAoTexel;",
    "uniform float uIntensity;",
    "varying vec2 vUv;",
    "float viewZ(vec2 uv) {",
    "  float d = texture2D(tDepth, uv).x;",
    "  vec4 c = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
    "  return c.z / c.w;",
    "}",
    "void main() {",
    "  vec3 col = texture2D(tDiffuse, vUv).rgb;",
    "  float zc = viewZ(vUv);",
    "  float ao = 0.0, wsum = 0.0;",
    "  for (int y = -1; y <= 1; y++) {",
    "    for (int x = -1; x <= 1; x++) {",
    "      vec2 uv = vUv + vec2(float(x), float(y)) * uAoTexel;",
    "      float w = 1.0 / (1.0 + abs(viewZ(uv) - zc) * 2.5);",
    "      ao += texture2D(tAO, uv).r * w;",
    "      wsum += w;",
    "    }",
    "  }",
    "  ao /= max(wsum, 0.0001);",
    "  ao = mix(1.0, ao, uIntensity);",
    "  // occlusion tints slightly toward the cool ambient rather than to black",
    "  col *= mix(vec3(0.72, 0.78, 0.95), vec3(1.0), ao);",
    "  gl_FragColor = vec4(col, 1.0);",
    "}",
  ].join("\n");

  AR.createSSAOPass = function (opts) {
    opts = opts || {};
    var quad = makeQuad();
    var aoRT = new T.WebGLRenderTarget(2, 2, {
      type: T.UnsignedByteType, depthBuffer: false, stencilBuffer: false,
      minFilter: T.LinearFilter, magFilter: T.LinearFilter,
    });
    aoRT.texture.generateMipmaps = false;

    var kernel = [];
    var rnd = AR.mulberry32(9917);
    for (var i = 0; i < 12; i++) {
      var v = new T.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 0.9 + 0.1);
      v.normalize();
      var sc = 0.12 + 0.88 * Math.pow((i + 1) / 12, 2);
      kernel.push(v.multiplyScalar(sc));
    }
    var matAO = shaderMat(SSAO_FRAG, {
      tDepth: { value: null },
      uInvProj: { value: new T.Matrix4() },
      uProj: { value: new T.Matrix4() },
      uTexel: { value: new T.Vector2() },
      uRadius: { value: opts.radius || 1.1 },
      uBias: { value: opts.bias || 0.03 },
      uSize: { value: 1013.0 },
      uKernel: { value: kernel },
    });
    var matBlur = shaderMat(SSAO_BLUR_FRAG, {
      tDiffuse: { value: null },
      tAO: { value: aoRT.texture },
      tDepth: { value: null },
      uInvProj: { value: new T.Matrix4() },
      uTexel: { value: new T.Vector2() },
      uAoTexel: { value: new T.Vector2() },
      uIntensity: { value: opts.intensity || 0.85 },
    });

    var pass = {
      enabled: true,
      needsSwap: true,
      clear: false,
      renderToScreen: false,
      aoRT: aoRT,
      intensity: opts.intensity || 0.85,
      setSize: function () {},
      setCamera: function (camera) {
        matAO.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
        matAO.uniforms.uProj.value.copy(camera.projectionMatrix);
        matBlur.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      },
      render: function (renderer, writeBuffer, readBuffer) {
        var depth = readBuffer.depthTexture;
        if (!depth) return;
        var w = readBuffer.width, h = readBuffer.height;
        var aw = Math.max(2, Math.round(w * 0.5)), ah = Math.max(2, Math.round(h * 0.5));
        if (aoRT.width !== aw || aoRT.height !== ah) aoRT.setSize(aw, ah);
        matAO.uniforms.tDepth.value = depth;
        matAO.uniforms.uTexel.value.set(1 / w, 1 / h);
        matBlur.uniforms.tDiffuse.value = readBuffer.texture;
        matBlur.uniforms.tDepth.value = depth;
        matBlur.uniforms.uTexel.value.set(1 / w, 1 / h);
        matBlur.uniforms.uAoTexel.value.set(1 / aw, 1 / ah);
        matBlur.uniforms.uIntensity.value = this.intensity;

        var oldTarget = renderer.getRenderTarget();
        var oldAutoClear = renderer.autoClear;
        renderer.autoClear = false;

        quad.mesh.material = matAO;
        renderer.setRenderTarget(aoRT);
        renderer.render(quad.scene, quad.cam);

        quad.mesh.material = matBlur;
        renderer.setRenderTarget(writeBuffer);
        renderer.render(quad.scene, quad.cam);

        renderer.setRenderTarget(oldTarget);
        renderer.autoClear = oldAutoClear;
      },
      dispose: function () {
        aoRT.dispose(); quad.geo.dispose();
        matAO.dispose(); matBlur.dispose();
      },
    };
    return pass;
  };

  /* ---------------------------- motion blur pass ---------------------------- */

  var MOTION_FRAG = [
    "uniform sampler2D tDiffuse, tDepth;",
    "uniform mat4 uInvViewProj, uPrevViewProj;",
    "uniform vec2 uTexel;",
    "uniform float uStrength, uMaxBlur, uFrame;",
    "varying vec2 vUv;",
    AR.GLSL_NOISE,
    "void main() {",
    "  vec3 col = texture2D(tDiffuse, vUv).rgb;",
    "  float d = texture2D(tDepth, vUv).x;",
    "  vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
    "  wp /= wp.w;",
    "  vec4 pc = uPrevViewProj * vec4(wp.xyz, 1.0);",
    "  if (pc.w <= 0.0001) { gl_FragColor = vec4(col, 1.0); return; }",
    "  vec2 prevUv = pc.xy / pc.w * 0.5 + 0.5;",
    "  vec2 vel = (vUv - prevUv) * uStrength;",
    "  float len = length(vel);",
    "  // a cut or teleport must not smear the whole frame",
    "  if (len > 0.25) { gl_FragColor = vec4(col, 1.0); return; }",
    "  if (len > uMaxBlur) vel *= uMaxBlur / len;",
    "  if (len < 0.00025) { gl_FragColor = vec4(col, 1.0); return; }",
    "  // interleaved gradient noise jitters the tap positions per pixel",
    "  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.618);",
    "  vec3 acc = vec3(0.0);",
    "  float wsum = 0.0;",
    "  for (int i = 0; i < 8; i++) {",
    "    float t = (float(i) + j) / 8.0 - 0.5;",
    "    float w = 1.0 - abs(t) * 0.85;",
    "    acc += texture2D(tDiffuse, vUv - vel * t).rgb * w;",
    "    wsum += w;",
    "  }",
    "  col = acc / wsum;",
    "  gl_FragColor = vec4(col, 1.0);",
    "}",
  ].join("\n");

  AR.createMotionBlurPass = function (opts) {
    opts = opts || {};
    var quad = makeQuad();
    var invVP = new T.Matrix4(), prevVP = new T.Matrix4(), viewProj = new T.Matrix4();
    var hasPrev = false;
    var mat = shaderMat(MOTION_FRAG, {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uInvViewProj: { value: invVP },
      uPrevViewProj: { value: prevVP },
      uTexel: { value: new T.Vector2() },
      uStrength: { value: opts.strength || 0.55 },
      uMaxBlur: { value: opts.maxBlur || 0.032 },
      uFrame: { value: 0 },
    });
    var pass = {
      enabled: true,
      needsSwap: true,
      clear: false,
      renderToScreen: false,
      mat: mat,
      strength: opts.strength || 0.55,
      setSize: function () {},
      /** Call once per frame before the composer renders. */
      setCamera: function (camera) {
        camera.updateMatrixWorld();
        viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        if (!hasPrev) { prevVP.copy(viewProj); hasPrev = true; }
        invVP.copy(viewProj).invert();
        mat.uniforms.uStrength.value = this.strength;
        mat.uniforms.uFrame.value = (mat.uniforms.uFrame.value + 1.0) % 1000.0;
      },
      render: function (renderer, writeBuffer, readBuffer) {
        var depth = readBuffer.depthTexture;
        if (!depth) return;
        mat.uniforms.tDiffuse.value = readBuffer.texture;
        mat.uniforms.tDepth.value = depth;
        mat.uniforms.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
        var oldTarget = renderer.getRenderTarget();
        var oldAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        quad.mesh.material = mat;
        renderer.setRenderTarget(writeBuffer);
        renderer.render(quad.scene, quad.cam);
        renderer.setRenderTarget(oldTarget);
        renderer.autoClear = oldAutoClear;
      },
      /** Call right after the composer has rendered: this frame becomes history. */
      endFrame: function (camera) {
        camera.updateMatrixWorld();
        viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        prevVP.copy(viewProj);
      },
      reset: function () { hasPrev = false; },
      dispose: function () { quad.geo.dispose(); mat.dispose(); },
    };
    return pass;
  };

  /* ------------------------------- particles ------------------------------- */

  /** Soft radial puff with fbm breakup, used by mist, spray and dust. */
  function puffTexture() {
    var N = 64;
    var c = root.document.createElement("canvas");
    c.width = c.height = N;
    var g = c.getContext("2d");
    var img = g.createImageData(N, N);
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1;
        var r = Math.sqrt(dx * dx + dy * dy);
        var a = clamp(1 - r, 0, 1);
        a = a * a * (3 - 2 * a);
        var n = AR.fbm2(x / N * 4, y / N * 4, 3, 17);
        a *= 0.55 + 0.75 * n;
        var i = (y * N + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
    g.putImageData(img, 0, 0);
    var t = new T.CanvasTexture(c);
    t.colorSpace = T.NoColorSpace;
    return t;
  }

  /** Thin vertical streak for the drizzle. */
  function streakTexture() {
    var W = 16, H = 64;
    var c = root.document.createElement("canvas");
    c.width = W; c.height = H;
    var g = c.getContext("2d");
    var img = g.createImageData(W, H);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var dx = (x + 0.5) / W - 0.5;
        var a = Math.exp(-dx * dx * 90);
        var vy = (y + 0.5) / H;
        a *= Math.sin(vy * Math.PI);
        a *= a;
        var i = (y * W + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
    g.putImageData(img, 0, 0);
    var t = new T.CanvasTexture(c);
    t.colorSpace = T.NoColorSpace;
    return t;
  }

  function rngPoints(count, seed) {
    var rnd = AR.mulberry32(seed);
    var pos = new Float32Array(count * 3);
    var seedA = new Float32Array(count);
    for (var i = 0; i < count; i++) {
      pos[i * 3] = rnd(); pos[i * 3 + 1] = rnd(); pos[i * 3 + 2] = rnd();
      seedA[i] = rnd();
    }
    var g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new T.BufferAttribute(seedA, 1));
    return { geo: g, pos: pos, seed: seedA, count: count };
  }

  var MIST_VERT = [
    "uniform vec3 uCam; uniform float uTime, uViewH, uProj; uniform vec3 uSunDir, uSunCol, uShadeCol;",
    "attribute float aSeed;",
    "varying float vA; varying vec3 vCol;",
    "void main() {",
    "  vec3 p = position;",
    "  p.x += sin(uTime * 0.05 + aSeed * 31.0) * 3.0;",
    "  p.z += cos(uTime * 0.04 + aSeed * 17.0) * 3.0;",
    "  p.y += sin(uTime * 0.11 + aSeed * 7.0) * 0.35;",
    "  vec4 mv = viewMatrix * vec4(p, 1.0);",
    "  float dist = -mv.z;",
    "  gl_Position = projectionMatrix * mv;",
    "  float size = (15.0 + aSeed * 26.0);",
    "  gl_PointSize = clamp(size * uViewH * 0.5 * uProj / max(dist, 1.0), 4.0, 420.0);",
    "  vec3 V = normalize(p - uCam);",
    "  float lit = clamp(dot(V, uSunDir) * 0.5 + 0.5, 0.0, 1.0);",
    "  vCol = mix(uShadeCol, uSunCol, lit * lit);",
    "  float pulse = 0.62 + 0.38 * sin(uTime * 0.07 + aSeed * 53.0);",
    "  vA = smoothstep(24.0, 62.0, dist) * (1.0 - smoothstep(360.0, 780.0, dist)) * pulse * (0.7 + 0.5 * sin(aSeed * 91.0));",
    "}",
  ].join("\n");

  var MIST_FRAG = [
    "uniform sampler2D tPuff; uniform float uTime, uOpacity;",
    "varying float vA; varying vec3 vCol;",
    "void main() {",
    "  vec2 uv = gl_PointCoord;",
    "  // two drifting samples of the puff make the wisp curl as it moves",
    "  vec4 a = texture2D(tPuff, uv * 0.9 + vec2(uTime * 0.004, 0.0));",
    "  vec4 b = texture2D(tPuff, uv * 1.35 + vec2(-uTime * 0.006, uTime * 0.003));",
    "  float al = a.a * (0.55 + 0.45 * b.a) * vA * uOpacity;",
    "  if (al < 0.002) discard;",
    "  gl_FragColor = vec4(vCol, al);",
    "}",
  ].join("\n");

  var DRIZZLE_VERT = [
    "uniform vec3 uCam; uniform float uTime, uViewH, uProj;",
    "uniform vec3 uBox, uVel, uWind;",
    "attribute float aSeed;",
    "varying float vA;",
    "void main() {",
    "  vec3 p = position;",
    "  float sp = 0.7 + 0.6 * aSeed;",
    "  p.y = fract(p.y - uTime * uVel.y * sp / uBox.y);",
    "  p.x = fract(p.x + uTime * uWind.x * sp / uBox.x);",
    "  p.z = fract(p.z + uTime * uWind.z * sp / uBox.z);",
    "  vec3 wp = (p - 0.5) * uBox + uCam;",
    "  // keep the drops above the ground by wrapping them at the camera height",
    "  wp.y = uCam.y - uBox.y * 0.35 + fract(p.y - 0.12) * uBox.y * 0.85;",
    "  vec4 mv = viewMatrix * vec4(wp, 1.0);",
    "  float dist = max(-mv.z, 0.1);",
    "  gl_Position = projectionMatrix * mv;",
    "  gl_PointSize = clamp(0.46 * uViewH * 0.5 * uProj / dist, 1.5, 46.0);",
    "  vA = smoothstep(1.2, 5.0, dist) * (1.0 - smoothstep(20.0, 34.0, dist)) * (0.35 + 0.65 * aSeed);",
    "}",
  ].join("\n");

  var DRIZZLE_FRAG = [
    "uniform sampler2D tStreak; uniform vec3 uCol; uniform float uOpacity;",
    "varying float vA;",
    "void main() {",
    "  float a = texture2D(tStreak, gl_PointCoord).a * vA * uOpacity;",
    "  if (a < 0.004) discard;",
    "  gl_FragColor = vec4(uCol, a);",
    "}",
  ].join("\n");

  var MOTE_VERT = [
    "uniform vec3 uCam; uniform float uTime, uViewH, uProj;",
    "uniform vec3 uBox;",
    "attribute float aSeed;",
    "varying float vA;",
    "void main() {",
    "  vec3 p = position * uBox;",
    "  p += vec3(sin(uTime * 0.31 + aSeed * 40.0), sin(uTime * 0.23 + aSeed * 17.0) * 0.6, cos(uTime * 0.27 + aSeed * 23.0)) * 0.8;",
    "  vec3 wp = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;",
    "  vec4 mv = viewMatrix * vec4(wp, 1.0);",
    "  float dist = max(-mv.z, 0.3);",
    "  gl_Position = projectionMatrix * mv;",
    "  gl_PointSize = clamp((0.03 + aSeed * 0.05) * uViewH * 0.5 * uProj / dist, 1.0, 9.0);",
    "  float tw = 0.45 + 0.55 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 61.0);",
    "  vA = tw * (1.0 - smoothstep(6.0, 14.0, dist)) * smoothstep(0.4, 1.6, dist);",
    "}",
  ].join("\n");

  var MOTE_FRAG = [
    "uniform sampler2D tPuff; uniform vec3 uCol; uniform float uOpacity;",
    "varying float vA;",
    "void main() {",
    "  float a = texture2D(tPuff, gl_PointCoord).a * vA * uOpacity;",
    "  if (a < 0.003) discard;",
    "  gl_FragColor = vec4(uCol * a, a);",
    "}",
  ].join("\n");

  var SPRAY_VERT = [
    "uniform float uViewH, uProj;",
    "attribute float aSeed; attribute float aLife;",
    "varying float vA; varying float vGrow;",
    "void main() {",
    "  vec4 mv = viewMatrix * vec4(position, 1.0);",
    "  float dist = max(-mv.z, 0.4);",
    "  gl_Position = projectionMatrix * mv;",
    "  vGrow = clamp(aLife, 0.0, 1.0);",
    "  float size = 0.16 + vGrow * 1.0 + aSeed * 0.2;",
    "  gl_PointSize = clamp(size * uViewH * 0.5 * uProj / dist, 2.0, 300.0);",
    "  vA = sin(vGrow * 3.14159) * (1.0 - vGrow * 0.35);",
    "}",
  ].join("\n");

  var SPRAY_FRAG = [
    "uniform sampler2D tPuff; uniform vec3 uCol; uniform float uOpacity;",
    "varying float vA;",
    "void main() {",
    "  float a = texture2D(tPuff, gl_PointCoord).a * vA * uOpacity;",
    "  if (a < 0.003) discard;",
    "  gl_FragColor = vec4(uCol, a);",
    "}",
  ].join("\n");

  /**
   * Aerial particle systems. Returns a group to add to the scene and an
   * update(dt, time, camPos, car) hook driven from world.update.
   */
  AR.createParticles = function (opts) {
    opts = opts || {};
    var group = new T.Group();
    group.name = "particles";
    var puff = puffTexture();
    var streak = streakTexture();
    var NO = AR.GLSL_NOISE;
    var systems = {};

    /* --- mist hanging over the open water, fixed in the world ------------- */
    var lake = opts.lake || { x: 0, z: 0, y: 0, rx: 300, rz: 300 };
    var waterAt = opts.waterAt || null;
    var MIST_N = 120;
    var mistGeo = rngPoints(MIST_N, 4411);
    var rnd = AR.mulberry32(771);
    var placed = 0, tries = 0;
    while (placed < MIST_N && tries < MIST_N * 80) {
      tries++;
      var wx = lake.x + (rnd() * 2 - 1) * lake.rx;
      var wz = lake.z + (rnd() * 2 - 1) * lake.rz;
      if (waterAt && waterAt(wx, wz) > -1.5) continue; // open water only
      mistGeo.pos[placed * 3] = wx;
      mistGeo.pos[placed * 3 + 1] = lake.y + 1.2 + rnd() * 5.5;
      mistGeo.pos[placed * 3 + 2] = wz;
      placed++;
    }
    for (var m = placed; m < MIST_N; m++) mistGeo.pos[m * 3 + 1] = -5000; // park unused
    for (var m = 0; m < MIST_N; m++) {
      var ang = rnd() * Math.PI * 2, rad = Math.sqrt(rnd());
      mistGeo.pos[m * 3] = lake.x + Math.cos(ang) * rad * lake.rx;
      mistGeo.pos[m * 3 + 1] = lake.y + 1.5 + rnd() * 7.0;
      mistGeo.pos[m * 3 + 2] = lake.z + Math.sin(ang) * rad * lake.rz;
    }
    mistGeo.geo.attributes.position.needsUpdate = true;
    var mistMat = new T.ShaderMaterial({
      uniforms: {
        tPuff: { value: puff },
        uCam: { value: new T.Vector3() },
        uTime: { value: 0 },
        uViewH: { value: 720 },
        uProj: { value: 1.4 },
        uSunDir: { value: new T.Vector3(0.5, 0.2, 0.5) },
        uSunCol: { value: new T.Color(0.78, 0.62, 0.55) },
        uShadeCol: { value: new T.Color(0.32, 0.36, 0.52) },
        uOpacity: { value: 0.2 },
      },
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.NormalBlending,
    });
    var mist = new T.Points(mistGeo.geo, mistMat);
    mist.frustumCulled = false;
    mist.renderOrder = 3;
    group.add(mist);
    systems.mist = mist;

    /* --- low mist along the road verges, re-seeded around the car --------- */
    var VMIST_N = 26;
    var vmistGeo = rngPoints(VMIST_N, 8821);
    var vergeCourse = opts.course || null;
    var seedRnd = AR.mulberry32(6120);
    function seedVerge(s0) {
      if (!vergeCourse) return;
      var pArr = vmistGeo.geo.attributes.position.array;
      for (var k = 0; k < VMIST_N; k++) {
        var s = AR.mod(s0 + (k / VMIST_N) * 220, vergeCourse.length);
        var pt = vergeCourse.path.pointAt(s);
        var lat = (k % 2 ? 1 : -1) * (vergeCourse.half + 3.5 + seedRnd() * 12);
        pArr[k * 3] = pt.x + pt.nx * lat;
        pArr[k * 3 + 1] = vergeCourse.elevAt(s) + 0.9 + seedRnd() * 2.2;
        pArr[k * 3 + 2] = pt.z + pt.nz * lat;
      }
      vmistGeo.geo.attributes.position.needsUpdate = true;
    }
    seedVerge(0);
    var vmist = new T.Points(vmistGeo.geo, mistMat.clone());
    vmist.material.uniforms.tPuff.value = puff;
    vmist.material.uniforms.uOpacity.value = 0.16;
    vmist.frustumCulled = false;
    vmist.renderOrder = 3;
    group.add(vmist);
    systems.vmist = vmist;

    /* --- faint drizzle still falling after the storm ----------------------- */
    var DRIZZLE_N = 700;
    var dGeo = rngPoints(DRIZZLE_N, 1207);
    var drizzleMat = new T.ShaderMaterial({
      uniforms: {
        tStreak: { value: streak },
        uCam: { value: new T.Vector3() },
        uTime: { value: 0 },
        uViewH: { value: 720 },
        uProj: { value: 1.4 },
        uBox: { value: new T.Vector3(46, 26, 46) },
        uVel: { value: new T.Vector3(0, 9.5, 0) },
        uWind: { value: new T.Vector3(0.9, 0, 0.35) },
        uCol: { value: new T.Color(0.72, 0.78, 0.9) },
        uOpacity: { value: 0.5 },
      },
      vertexShader: DRIZZLE_VERT,
      fragmentShader: DRIZZLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.NormalBlending,
    });
    var drizzle = new T.Points(dGeo.geo, drizzleMat);
    drizzle.frustumCulled = false;
    drizzle.renderOrder = 4;
    group.add(drizzle);
    systems.drizzle = drizzle;

    /* --- sunlit dust motes drifting in the shafts -------------------------- */
    var MOTE_N = 190;
    var mGeo = rngPoints(MOTE_N, 5503);
    var moteMat = new T.ShaderMaterial({
      uniforms: {
        tPuff: { value: puff },
        uCam: { value: new T.Vector3() },
        uTime: { value: 0 },
        uViewH: { value: 720 },
        uProj: { value: 1.4 },
        uBox: { value: new T.Vector3(16, 9, 16) },
        uCol: { value: new T.Color(1.6, 1.15, 0.75) },
        uOpacity: { value: 0.5 },
      },
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    var motes = new T.Points(mGeo.geo, moteMat);
    motes.frustumCulled = false;
    motes.renderOrder = 5;
    group.add(motes);
    systems.motes = motes;

    /* --- tyre spray thrown up from the wet carriageway --------------------- */
    var SPRAY_N = 150;
    var sGeo = rngPoints(SPRAY_N, 3301);
    var sprayLife = new Float32Array(SPRAY_N);
    var sprayAge = new Float32Array(SPRAY_N);
    var sprayDur = new Float32Array(SPRAY_N);
    var sprayVel = new Float32Array(SPRAY_N * 3);
    var sprayAttrLife = new Float32Array(SPRAY_N);
    sGeo.geo.setAttribute("aLife", new T.BufferAttribute(sprayAttrLife, 1));
    for (var s0 = 0; s0 < SPRAY_N; s0++) { sprayLife[s0] = 0; sGeo.pos[s0 * 3 + 1] = -1000; }
    sGeo.geo.attributes.position.needsUpdate = true;
    var sprayMat = new T.ShaderMaterial({
      uniforms: {
        tPuff: { value: puff },
        uViewH: { value: 720 },
        uProj: { value: 1.4 },
        uCol: { value: new T.Color(0.74, 0.78, 0.86) },
        uOpacity: { value: 0.32 },
      },
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.NormalBlending,
    });
    var spray = new T.Points(sGeo.geo, sprayMat);
    spray.frustumCulled = false;
    spray.renderOrder = 4;
    group.add(spray);
    systems.spray = spray;

    var sprayCursor = 0;
    var sprayAcc = 0;
    var vmTimer = 0;

    function emitSpray(x, y, z, vx, vy, vz, dur) {
      var i = sprayCursor;
      sprayCursor = (sprayCursor + 1) % SPRAY_N;
      sGeo.pos[i * 3] = x; sGeo.pos[i * 3 + 1] = y; sGeo.pos[i * 3 + 2] = z;
      sprayVel[i * 3] = vx; sprayVel[i * 3 + 1] = vy; sprayVel[i * 3 + 2] = vz;
      sprayAge[i] = 0; sprayDur[i] = dur;
      sprayLife[i] = 1;
    }

    var api = {
      group: group,
      systems: systems,
      /** Viewport uniforms (pixels and projection y scale) for point sizing. */
      setViewport: function (h, projY) {
        var mats = [mistMat, vmist.material, drizzleMat, moteMat, sprayMat];
        for (var i = 0; i < mats.length; i++) {
          mats[i].uniforms.uViewH.value = h;
          mats[i].uniforms.uProj.value = projY;
        }
      },
      /** Density multiplier: 0 hides the group, 1 is the default, >1 thickens the mist. */
      setDensity: function (k) {
        k = Math.max(0, k || 0);
        group.visible = k > 0;
        mistMat.uniforms.uOpacity.value = 0.2 * Math.min(1.25, k);
        vmist.material.uniforms.uOpacity.value = 0.16 * Math.min(1.25, k);
        drizzleMat.uniforms.uOpacity.value = 0.5 * Math.min(1.2, k);
        moteMat.uniforms.uOpacity.value = 0.5 * Math.min(1.2, k);
        sprayMat.uniforms.uOpacity.value = 0.32 * Math.min(1.2, k);
      },
      update: function (dt, time, camPos, car, sunDir) {
        if (!group.visible) return;
        mistMat.uniforms.uCam.value.copy(camPos);
        mistMat.uniforms.uTime.value = time;
        if (sunDir) {
          mistMat.uniforms.uSunDir.value.copy(sunDir);
          vmist.material.uniforms.uSunDir.value.copy(sunDir);
        }
        drizzleMat.uniforms.uCam.value.copy(camPos);
        drizzleMat.uniforms.uTime.value = time;
        moteMat.uniforms.uCam.value.copy(camPos);
        moteMat.uniforms.uTime.value = time;

        // verge mist: re-seed a stretch of road ahead of the car now and then
        var vm = vmist.material.uniforms;
        vm.uCam.value.copy(camPos);
        vm.uTime.value = time;
        vmTimer -= dt;
        if (vmTimer <= 0 && vergeCourse) {
          vmTimer = 1.0;
          seedVerge((car && car.s !== undefined ? car.s : 0) + 15);
        }

        // tyre spray: only on the wet road, only at speed
        var speed = car ? Math.abs(car.speed || 0) : 0;
        if (speed > 8 && car) {
          sprayAcc += dt * Math.min(90, speed * 2.4);
          var fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
          var rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
          while (sprayAcc >= 1) {
            sprayAcc -= 1;
            var side = seedRnd() > 0.5 ? 1 : -1;
            var back = 1.45 + seedRnd() * 0.35;
            var lat2 = side * (0.86 + seedRnd() * 0.12);
            var px = car.x - fx * back + rx * lat2;
            var pz = car.z - fz * back + rz * lat2;
            var py = (car.y !== undefined ? car.y : (opts.groundY || 0)) + 0.12;
            var kick = 0.35 + seedRnd() * 0.5;
            emitSpray(
              px, py, pz,
              -fx * (1.5 + seedRnd() * 2.5) + rx * side * kick + (seedRnd() - 0.5) * 0.7,
              0.9 + seedRnd() * 1.7,
              -fz * (1.5 + seedRnd() * 2.5) + rz * side * kick + (seedRnd() - 0.5) * 0.7,
              0.55 + seedRnd() * 0.55
            );
          }
        }
        var moved = false;
        for (var i = 0; i < SPRAY_N; i++) {
          if (sprayLife[i] <= 0) continue;
          sprayAge[i] += dt;
          var t = sprayAge[i] / sprayDur[i];
          if (t >= 1) { sprayLife[i] = 0; sprayAttrLife[i] = 1.0; sGeo.pos[i * 3 + 1] = -1000; moved = true; continue; }
          var drag = Math.exp(-dt * 2.2);
          sprayVel[i * 3] *= drag;
          sprayVel[i * 3 + 2] *= drag;
          sprayVel[i * 3 + 1] = sprayVel[i * 3 + 1] * drag - 1.2 * dt;
          sGeo.pos[i * 3] += sprayVel[i * 3] * dt;
          sGeo.pos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
          sGeo.pos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
          sprayAttrLife[i] = t;
          moved = true;
        }
        if (moved) {
          sGeo.geo.attributes.position.needsUpdate = true;
          sGeo.geo.attributes.aLife.needsUpdate = true;
        }
      },
      dispose: function () {
        group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
      },
    };
    return api;
  };

  /* ------------------------- volumetric light cone ------------------------- */

  /**
   * A soft additive cone that fakes the light scattered by the mist around a
   * headlight. The far cap is closed with a radial falloff so the beam ends
   * softly instead of at a hard disc.
   */
  AR.makeLightCone = function (color, opts) {
    opts = opts || {};
    var length = opts.length || 15;
    var nearR = opts.nearR || 0.1;
    var farR = opts.farR || 1.15;
    var geo = new T.CylinderGeometry(farR, nearR, length, 28, 10, true);
    geo.translate(0, length / 2, 0);
    geo.rotateX(Math.PI / 2); // +Y becomes +Z: the beam points down the road
    var mat = new T.ShaderMaterial({
      uniforms: {
        uColor: { value: new T.Color(color[0], color[1], color[2]) },
        uTime: { value: 0 },
        uLength: { value: length },
        uIntensity: { value: opts.intensity || 0.5 },
      },
      vertexShader: [
        "uniform float uLength;",
        "varying vec3 vW; varying vec3 vN; varying float vAlong;",
        "void main() {",
        "  vec4 w = modelMatrix * vec4(position, 1.0);",
        "  vW = w.xyz;",
        "  vN = normalize(mat3(modelMatrix) * normal);",
        "  vAlong = clamp(position.z / uLength, 0.0, 1.0);",
        "  gl_Position = projectionMatrix * viewMatrix * w;",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 uColor; uniform float uTime, uIntensity;",
        "varying vec3 vW; varying vec3 vN; varying float vAlong;",
        AR.GLSL_NOISE,
        "void main() {",
        "  vec3 V = normalize(cameraPosition - vW);",
        "  vec3 N = normalize(vN);",
        "  // looking through the axis of the cone collects the most scattered light",
        "  float through = pow(abs(dot(N, V)), 1.5);",
        "  float fade = smoothstep(0.0, 0.06, vAlong) * pow(1.0 - vAlong, 1.6);",
        "  // mist drifting through the beam breaks it up",
        "  float mist = 0.55 + 0.45 * fxFbm2(vW.xz * 1.4 + vec2(uTime * 0.35, uTime * 0.2) + vW.y * 0.8);",
        "  float distFade = 1.0 - smoothstep(26.0, 70.0, length(cameraPosition - vW));",
        "  float a = through * fade * mist * distFade * uIntensity;",
        "  if (a < 0.004) discard;",
        "  gl_FragColor = vec4(uColor * a, a);",
        "}",
      ].join("\n"),
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      fog: false,
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.name = "lightCone";
    return mesh;
  };

  /* --------------------------- contact shadow decal --------------------------- */

  /** Soft blob that grounds the car: radial falloff, alpha multiplied under it. */
  AR.makeContactShadow = function (w, l) {
    var S = 128;
    var c = root.document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    var img = g.createImageData(S, S);
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1;
        // rounded rectangle falloff, soft at the edges
        var ax = Math.pow(Math.abs(dx), 4.0), ay = Math.pow(Math.abs(dy), 4.0);
        var r = Math.pow(ax + ay, 0.25);
        var a = clamp(1 - r, 0, 1);
        a = a * a * (3 - 2 * a) * 0.72;
        var i = (y * S + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 0;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
    var tex = new T.CanvasTexture(c);
    tex.colorSpace = T.NoColorSpace;
    var geo = new T.PlaneGeometry(w, l);
    geo.rotateX(-Math.PI / 2);
    var mat = new T.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.85,
      color: 0x000000, fog: false,
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.position.y = 0.03;
    mesh.renderOrder = 1;
    mesh.name = "contactShadow";
    return mesh;
  };
})(typeof window !== "undefined" ? window : globalThis);
