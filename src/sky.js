/*
 * Ridge Runner - the real sky.
 *
 * The dome is a photograph: a CC0 Poly Haven HDRI ("the sky is on fire", a
 * waterfront sunset) turned into two files under assets/sky/:
 *
 *   dusk.jpg  a 2048x1024 equirectangular frame, graded to the after-rain dusk
 *             of the reference and stored with the ACES tone curve inverted, so
 *             the renderer's own tone map lands back on the graded photograph.
 *   dusk.hdr  the same sky as a 512x256 Radiance RGBE file, carrying real
 *             radiance: it is what lights and reflects off the car, the lake and
 *             the puddles (prefiltered through PMREMGenerator), and its brightest
 *             sample gives the direction of the sun for the directional light.
 *
 * The lower hemisphere of the source (a promenade, railings, a streetlight) is
 * replaced with a smooth ground gradient, so nothing man-made ever shows up on
 * the horizon.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var T = root.THREE;

  /**
   * Parse a Radiance .hdr (RGBE, new-style RLE) file.
   * Returns RGBA float data ordered bottom-up, which is the layout a DataTexture
   * with flipY = false needs for three's equirectangular uv convention (v = 0 at
   * the south pole).
   */
  AR.parseHDR = function (buffer) {
    var b = new Uint8Array(buffer);
    var pos = 0;
    function line() {
      var s = pos;
      while (pos < b.length && b[pos] !== 10) pos++;
      var out = "";
      for (var i = s; i < pos; i++) out += String.fromCharCode(b[i]);
      pos++;
      return out;
    }
    var fmtOk = false;
    for (var guard = 0; guard < 64; guard++) {
      var ln = line();
      if (ln.length === 0) break;
      if (ln.indexOf("FORMAT=") === 0) fmtOk = ln.indexOf("32-bit_rle_rgbe") >= 0;
    }
    if (!fmtOk) throw new Error("not an RGBE HDR");
    var res = line().replace(/\s+/g, " ").trim();
    var m = /^-Y\s+(\d+)\s+\+X\s+(\d+)$/.exec(res);
    if (!m) throw new Error("unsupported resolution line: " + res);
    var h = parseInt(m[1], 10), w = parseInt(m[2], 10);

    var data = new Float32Array(w * h * 4);
    var scan = new Uint8Array(w * 4);
    for (var y = 0; y < h; y++) {
      var first = b[pos];
      var rle = first === 2 && b[pos + 1] === 2 && ((b[pos + 2] << 8) | b[pos + 3]) === w && w >= 8;
      if (rle) {
        pos += 4;
        for (var c = 0; c < 4; c++) {
          var x = 0;
          while (x < w) {
            var n = b[pos++];
            if (n > 128) {
              var run = n - 128, val = b[pos++];
              for (var k = 0; k < run && x < w; k++) scan[x * 4 + c] = val, x++;
            } else {
              for (var k2 = 0; k2 < n && x < w; k2++) scan[x * 4 + c] = b[pos++], x++;
            }
          }
        }
      } else {
        for (var i = 0; i < w * 4; i++) scan[i] = b[pos++];
      }
      // store bottom-up
      var o = (h - 1 - y) * w * 4;
      for (var x2 = 0; x2 < w; x2++) {
        var e = scan[x2 * 4 + 3];
        var d = o + x2 * 4;
        if (e === 0) { data[d] = data[d + 1] = data[d + 2] = 0; }
        else {
          var f = Math.pow(2, e - 136);
          data[d]     = (scan[x2 * 4]     + 0.5) * f;
          data[d + 1] = (scan[x2 * 4 + 1] + 0.5) * f;
          data[d + 2] = (scan[x2 * 4 + 2] + 0.5) * f;
        }
        data[d + 3] = 1;
      }
    }
    return { width: w, height: h, data: data };
  };

  /** Wrap an RGBE buffer as an equirectangular float texture, then prefilter it. */
  function buildEnvironment(renderer, hdr) {
    var w = hdr.width, h = hdr.height, data = hdr.data;
    var tex = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType);
    tex.mapping = T.EquirectangularReflectionMapping;
    tex.colorSpace = T.LinearSRGBColorSpace;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    var envMap = null;
    try {
      var pm = new T.PMREMGenerator(renderer);
      envMap = pm.fromEquirectangular(tex).texture;
      pm.dispose();
    } catch (err) {
      envMap = null;
    }

    // sun: brightest sample of the upper hemisphere
    var best = -1, bx = 0, by = h >> 1;
    for (var y = (h >> 1); y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        var l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
        if (l > best) { best = l; bx = x; by = y; }
      }
    }
    var u = (bx + 0.5) / w;
    var v = (by + 0.5) / h;
    var lon = (u - 0.5) * Math.PI * 2;
    // the sun sits almost on the horizon in the photograph; lift the light a
    // little so the slopes still read and the shadows stay long
    var lat = Math.max(0.19, (v - 0.5) * Math.PI);
    var sunDir = new T.Vector3(
      Math.cos(lat) * Math.cos(lon),
      Math.sin(lat),
      Math.cos(lat) * Math.sin(lon)
    ).normalize();

    // horizon colour: mean of the rows just above the horizon, linear
    var hr = 0, hg = 0, hb = 0, hn = 0;
    for (var yy = Math.floor(h * 0.47); yy < Math.floor(h * 0.5); yy++) {
      for (var xx = 0; xx < w; xx++) {
        var j = (yy * w + xx) * 4;
        hr += data[j]; hg += data[j + 1]; hb += data[j + 2]; hn++;
      }
    }
    var horizon = new T.Color(hr / hn, hg / hn, hb / hn);

    return { envMap: envMap, sunDir: sunDir, horizon: horizon, sunRadiance: best, map: tex };
  }

  /**
   * Fetch and prepare the sky. Never rejects: a missing or broken file resolves
   * with ok = false and the world falls back to the procedural dusk gradient.
   */
  AR.loadSky = function (renderer, opt) {
    opt = opt || {};
    var jpgUrl = opt.jpg || "assets/sky/dusk.jpg";
    var hdrUrl = opt.hdr || "assets/sky/dusk.hdr";
    var loader = new T.TextureLoader();
    var jobs = [
      fetch(hdrUrl).then(function (r) {
        if (!r.ok) throw new Error("sky hdr " + r.status);
        return r.arrayBuffer();
      }).then(function (buf) {
        return AR.parseHDR(buf);
      }).then(function (h) { if (opt.onProgress) opt.onProgress(); return h; }, function (e) { if (opt.onProgress) opt.onProgress(); throw e; }),
      loader.loadAsync(jpgUrl).then(function (t) { if (opt.onProgress) opt.onProgress(); return t; }, function (e) { if (opt.onProgress) opt.onProgress(); throw e; }),
    ];
    return Promise.all(jobs).then(function (res) {
      var hdr = res[0], bg = res[1];
      var env = buildEnvironment(renderer, hdr);
      bg.colorSpace = T.SRGBColorSpace;
      bg.mapping = T.EquirectangularReflectionMapping;
      bg.wrapS = T.RepeatWrapping;
      bg.wrapT = T.ClampToEdgeWrapping;
      bg.minFilter = T.LinearMipmapLinearFilter;
      bg.magFilter = T.LinearFilter;
      bg.generateMipmaps = true;
      bg.anisotropy = 4;
      bg.needsUpdate = true;
      return {
        ok: true,
        bg: bg,
        envMap: env.envMap,
        sunDir: env.sunDir,
        horizon: env.horizon,
        sunRadiance: env.sunRadiance,
      };
    }).catch(function (err) {
      AR._skyError = String((err && err.message) || err);
      return { ok: false };
    });
  };

  /**
   * The dome: a big inside-out sphere that samples the equirect photograph along
   * the view direction, so clouds stay put in the world as the camera turns.
   */
  AR.makeSkyDome = function (sky) {
    var geo = new T.SphereGeometry(1, 48, 32);
    var mat = new T.ShaderMaterial({
      uniforms: {
        uSky: { value: sky.bg },
        uGain: { value: 1.0 },
        uTime: { value: 0 },
      },
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: [
        "varying vec3 vDir;",
        "void main(){",
        "  vDir = position;",
        "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
        "  gl_Position = projectionMatrix * mv;",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform sampler2D uSky;",
        "uniform float uGain, uTime;",
        "varying vec3 vDir;",
        "void main(){",
        "  vec3 d = normalize(vDir);",
        "  vec2 uv = vec2(atan(d.z, d.x) * 0.15915494309189535 + 0.5,",
        "                 asin(clamp(d.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5);",
        "  vec3 c = texture2D(uSky, uv).rgb * uGain;",
        "  gl_FragColor = vec4(c, 1.0);",
        "  #include <tonemapping_fragment>",
        "  #include <colorspace_fragment>",
        "}",
      ].join("\n"),
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.scale.setScalar(6000);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    mesh.name = "skyDome";
    return mesh;
  };
})(typeof window !== "undefined" ? window : globalThis);
