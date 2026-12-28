/*
 * Ridge Runner - the 3D world.
 *
 * Sky dome, low sun with shadows, a reflective procedural lake, the terrain
 * mesh, the asphalt ribbon with its guardrails, spruce forest, boulders, the
 * start gate and the chevron boards on the tightest bends.
 * Uses the global THREE (vendor/three.min.js).
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var T = root.THREE;
  var TAU = AR.TAU, clamp = AR.clamp, lerp = AR.lerp;

  // Colours are linear scene values, chosen so that after ACES tone mapping
  // they land on a wet after-rain dusk: deep blue zenith, pink cloud deck,
  // peach horizon glow over a damp grey carriageway.
  var SKY_TOP = [0.03, 0.26, 1.45]; // zenith: deep evening blue
  var SKY_MID = [0.05, 0.36, 2.3]; // mid sky: saturated evening blue
  var SKY_HZ = [0.72, 0.34, 0.33]; // warm pink horizon band of the photo sky
  var FOG_COL = [0.42, 0.29, 0.44]; // mauve distance haze, taken from the photo sky's low band
  var SUN_COL = [1.0, 0.56, 0.44]; // low warm sun
  var GLOW_COL = [3.0, 0.9, 0.48]; // orange-pink sunset glow at the horizon
  var CLOUD_LIT = [4.0, 1.45, 1.3]; // sunlit cloud tops: peach white
  var CLOUD_SHADE = [0.42, 0.44, 0.95]; // cloud bellies: blue-violet
  var LAKE_DEEP = [0.018, 0.062, 0.085]; // deep dusk slate-teal
  var LAKE_SHALLOW = [0.06, 0.215, 0.21]; // dim turquoise near the shore

  function col(arr) { return new T.Color(arr[0], arr[1], arr[2]); }

  /** 2D canvas -> THREE canvas texture. */
  function canvasTex(w, h, draw, srgb) {
    var c = root.document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    var tex = new T.CanvasTexture(c);
    if (srgb !== false) tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }


  /**
   * Derive a tangent-space normal map and a roughness map from the luminance of
   * an already-drawn tile (stone courses, etc.), so every procedural surface can
   * carry the same relief and wetness variation a photographed map would.
   */
  function normalRoughFromCanvas(src, opts) {
    opts = opts || {};
    var W = src.width, H = src.height;
    var sg = src.getContext("2d", { willReadFrequently: true });
    var data = sg.getImageData(0, 0, W, H).data;
    var hgt = new Float32Array(W * H);
    var i;
    for (i = 0; i < W * H; i++) {
      hgt[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
    }
    // one box pass so the relief is a rounded stone edge, not a stairstep
    var blur = new Float32Array(W * H);
    for (var y = 0; y < H; y++) {
      var r0 = y * W, rp = ((y - 1 + H) % H) * W, rn = ((y + 1) % H) * W;
      for (var x = 0; x < W; x++) {
        var xm = (x - 1 + W) % W, xp = (x + 1) % W;
        blur[r0 + x] = (hgt[rp + xm] + hgt[rp + x] * 2 + hgt[rp + xp] +
          hgt[r0 + xm] + hgt[r0 + x] * 2 + hgt[r0 + xp] +
          hgt[rn + xm] + hgt[rn + x] * 2 + hgt[rn + xp]) / 12;
      }
    }
    hgt = blur;
    var strength = opts.strength || 5.0;
    var nc = root.document.createElement("canvas");
    nc.width = W; nc.height = H;
    var ng = nc.getContext("2d");
    var nimg = ng.createImageData(W, H);
    var rc = root.document.createElement("canvas");
    rc.width = W; rc.height = H;
    var rgc = rc.getContext("2d");
    var rimg = rgc.createImageData(W, H);
    var rnd = AR.mulberry32(opts.seed || 71);
    var dry = opts.dry === undefined ? 0.92 : opts.dry;
    var wet = opts.wet === undefined ? 0.5 : opts.wet;
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        var xm2 = (x - 1 + W) % W, xp2 = (x + 1) % W;
        var ym2 = (y - 1 + H) % H, yp2 = (y + 1) % H;
        var dx = (hgt[y * W + xp2] - hgt[y * W + xm2]) * strength;
        var dy = (hgt[yp2 * W + x] - hgt[ym2 * W + x]) * strength;
        var nx = -dx, ny = dy, nz = 1.0;
        var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        var idx = (y * W + x) * 4;
        nimg.data[idx] = (nx / l * 0.5 + 0.5) * 255;
        nimg.data[idx + 1] = (ny / l * 0.5 + 0.5) * 255;
        nimg.data[idx + 2] = (nz / l * 0.5 + 0.5) * 255;
        nimg.data[idx + 3] = 255;
        // mortar and dark pits are rough, the damp stone faces are smoother
        var h = hgt[y * W + x];
        var rv = clamp(dry + (wet - dry) * Math.pow(h, 0.8) + (rnd() - 0.5) * 0.08, 0.2, 1.0);
        rimg.data[idx] = rimg.data[idx + 1] = rimg.data[idx + 2] = rv * 255;
        rimg.data[idx + 3] = 255;
      }
    }
    ng.putImageData(nimg, 0, 0);
    rgc.putImageData(rimg, 0, 0);
    var ntex = new T.CanvasTexture(nc);
    ntex.colorSpace = T.NoColorSpace;
    ntex.wrapS = ntex.wrapT = T.RepeatWrapping;
    ntex.anisotropy = 8;
    var rtex = new T.CanvasTexture(rc);
    rtex.colorSpace = T.NoColorSpace;
    rtex.wrapS = rtex.wrapT = T.RepeatWrapping;
    rtex.anisotropy = 8;
    return { normal: ntex, rough: rtex };
  }

  /* --------------------------- real-world textures --------------------------- */

  /**
   * CC0 photographic textures (Poly Haven / Texture Haven via aframe-enviropacks).
   * Albedo maps are sRGB JPEGs; the water normal map is generated from a wave
   * spectrum. Everything degrades gracefully to a flat fallback texture when a
   * file cannot be fetched.
   */
  var TEXTURE_URLS = {
    grass: "assets/tex/grass.jpg",
    forest: "assets/tex/forest.jpg",
    rock: "assets/tex/rock.jpg",
    snow: "assets/tex/snow.jpg",
    bark: "assets/tex/bark.jpg",
    water: "assets/tex/water_n.jpg",
    // photographic normal and occlusion maps for the same Poly Haven materials
    grassN: "assets/tex/grass_n.jpg",
    forestN: "assets/tex/forest_n.jpg",
    rockN: "assets/tex/rock_n.jpg",
    grassAo: "assets/tex/grass_ao.jpg",
    forestAo: "assets/tex/forest_ao.jpg",
  };

  /** Maps that carry data (normals, occlusion, ripples) rather than colour. */
  var DATA_MAPS = { water: 1, grassN: 1, forestN: 1, rockN: 1, grassAo: 1, forestAo: 1 };

  /** Linear-space mean colour of each albedo map: sampled/mean gives detail around 1. */
  AR.TEX_MEAN = {
    grass: [0.166, 0.119, 0.0166],
    forest: [0.338, 0.218, 0.132],
    rock: [0.221, 0.148, 0.089],
    snow: [0.752, 0.819, 0.874],
    bark: [0.114, 0.093, 0.049],
  };

  function flatTexture(r, g, b) {
    var d = new Uint8Array([r, g, b, 255]);
    var t = new T.DataTexture(d, 1, 1, T.RGBAFormat);
    t.needsUpdate = true;
    return t;
  }

  AR.loadWorldTextures = function (renderer, onProgress) {
    var loader = new T.TextureLoader();
    var aniso = 8;
    try { aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
    var keys = Object.keys(TEXTURE_URLS);
    var out = {};
    var jobs = keys.map(function (k) {
      return loader.loadAsync(TEXTURE_URLS[k]).then(function (t) {
        t.wrapS = t.wrapT = T.RepeatWrapping;
        t.colorSpace = DATA_MAPS[k] ? T.NoColorSpace : T.SRGBColorSpace;
        t.anisotropy = aniso;
        t.minFilter = T.LinearMipmapLinearFilter;
        t.magFilter = T.LinearFilter;
        t.needsUpdate = true;
        out[k] = t;
        if (onProgress) onProgress();
      }).catch(function () { out[k] = null; if (onProgress) onProgress(); });
    });
    return Promise.all(jobs).then(function () {
      // fallbacks so the shaders never sample an empty unit
      if (!out.grass) out.grass = flatTexture(128, 128, 128);
      if (!out.forest) out.forest = flatTexture(128, 128, 128);
      if (!out.rock) out.rock = flatTexture(128, 128, 128);
      if (!out.snow) out.snow = flatTexture(200, 200, 200);
      if (!out.bark) out.bark = flatTexture(96, 80, 60);
      if (!out.water) out.water = flatTexture(128, 128, 255);
      if (!out.grassN) out.grassN = out.forestN = out.rockN = flatTexture(128, 128, 255);
      if (!out.grassAo) out.grassAo = out.forestAo = flatTexture(235, 235, 235);
      out.missing = keys.filter(function (k) { return !out[k]; });
      return out;
    });
  };

  /* --------------------------- procedural textures --------------------------- */

  /**
   * Where the water lies on the road, as a 512x2048 field of 0..1 (0 = damp
   * tarmac, 1 = standing water). Shared by everything that depends on it: the
   * albedo darkens where water sits, the wet map drives the shine there, and
   * the water normal map is derived from the same field.
   *
   * The maps are laid out on the road's own UVs and tile with the albedo:
   * 512 px across 11.9 m and 2048 px along the 18 m tile (114 px/m along).
   */
  function roadWaterMask() {
    var W = 512, H = 2048;
    var doc = root.document;
    var rnd = AR.mulberry32(90210);

    // ---- water coverage: soft blobs added together --------------------------
    var mc = doc.createElement("canvas");
    mc.width = W; mc.height = H;
    var mg = mc.getContext("2d", { willReadFrequently: true });
    mg.fillStyle = "#000";
    mg.fillRect(0, 0, W, H);
    mg.globalCompositeOperation = "lighter";

    function blob(cx, cy, rx, ry, a, soft) {
      for (var oy = -H; oy <= H; oy += H) {     // tile-safe vertically
        var gy = cy + oy;
        if (gy + ry < 0 || gy - ry > H) continue;
        var rg = mg.createRadialGradient(0, 0, 0, 0, 0, 1);
        rg.addColorStop(0, "rgba(255,255,255," + a.toFixed(3) + ")");
        rg.addColorStop(soft === undefined ? 0.52 : soft, "rgba(255,255,255," + (a * 0.8).toFixed(3) + ")");
        rg.addColorStop(1, "rgba(255,255,255,0)");
        mg.save();
        mg.translate(cx, gy);
        mg.scale(rx, ry);
        mg.fillStyle = rg;
        mg.beginPath(); mg.arc(0, 0, 1, 0, Math.PI * 2); mg.fill();
        mg.restore();
      }
    }

    var i, cx, cy;
    // Water does not sit on a road in beads. After rain it lies in irregular
    // sheets and shallow pools, runs in long streaks down the wheel tracks and
    // gathers along the kerb gutter. `sheet` builds one patch from overlapping
    // blobs so its outline is rag-edged instead of a tidy oval.
    function sheet(cx0, cy0, sx, sy, a, n, spread) {
      var sp = spread === undefined ? 1.5 : spread;
      for (var k = 0; k < n; k++) {
        var ox = (rnd() - 0.5) * sx * sp * 2, oy = (rnd() - 0.5) * sy * sp * 2;
        var rr = 0.52 + rnd() * 0.62;
        blob(cx0 + ox, cy0 + oy, sx * rr, sy * rr, a * (0.55 + rnd() * 0.5), 0.62);
      }
    }

    // The tile is 11.9 m across and 18 m along (2048 px, so 114 px per metre
    // along the road and 43 across). Water lies in streaks down the wheel
    // tracks, in a few shallow pools, along both kerb gutters and in thin
    // runnels; every shape wraps round the tile so the 18 m repeat is seamless.
    // streaks of water lying in the wheel tracks: narrow, a metre or two long
    for (i = 0; i < 38; i++) {
      var tr = i % 2 ? 0.21 : 0.79;
      sheet(W * (tr + (rnd() - 0.5) * 0.055), rnd() * H,
            W * (0.010 + rnd() * 0.010), H * (0.05 + rnd() * 0.11),
            0.34 + rnd() * 0.2, 3, 1.4);
    }
    // shallow pools: the obvious patches you steer around, 0.6 to 1.4 m wide
    for (i = 0; i < 24; i++) {
      cx = W * (0.11 + rnd() * 0.78);
      sheet(cx, rnd() * H,
            W * (0.018 + rnd() * 0.024), H * (0.022 + rnd() * 0.036),
            0.26 + rnd() * 0.2, 6, 1.5);
    }
    // water gathering along the kerb gutter, both sides
    for (i = 0; i < 18; i++) {
      var gu = i % 2 ? 0.05 : 0.95;
      sheet(W * (gu + (rnd() - 0.5) * 0.022), rnd() * H,
            W * (0.006 + rnd() * 0.006), H * (0.05 + rnd() * 0.11),
            0.34 + rnd() * 0.2, 3, 1.3);
    }
    // thin runnels of water creeping along the crown of the lane
    for (i = 0; i < 40; i++) {
      cx = W * (0.08 + rnd() * 0.84);
      sheet(cx, rnd() * H, W * 0.0045, H * (0.02 + rnd() * 0.05), 0.42 + rnd() * 0.2, 2, 1.2);
    }

    // coverage -> water mask (0 damp tarmac, 1 standing water). A firm but
    // soft-edged water line: damp film from 0.22, standing water above 0.52.
    var mData = mg.getImageData(0, 0, W, H).data;
    var mask = new Float32Array(W * H);
    for (var mi = 0; mi < W * H; mi++) {
      var cover = mData[mi * 4] / 255;
      var mv = clamp((cover - 0.22) / 0.30, 0, 1);
      mask[mi] = mv * mv * (3 - 2 * mv);
    }
    return { W: W, H: H, p: mask };
  }

  /**
   * The wet-road maps, built together so the shine and its shape agree:
   *
   *   wet    R = water mask (drives clearcoat), G = roughness. The bare
   *          carriageway is matte damp aggregate (roughness 0.78 to 0.96, no
   *          clearcoat at all); only the water that actually sits on it is a
   *          mirror.
   *   dropN  tangent-space normal map of the same water: a sheet of water is
   *          flat inside, so the map describes only the softened meniscus at
   *          the water's edge plus a little aggregate grain rippling through
   *          the film.
   */
  function roadWetMaps(mask) {
    var W = mask.W, H = mask.H;
    var doc = root.document;
    var rnd = AR.mulberry32(1311);
    var i;

    // ---- damp tarmac roughness (matte, 0.78 .. 0.96) -------------------------
    var rc = doc.createElement("canvas");
    rc.width = W; rc.height = H;
    var rg2 = rc.getContext("2d", { willReadFrequently: true });
    rg2.fillStyle = "#e6e6e6";            // matte damp aggregate, roughness ~0.90
    rg2.fillRect(0, 0, W, H);
    for (i = 0; i < 26; i++) {
      var px = rnd() * W, py = rnd() * H, pr = 60 + rnd() * 170;
      var pg = rg2.createRadialGradient(px, py, 0, px, py, pr);
      var damp = rnd() > 0.5;
      pg.addColorStop(0, damp ? "rgba(196,196,196,0.5)" : "rgba(248,248,248,0.35)");
      pg.addColorStop(1, "rgba(230,230,230,0)");
      rg2.fillStyle = pg;
      rg2.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }
    for (i = 0; i < 22000; i++) {           // aggregate grain
      var gv = rnd();
      rg2.fillStyle = gv > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
      rg2.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }

    // ---- water normals: meniscus at the edge, ripples from the grain --------
    var rData = rg2.getImageData(0, 0, W, H).data;
    var height = new Float32Array(mask.p);
    // soften the height field: the edge of a sheet of water is a rounded
    // meniscus a few centimetres wide, not a cliff. Two 3x3 box passes.
    var tmp = new Float32Array(W * H);
    for (var pass = 0; pass < 2; pass++) {
      for (var yy = 0; yy < H; yy++) {
        var r0 = yy * W, rp = ((yy - 1 + H) % H) * W, rn = ((yy + 1) % H) * W;
        for (var xx = 0; xx < W; xx++) {
          var xm = xx > 0 ? xx - 1 : 0, xp = xx < W - 1 ? xx + 1 : W - 1;
          tmp[r0 + xx] = (height[rp + xm] + height[rp + xx] * 2 + height[rp + xp] +
            height[r0 + xm] + height[r0 + xx] * 2 + height[r0 + xp] +
            height[rn + xm] + height[rn + xx] * 2 + height[rn + xp]) / 12;
        }
      }
      height.set(tmp);
    }
    // the tarmac teeth show through a thin film, so let the aggregate grain
    // ripple the water surface a little: reflections break up like real water
    var grain = new Float32Array(W * H);
    for (i = 0; i < W * H; i++) grain[i] = (rData[i * 4] / 255 - 0.86) * 0.55;
    for (yy = 0; yy < H; yy++) {
      r0 = yy * W; rp = ((yy - 1 + H) % H) * W; rn = ((yy + 1) % H) * W;
      for (xx = 0; xx < W; xx++) {
        xm = xx > 0 ? xx - 1 : 0; xp = xx < W - 1 ? xx + 1 : W - 1;
        var gsum = (grain[rp + xm] + grain[rp + xx] * 2 + grain[rp + xp] +
          grain[r0 + xm] + grain[r0 + xx] * 2 + grain[r0 + xp] +
          grain[rn + xm] + grain[rn + xx] * 2 + grain[rn + xp]) / 12;
        height[r0 + xx] += gsum * 0.16;
      }
    }

    var out = doc.createElement("canvas");
    out.width = W; out.height = H;
    var og = out.getContext("2d");
    var img = og.createImageData(W, H);
    var outN = doc.createElement("canvas");
    outN.width = W; outN.height = H;
    var ogn = outN.getContext("2d");
    var imgN = ogn.createImageData(W, H);
    var SLOPE = 2.4;
    for (var y = 0; y < H; y++) {
      var y0 = ((y - 1 + H) % H) * W, y1 = ((y + 1) % H) * W, yc = y * W;
      for (var x = 0; x < W; x++) {
        i = yc + x;
        var p2 = height[i];
        var rough = rData[i * 4] / 255;
        rough = lerp(rough, 0.035, p2);                   // water is a mirror
        var o = i * 4;
        img.data[o] = Math.round(p2 * 255);
        img.data[o + 1] = Math.round(clamp(rough, 0, 1) * 255);
        img.data[o + 2] = Math.round(p2 * 255);
        img.data[o + 3] = 255;

        // height gradient -> tangent-space normal (u across, v along the road)
        var hx = (height[yc + Math.min(W - 1, x + 1)] - height[yc + Math.max(0, x - 1)]) * 0.5;
        var hy = (height[y1 + x] - height[y0 + x]) * 0.5;
        var nx = -hx * SLOPE, ny = hy * SLOPE;
        var ln = Math.sqrt(nx * nx + ny * ny + 1);
        imgN.data[o] = Math.round((nx / ln * 0.5 + 0.5) * 255);
        imgN.data[o + 1] = Math.round((ny / ln * 0.5 + 0.5) * 255);
        imgN.data[o + 2] = Math.round((1 / ln * 0.5 + 0.5) * 255);
        imgN.data[o + 3] = 255;
      }
    }
    og.putImageData(img, 0, 0);
    ogn.putImageData(imgN, 0, 0);

    function finish(canvas) {
      var t = new T.CanvasTexture(canvas);
      t.colorSpace = T.NoColorSpace;
      t.anisotropy = 8;
      t.wrapS = T.ClampToEdgeWrapping;
      t.wrapT = T.RepeatWrapping;
      // the wet maps share the road's own tiling: the albedo's v runs 0..1 every
      // 18 m, and the water is darkened into that same albedo, so the shine and
      // the dark patch land on exactly the same spot when both use repeat (1, 1)
      return t;
    }
    return { wet: finish(out), dropN: finish(outN) };
  }

  /**
   * The carriageway: 11.2 m wide, tiled every 18 m along the road.
   *
   * Neutral grey damp asphalt with the aggregate readable up close, painted
   * lines that stay crisp (solid edge lines and a dashed centre line), and a
   * matching grain normal map so the surface catches light like real tarmac
   * instead of reading as a flat painted slab. Water and its shine come from
   * the separate wet maps; nothing here is glossy.
   */
  function roadSurface(water) {
    var W = 1024, H = 2048;
    var doc = root.document;
    var rnd = AR.mulberry32(4242);

    var c = doc.createElement("canvas");
    c.width = W; c.height = H;
    var g = c.getContext("2d", { willReadFrequently: true });

    // damp asphalt: a mid grey. The warm cast is deliberate: the dusk sky
    // lights the scene blue, so this lands as neutral grey on screen.
    g.fillStyle = "#463f3c";
    g.fillRect(0, 0, W, H);

    // old and new tarmac: large soft tonal patches, light and dark in balance
    var i;
    for (i = 0; i < 130; i++) {
      var bx = rnd() * W, by = rnd() * H, br = 70 + rnd() * 230;
      var bg = g.createRadialGradient(bx, by, 0, bx, by, br);
      bg.addColorStop(0, rnd() > 0.5 ? "rgba(28,25,24,0.20)" : "rgba(160,152,144,0.16)");
      bg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = bg;
      g.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    // aggregate: coarse stones first, then sand, both neutral greys
    for (i = 0; i < 14000; i++) {
      var light = rnd() > 0.46;
      g.fillStyle = light
        ? "rgba(182,173,163," + (0.16 + rnd() * 0.34).toFixed(2) + ")"
        : "rgba(22,19,18," + (0.16 + rnd() * 0.34).toFixed(2) + ")";
      var sw = 1 + rnd() * 2.6;
      g.fillRect(rnd() * W, rnd() * H, sw, sw);
    }
    for (i = 0; i < 46000; i++) {
      var fine = rnd() > 0.5;
      g.fillStyle = fine
        ? "rgba(200,190,178," + (0.07 + rnd() * 0.15).toFixed(2) + ")"
        : "rgba(14,12,11," + (0.07 + rnd() * 0.17).toFixed(2) + ")";
      g.fillRect(rnd() * W, rnd() * H, 1, 1 + rnd() * 1.4);
    }

    // rubbered-in wheel tracks: slightly darker and smoother where the tyres run
    var track = g.createLinearGradient(0, 0, W, 0);
    track.addColorStop(0.02, "rgba(0,0,0,0)");
    track.addColorStop(0.13, "rgba(20,17,16,0.16)");
    track.addColorStop(0.21, "rgba(20,17,16,0.24)");
    track.addColorStop(0.31, "rgba(20,17,16,0.05)");
    track.addColorStop(0.45, "rgba(0,0,0,0)");
    track.addColorStop(0.55, "rgba(0,0,0,0)");
    track.addColorStop(0.69, "rgba(20,17,16,0.05)");
    track.addColorStop(0.79, "rgba(20,17,16,0.24)");
    track.addColorStop(0.87, "rgba(20,17,16,0.16)");
    track.addColorStop(0.98, "rgba(0,0,0,0)");
    g.fillStyle = track;
    g.fillRect(0, 0, W, H);

    // fresh repair patches on one lane or the other, laid with a straight edge
    for (i = 0; i < 4; i++) {
      var pw = 170 + rnd() * 240, ph = 200 + rnd() * 420;
      var px = rnd() < 0.5 ? 60 + rnd() * (W / 2 - pw - 60) : W / 2 + rnd() * (W / 2 - pw - 60);
      var py = rnd() * (H - ph);
      g.fillStyle = rnd() > 0.5 ? "rgba(16,14,13,0.22)" : "rgba(146,138,130,0.14)";
      g.fillRect(px, py, pw, ph);
      g.strokeStyle = "rgba(10,11,13,0.42)"; g.lineWidth = 2;
      g.strokeRect(px, py, pw, ph);
    }

    // tar seams across the carriageway, every 6 m, dark and slightly ragged
    g.strokeStyle = "rgba(10,11,14,0.5)";
    g.lineWidth = 3;
    for (i = 0; i < 3; i++) {
      var sy = (i + 0.5) * H / 3 + (rnd() - 0.5) * 30;
      g.beginPath();
      for (var x = 0; x <= W; x += 10) g.lineTo(x, sy + Math.sin(x * 0.019 + i * 2.1) * 3 + (rnd() - 0.5) * 1.6);
      g.stroke();
    }

    // hairline cracks
    g.strokeStyle = "rgba(8,9,11,0.42)"; g.lineWidth = 1.3;
    for (var cr = 0; cr < 12; cr++) {
      g.beginPath();
      var cx0 = 60 + rnd() * (W - 120), cy0 = rnd() * H;
      g.moveTo(cx0, cy0);
      var px2 = cx0, py2 = cy0;
      for (var st = 0; st < 8; st++) {
        px2 += (rnd() - 0.5) * 40; py2 += 20 + rnd() * 16;
        g.lineTo(px2, py2);
      }
      g.stroke();
    }

    // ---- painted lines: solid edges and a dashed centre, crisp and bright ----
    // the asphalt spans u 0.02..0.98 (11.2 m), so 1 px across is about 1.1 cm
    function wear(x0, wd, y0, y1, n) {
      for (var k = 0; k < n; k++) {
        g.fillStyle = "rgba(52,56,62," + (0.3 + rnd() * 0.5).toFixed(2) + ")";
        g.fillRect(x0 + rnd() * wd, y0 + rnd() * (y1 - y0), 1 + rnd() * 2.2, 2 + rnd() * 7);
      }
    }
    var EDGE_W = 16;
    var lineCol = "#e9ecf1";
    g.fillStyle = lineCol;
    g.fillRect(34, 0, EDGE_W, H);
    g.fillRect(W - 34 - EDGE_W, 0, EDGE_W, H);
    wear(34, EDGE_W, 0, H, 700);
    wear(W - 34 - EDGE_W, EDGE_W, 0, H, 700);

    // centre line: 3 m dashes with 3 m gaps (three per 18 m tile)
    var DASH_W = 14, seg = H / 6;
    g.fillStyle = lineCol;
    for (var k2 = 0; k2 < 6; k2 += 2) g.fillRect(W / 2 - DASH_W / 2, k2 * seg + 12, DASH_W, seg - 24);
    for (i = 0; i < 420; i++) {
      g.fillStyle = "rgba(52,56,62," + (0.3 + rnd() * 0.5).toFixed(2) + ")";
      g.fillRect(W / 2 - DASH_W / 2 + rnd() * DASH_W, rnd() * H, 1 + rnd() * 2.2, 2 + rnd() * 7);
    }

    var map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 16;
    map.wrapS = T.ClampToEdgeWrapping;
    map.wrapT = T.RepeatWrapping;

    // ---- grain normal map: the aggregate micro-relief, read from the albedo --
    var n = doc.createElement("canvas");
    n.width = W; n.height = H;
    var ng = n.getContext("2d", { willReadFrequently: true });
    var src = g.getImageData(0, 0, W, H).data;
    // height = albedo luminance, softened a little so the stones read as
    // rounded grains rather than as pixel steps
    var hgt = new Float32Array(W * H);
    for (i = 0; i < W * H; i++) {
      hgt[i] = (src[i * 4] * 0.3 + src[i * 4 + 1] * 0.59 + src[i * 4 + 2] * 0.11) / 255;
    }
    var blur = new Float32Array(W * H);
    for (var y = 0; y < H; y++) {
      var yc = y * W, yp = ((y - 1 + H) % H) * W, yn = ((y + 1) % H) * W;
      for (var xx = 0; xx < W; xx++) {
        var xm = xx > 0 ? xx - 1 : 0, xp = xx < W - 1 ? xx + 1 : W - 1;
        blur[yc + xx] = (hgt[yc + xm] + hgt[yc + xx] * 2 + hgt[yc + xp] +
          hgt[yp + xm] + hgt[yp + xx] * 2 + hgt[yp + xp] +
          hgt[yn + xm] + hgt[yn + xx] * 2 + hgt[yn + xp]) / 12;
      }
    }
    var out = ng.createImageData(W, H);
    var SLOPE = 2.6;
    for (y = 0; y < H; y++) {
      yc = y * W; yp = ((y - 1 + H) % H) * W; yn = ((y + 1) % H) * W;
      for (xx = 0; xx < W; xx++) {
        xm = xx > 0 ? xx - 1 : 0; xp = xx < W - 1 ? xx + 1 : W - 1;
        var dx = (blur[yc + xp] - blur[yc + xm]) * 0.5 * SLOPE;
        var dy = (blur[yn + xx] - blur[yp + xx]) * 0.5 * SLOPE;
        var ln = Math.sqrt(dx * dx + dy * dy + 1);
        var o = (yc + xx) * 4;
        out.data[o] = Math.round((-dx / ln * 0.5 + 0.5) * 255);
        out.data[o + 1] = Math.round((dy / ln * 0.5 + 0.5) * 255);
        out.data[o + 2] = Math.round((1 / ln * 0.5 + 0.5) * 255);
        out.data[o + 3] = 255;
      }
    }
    ng.putImageData(out, 0, 0);

    // ---- water darkens the tarmac it lies on ---------------------------------
    // The albedo was read above for the grain normal, so the wet patches can
    // now be darkened in place: wet aggregate holds less scattered light, and
    // the dark patch plus its bright sky reflection is what makes water on a
    // road read as water. The mask is half the width of the albedo.
    if (water) {
      var al = g.getImageData(0, 0, W, H);
      var ad = al.data, mp = water.p, mW = water.W, mH = water.H;
      for (var wy = 0; wy < H; wy++) {
        var mrow = ((wy * mH / H) | 0) * mW;
        for (var wx = 0; wx < W; wx++) {
          var wv = mp[mrow + ((wx * mW / W) | 0)];
          if (wv <= 0.004) continue;
          var k = 1 - 0.42 * wv;
          var o = (wy * W + wx) * 4;
          ad[o] *= k; ad[o + 1] *= k; ad[o + 2] *= k;
        }
      }
      g.putImageData(al, 0, 0);
    }

    var normal = new T.CanvasTexture(n);
    normal.colorSpace = T.NoColorSpace;
    normal.anisotropy = 8;
    normal.wrapS = T.ClampToEdgeWrapping;
    normal.wrapT = T.RepeatWrapping;

    return { map: map, normal: normal };
  }
  /** Gravel and grass verge: gravel at the road edge fading into grass. */
  function gravelTexture() {
    var tex = canvasTex(256, 256, function (g, w, h) {
      var bg = g.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, "#7d796d");
      bg.addColorStop(0.45, "#767162");
      bg.addColorStop(0.75, "#6c6a55");
      bg.addColorStop(1, "#5c6444");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 5200; i++) {
        var v = Math.random(), x = Math.random() * w, y = Math.random() * h, r = 0.6 + Math.random() * 1.8;
        g.fillStyle = v > 0.6 ? "rgba(196,190,172,0.5)" : v > 0.3 ? "rgba(40,38,34,0.4)" : "rgba(112,120,80,0.45)";
        g.fillRect(x, y, r, r);
      }
      // grass tufts toward the outer edge
      for (i = 0; i < 700; i++) {
        var gx = w * 0.55 + Math.random() * w * 0.45, gy = Math.random() * h;
        g.strokeStyle = "rgba(" + (60 + Math.random() * 40 | 0) + "," + (96 + Math.random() * 46 | 0) + ",40,0.55)";
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + (Math.random() - 0.5) * 3, gy - 3 - Math.random() * 4); g.stroke();
      }
    });
    tex.wrapS = T.ClampToEdgeWrapping;
    tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  }

  /** Coursed stone masonry for the retaining wall. */
  function stoneWallTexture() {
    return canvasTex(512, 256, function (g, w, h) {
      g.fillStyle = "#57534b"; // mortar and shadow between stones
      g.fillRect(0, 0, w, h);
      var rows = 4, rh = h / rows;
      for (var r = 0; r < rows; r++) {
        var x = -Math.random() * 60, y0 = r * rh;
        while (x < w) {
          var sw = 52 + Math.random() * 70, sh = rh - 5;
          var tone = 0.5 + Math.random() * 0.24;
          var rr = (tone * 255 + 14) | 0, gg = (tone * 240 + 8) | 0, bb = (tone * 220) | 0;
          g.fillStyle = "rgb(" + rr + "," + gg + "," + bb + ")";
          g.beginPath();
          g.moveTo(x + 3, y0 + 3 + Math.random() * 2);
          g.lineTo(x + sw - 3, y0 + 3 + Math.random() * 2);
          g.lineTo(x + sw - 3, y0 + rh - 3 - Math.random() * 2);
          g.lineTo(x + 3, y0 + rh - 3 - Math.random() * 2);
          g.closePath();
          g.fill();
          // highlight along the top edge, shade at the bottom
          g.fillStyle = "rgba(255,250,236,0.16)";
          g.fillRect(x + 5, y0 + 4, sw - 12, 3);
          g.fillStyle = "rgba(0,0,0,0.22)";
          g.fillRect(x + 5, y0 + rh - 8, sw - 12, 4);
          // speckle
          for (var k = 0; k < 26; k++) {
            g.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.12)";
            g.fillRect(x + 4 + Math.random() * (sw - 8), y0 + 4 + Math.random() * (rh - 10), 2, 2);
          }
          x += sw;
        }
      }
      // moss creeping in from the top
      for (var m = 0; m < 260; m++) {
        g.fillStyle = "rgba(86,104,52," + (0.12 + Math.random() * 0.2).toFixed(2) + ")";
        g.beginPath();
        g.arc(Math.random() * w, Math.random() * 18, 2 + Math.random() * 7, 0, Math.PI * 2);
        g.fill();
      }
    });
  }

  function checkerTexture() {
    return canvasTex(256, 64, function (g, w, h) {
      var n = 16, cw = w / n;
      for (var i = 0; i < n; i++) for (var j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? "#f4f4f2" : "#14161a";
        g.fillRect(i * cw, j * (h / 2), cw, h / 2);
      }
    });
  }

  function bannerTexture() {
    return canvasTex(1024, 160, function (g, w, h) {
      var bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#12233d"); bg.addColorStop(1, "#0a1526");
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = "#ff7a2f"; g.fillRect(0, 0, w, 7); g.fillRect(0, h - 7, w, 7);
      g.fillStyle = "#ffffff";
      g.font = "800 78px 'Segoe UI', Arial, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("RIDGE RUNNER  ·  START / FINISH", w / 2, h / 2 + 4);
    });
  }

  function chevronTexture() {
    return canvasTex(256, 128, function (g, w, h) {
      g.fillStyle = "#c8211d"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      for (var i = 0; i < 3; i++) {
        var x0 = 34 + i * 72;
        g.beginPath();
        g.moveTo(x0, 16); g.lineTo(x0 + 40, 16); g.lineTo(x0 + 76, h / 2);
        g.lineTo(x0 + 40, h - 16); g.lineTo(x0, h - 16); g.lineTo(x0 + 36, h / 2);
        g.closePath(); g.fill();
      }
      g.strokeStyle = "#3a0d0b"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    });
  }

  function plateTexture() {
    return canvasTex(256, 64, function (g, w, h) {
      g.fillStyle = "#f1f1ee"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#1a1a1a"; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = "#101418"; g.font = "800 42px Arial, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("RR 2026", w / 2, h / 2 + 3);
    });
  }

  function flareTexture() {
    return canvasTex(256, 256, function (g, w, h) {
      var r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      r.addColorStop(0, "rgba(255,244,214,1)");
      r.addColorStop(0.18, "rgba(255,222,160,0.55)");
      r.addColorStop(0.5, "rgba(255,190,110,0.12)");
      r.addColorStop(1, "rgba(255,170,80,0)");
      g.fillStyle = r; g.fillRect(0, 0, w, h);
    });
  }

  /* --------------------------------- sky --------------------------------- */

  function makeSky(sunDir) {
    var geo = new T.SphereGeometry(1, 48, 28);
    var mat = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uSun: { value: sunDir.clone() },
        uTop: { value: col(SKY_TOP) },
        uMid: { value: col(SKY_MID) },
        uHz: { value: col(SKY_HZ) },
        uSunCol: { value: col(SUN_COL) },
        uGlow: { value: col(GLOW_COL) },
        uCloudLit: { value: col(CLOUD_LIT) },
        uCloudShade: { value: col(CLOUD_SHADE) },
        uTime: { value: 0 },
      },
      vertexShader: [
        "varying vec3 vDir;",
        "void main(){",
        "  vDir = normalize(position);",
        "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
        "  gl_Position = projectionMatrix * mv;",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 uSun, uTop, uMid, uHz, uSunCol, uGlow, uCloudLit, uCloudShade;",
        "uniform float uTime;",
        "varying vec3 vDir;",
        "float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
        "float vn(vec2 p){",
        "  vec2 i = floor(p), f = fract(p);",
        "  vec2 u = f * f * (3.0 - 2.0 * f);",
        "  return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);",
        "}",
        "float fbm(vec2 p){",
        "  float s = 0.0, a = 0.5;",
        "  for (int i = 0; i < 5; i++) { s += vn(p) * a; p = p * 2.03 + 11.0; a *= 0.5; }",
        "  return s;",
        "}",
        "void main(){",
        "  vec3 d = normalize(vDir);",
        "  float h = clamp(d.y, 0.0, 1.0);",
        "  vec3 sd = normalize(uSun);",
        "  float sunDot = max(dot(d, sd), 0.0);",
        "  // after-rain dusk: pink band at the horizon, periwinkle mid sky, deep blue overhead",
        "  vec3 c = mix(uHz, uMid, smoothstep(0.005, 0.27, h));",
        "  c = mix(c, uTop, smoothstep(0.2, 0.62, h));",
        "  // how close we are, in azimuth, to the setting sun",
        "  vec2 sxz = normalize(sd.xz);",
        "  vec2 dxz = normalize(d.xz + vec2(1e-5));",
        "  float az = max(dot(dxz, sxz), 0.0);",
        "  float low = exp(-h * 7.0);",
        "  // peach-orange glow hugging the horizon around the sun",
        "  c = mix(c, uGlow, pow(az, 4.0) * low * 0.55);",
        "  c += uGlow * pow(sunDot, 5.0) * 0.3 * (0.3 + 0.7 * low);",
        "  if (d.y > 0.0) {",
        "    // a heavy deck of cumulus, the way clouds sit after a rain shower",
        "    vec2 p = d.xz / (d.y + 0.2);",
        "    vec2 wind = vec2(uTime * 0.006, uTime * 0.002);",
        "    float n = fbm(p * 1.25 + wind) * 0.6 + fbm(p * 2.8 + wind * 1.5 + 3.7) * 0.28 + fbm(p * 5.5 + 9.1) * 0.12;",
        "    float band = smoothstep(0.008, 0.06, d.y) * (1.0 - smoothstep(0.78, 1.0, d.y));",
        "    float cover = smoothstep(0.5, 0.67, n) * band;",
        "    float lit = smoothstep(0.42, 0.76, n + 0.1 * sunDot);",
        "    // bellies stay blue-violet, the tops facing the low sun turn peach pink",
        "    vec3 cc = mix(uCloudShade, uCloudLit, lit);",
        "    cc += uGlow * pow(az, 3.0) * (0.35 + 0.65 * lit) * 0.55;",
        "    c = mix(c, cc, cover * 0.95);",
        "    // thin high cirrus catching the last pink light",
        "    float wisp = smoothstep(0.6, 0.86, fbm(vec2(p.x * 1.1, p.y * 2.4) + 17.0)) * smoothstep(0.05, 0.2, d.y) * (1.0 - smoothstep(0.42, 0.8, d.y));",
        "    c = mix(c, uCloudLit * 0.82 + vec3(0.12, 0.02, 0.1), wisp * 0.4);",
        "  }",
        "  // low sun disc and halo",
        "  c += mix(uSunCol, vec3(1.0, 0.9, 0.8), 0.35) * (pow(sunDot, 1600.0) * 26.0 + pow(sunDot, 40.0) * 0.3);",
        "  // below the horizon: mauve earth haze",
        "  if (d.y < 0.0) c = mix(uHz * 0.72, uHz * 0.34, clamp(-d.y * 3.0, 0.0, 1.0));",
        "  gl_FragColor = vec4(c, 1.0);",
        "  #include <tonemapping_fragment>",
        "  #include <colorspace_fragment>",
        "}",
      ].join("\n"),
    });
    var m = new T.Mesh(geo, mat);
    m.scale.setScalar(5200);
    m.frustumCulled = false;
    m.renderOrder = -10;
    return m;
  }

  /* -------------------------------- water -------------------------------- */

  /**
   * Coarse terrain height map (R channel, 0..1 over -24..86 m) so the water
   * shader knows the depth: shallow turquoise and a foam line at the shore.
   * Also returns a point out on the open lake for the reflection cubemap.
   */
  function lakeDepthMap(course) {
    var N = 256;
    var b = course.path.bounds;
    var margin = 520;
    var minX = b.minX - margin, maxX = b.maxX + margin;
    var minZ = b.minZ - margin, maxZ = b.maxZ + margin;
    var data = new Uint8Array(N * N * 4);
    var sumX = 0, sumZ = 0, nDeep = 0, deepX = 0, deepZ = 0, deepH = 1e9;
    for (var j = 0; j < N; j++) {
      var z = minZ + (maxZ - minZ) * (j / (N - 1));
      for (var i = 0; i < N; i++) {
        var x = minX + (maxX - minX) * (i / (N - 1));
        var h = course.heightAt(x, z);
        var v = Math.max(0, Math.min(1, (h + 24) / 110));
        var k = (j * N + i) * 4;
        data[k] = data[k + 1] = data[k + 2] = Math.round(v * 255);
        data[k + 3] = 255;
        if (h < -5 && h > -15) { sumX += x; sumZ += z; nDeep++; if (h < deepH) { deepH = h; deepX = x; deepZ = z; } }
      }
    }
    var tex = new T.DataTexture(data, N, N, T.RGBAFormat, T.UnsignedByteType);
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    // open-water point: the deepest spot found, else the middle of the lake ring
    var lx = deepH < 1e8 ? deepX : (nDeep ? sumX / nDeep : (minX + maxX) / 2);
    var lz = deepH < 1e8 ? deepZ : (nDeep ? sumZ / nDeep : (minZ + maxZ) / 2);
    return { tex: tex, minX: minX, minZ: minZ, invX: 1 / (maxX - minX), invZ: 1 / (maxZ - minZ), lakeX: lx, lakeZ: lz };
  }

  function makeWater(course, tex) {
    var b = course.path.bounds;
    var cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    var geo = new T.PlaneGeometry(12000, 12000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    var dm = lakeDepthMap(course);
    var normalTex = tex ? tex.water : flatTexture(128, 128, 255);
    var mat = new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSun: { value: new T.Vector3(0, 1, 0) },
        uSunCol: { value: col(SUN_COL) },
        uHz: { value: col(SKY_HZ) },
        uDeep: { value: col(LAKE_DEEP) },
        uShallow: { value: col(LAKE_SHALLOW) },
        uDepthMap: { value: dm.tex },
        uNormal: { value: normalTex },
        uRefl: { value: AR.makeEnvCube ? AR.makeEnvCube() : null },
        uReflAmt: { value: 0.0 },
        uMapRect: { value: new T.Vector4(dm.minX, dm.minZ, dm.invX, dm.invZ) },
        uPlanar: { value: null },
        uPlanarMatrix: { value: new T.Matrix4() },
        uPlanarAmt: { value: 0.0 },
      },
      vertexShader: [
        "varying vec3 vWorld;",
        "void main(){",
        "  vec4 w = modelMatrix * vec4(position, 1.0);",
        "  vWorld = w.xyz;",
        "  gl_Position = projectionMatrix * viewMatrix * w;",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform float uTime, uReflAmt;",
        "uniform vec3 uSun, uSunCol, uHz, uDeep, uShallow;",
        "uniform sampler2D uDepthMap, uNormal, uPlanar;",
        "uniform samplerCube uRefl;",
        "uniform vec4 uMapRect;",
        "uniform mat4 uPlanarMatrix;",
        "uniform float uPlanarAmt;",
        "varying vec3 vWorld;",
        "float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
        "float vnoise(vec2 p){",
        "  vec2 i = floor(p), f = fract(p);",
        "  vec2 u = f * f * (3.0 - 2.0 * f);",
        "  return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);",
        "}",
        "float fbm4(vec2 p){",
        "  float s = 0.0, a = 0.5;",
        "  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }",
        "  return s / 0.9375;",
        "}",
        "void main(){",
        "  vec2 p = vWorld.xz;",
        "  float t = uTime;",
        "  vec3 V = normalize(cameraPosition - vWorld);",
        "  float dist = length(cameraPosition - vWorld);",
        "  // lake depth from the terrain height map: 0 at the shore, ~15 m out in the lake",
        "  float terrH = -18.0;",
        "  vec2 muv = (p - uMapRect.xy) * uMapRect.zw;",
        "  if (muv.x > 0.0 && muv.x < 1.0 && muv.y > 0.0 && muv.y < 1.0) terrH = -24.0 + texture2D(uDepthMap, muv).r * 110.0;",
        "  float depth = max(0.0, -terrH);",
        "  // wind ripples: three scrolling layers of the spectrum normal map",
        "  vec2 n1 = texture2D(uNormal, p * 0.040 + vec2(t * 0.0155, t * 0.0105)).xy * 2.0 - 1.0;",
        "  vec2 n2 = texture2D(uNormal, p * 0.083 + vec2(-t * 0.022, t * 0.017)).xy * 2.0 - 1.0;",
        "  float nearFade = 1.0 - smoothstep(70.0, 460.0, dist);",
        "  float farFade = 1.0 - smoothstep(260.0, 1300.0, dist);",
        "  vec2 nn = n1 * 0.62 + n2 * 0.4 * (0.3 + 0.7 * nearFade);",
        "  vec2 n3 = texture2D(uNormal, p * 0.245 + vec2(t * 0.052, -t * 0.043)).xy * 2.0 - 1.0;",
        "  nn += n3 * 0.2 * nearFade;",
        "  // procedural katabatic gusts: dark glassy lanes against wind-ruffled water",
        "  float gust = fbm4(p * vec2(0.016, 0.026) + vec2(t * 0.012, -t * 0.006));",
        "  float gustMask = smoothstep(0.34, 0.72, gust);",
        "  nn *= (0.42 + 0.58 * gustMask);",
        "  nn *= mix(0.42, 1.0, farFade) * mix(0.55, 1.0, smoothstep(0.0, 5.0, depth));",
        "  vec3 N = normalize(vec3(nn.x * 1.25, 1.0, nn.y * 1.25));",
        "  float ndv = max(dot(N, V), 0.0);",
        "  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);",
        "  // reflection: true planar mirror when the reflector is live, else the probe",
        "  vec3 R = reflect(-V, N);",
        "  R.y = max(R.y, 0.02);",
        "  R = normalize(R);",
        "  vec3 refl;",
        "  if (uPlanarAmt > 0.01) {",
        "    vec4 pc = uPlanarMatrix * vec4(vWorld, 1.0);",
        "    vec2 ruv = pc.xy / max(pc.w, 0.0001);",
        "    ruv += N.xz * (0.030 + 0.045 * nearFade) * mix(0.4, 1.0, gustMask);",
        "    refl = texture2D(uPlanar, clamp(ruv, 0.003, 0.997)).rgb;",
        "    refl = mix(refl, refl * vec3(0.78, 0.93, 0.86), 0.35);",
        "  } else {",
        "    refl = textureCube(uRefl, R).rgb;",
        "    refl = mix(refl, refl * vec3(0.55, 0.85, 0.62), 0.75);",
        "  }",
        "  float sunFace = max(dot(N, normalize(uSun)), 0.0);",
        "  // glacial lake body colours: pale turquoise at the shore, deep teal-green out in the lake",
        "  vec3 body = mix(uShallow, uDeep, smoothstep(0.6, 22.0, depth));",
        "  // subsurface scattering: sunlit glacial silt glows turquoise from inside the shallows",
        "  float sss = smoothstep(11.0, 0.4, depth) * (0.35 + 0.65 * max(dot(normalize(uSun), vec3(0.0, 0.35, 0.0)), 0.0));",
        "  body += vec3(0.05, 0.30, 0.26) * sss * 0.55;",
        "  // milky sediment plume hugging the shore",
        "  float plume = 1.0 - smoothstep(0.0, 8.0, depth);",
        "  body = mix(body, uShallow * 1.25 + vec3(0.02, 0.05, 0.03), plume * 0.55);",
        "  body *= 0.74 + 0.38 * sunFace;",
        "  body *= 0.86 + 0.3 * clamp(0.5 - nn.x * 1.2 + nn.y * 0.5, 0.0, 1.0);",
        "  // sun glitter: a sharp sparkle layer over a broad sheen",
        "  float sd = max(dot(R, normalize(uSun)), 0.0);",
        "  float glint = vnoise(p * 1.9 + vec2(t * 0.7, -t * 0.5)) * vnoise(p * 4.3 + vec2(-t * 0.6, t * 0.8));",
        "  vec3 spec = uSunCol * (pow(sd, 900.0) * 20.0 * (0.2 + glint * 3.2) + pow(sd, 44.0) * 0.3);",
        "  float reflMix = clamp(fres * uReflAmt * 0.72, 0.0, 1.0);",
        "  // the milky body stays visible under the reflection, the way a glacial lake behaves",
        "  vec3 c = body * (1.0 - 0.4 * reflMix) + refl * reflMix * 0.88 + spec * (0.35 + fres);",
        "  // shoreline foam: thin bright rim with drifting streaks",
        "  float rim = smoothstep(0.85, 0.02, depth) * smoothstep(0.0, 0.22, depth + 0.05);",
        "  float fn = vnoise(p * 0.9 + vec2(t * 0.3, -t * 0.22));",
        "  float foam = clamp(rim * smoothstep(0.18, 0.72, fn + rim * 0.45) * 0.85, 0.0, 1.0);",
        "  c = mix(c, vec3(0.88, 0.94, 0.95), foam);",
        "  // aerial perspective",
        "  c = mix(c, uHz, 1.0 - exp(-pow(dist * 0.00052, 1.7)));",
        "  gl_FragColor = vec4(c, 1.0);",
        "  #include <tonemapping_fragment>",
        "  #include <colorspace_fragment>",
        "}",
      ].join("\n"),
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.position.set(cx, course.lakeY, cz);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    mesh.userData.lakePoint = new T.Vector3(dm.lakeX, course.lakeY + 7, dm.lakeZ);
    mesh.userData.depthMap = dm;
    return mesh;
  }

  /* ------------------------------- terrain ------------------------------- */

  /** Neutral speckle tile that multiplies over the vertex colours for close detail. */
  function detailTexture() {
    var tex = canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#dedede";
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 9000; i++) {
        var v = Math.random();
        g.fillStyle = v > 0.55 ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.2)";
        var r = 1 + Math.random() * 2.5;
        g.fillRect(Math.random() * w, Math.random() * h, r, r);
      }
      // soft mottling
      for (var k = 0; k < 40; k++) {
        var px = Math.random() * w, py = Math.random() * h, pr = 10 + Math.random() * 34;
        var rg = g.createRadialGradient(px, py, 0, px, py, pr);
        rg.addColorStop(0, Math.random() > 0.5 ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.12)");
        rg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = rg;
        g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
      }
    });
    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(1, 1);
    return tex;
  }

  /** Tileable normal map built from the same value noise as the terrain. */
  function terrainNormalTexture() {
    var N = 128;
    var tex = canvasTex(N, N, function (g, w, h) {
      var img = g.createImageData(w, h);
      var hs = new Float32Array(w * h);
      var x, y;
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        hs[y * w + x] = AR.fbm2((x / w) * 6, (y / h) * 6, 4, 71);
      }
      function H(px, py) { return hs[((py + h) % h) * w + ((px + w) % w)]; }
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        var dx = (H(x + 1, y) - H(x - 1, y)) * 6.5;
        var dy = (H(x, y + 1) - H(x, y - 1)) * 6.5;
        var nx = -dx, ny = -dy, nz = 1;
        var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= l; ny /= l; nz /= l;
        var i = (y * w + x) * 4;
        img.data[i] = (nx * 0.5 + 0.5) * 255;
        img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }, false);
    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    return tex;
  }

  function makeTerrain(course, opts, tex, sunDir) {
    opts = opts || {};
    var data = AR.buildTerrainData(course, {
      segX: opts.low ? 236 : 380,
      segZ: opts.low ? 196 : 320,
    });
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(data.pos, 3));
    var uv = new Float32Array(data.count * 2);
    for (var u = 0; u < data.count; u++) {
      uv[u * 2] = data.pos[u * 3] / 26;
      uv[u * 2 + 1] = data.pos[u * 3 + 2] / 26;
    }
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    // splat weights driving the photographic ground textures
    if (data.mat) geo.setAttribute("mat", new T.BufferAttribute(data.mat, 4));
    // vertex colours are written as sRGB; convert to linear for the lit shader
    var colArr = new Float32Array(data.col.length);
    for (var i = 0; i < colArr.length; i++) colArr[i] = Math.pow(data.col[i], 2.2);
    geo.setAttribute("color", new T.BufferAttribute(colArr, 3));
    geo.setIndex(new T.BufferAttribute(data.idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    var ntex = terrainNormalTexture();
    ntex.repeat.set(1.7, 1.7);
    var grassN = tex && tex.grassN ? tex.grassN : ntex;
    var mat = new T.MeshStandardMaterial({
      vertexColors: true,
      normalMap: grassN, normalScale: new T.Vector2(1.0, 1.0),
      roughness: 0.94, metalness: 0,
    });
    var mean = AR.TEX_MEAN;
    var gTex = tex ? tex.grass : flatTexture(128, 128, 128);
    var fTex = tex ? tex.forest : flatTexture(128, 128, 128);
    var rTex = tex ? tex.rock : flatTexture(128, 128, 128);
    var sTex = tex ? tex.snow : flatTexture(128, 128, 128);
    var fTexN = tex && tex.forestN ? tex.forestN : grassN;
    var rTexN = tex && tex.rockN ? tex.rockN : grassN;
    var gTexAo = tex && tex.grassAo ? tex.grassAo : flatTexture(235, 235, 235);
    var fTexAo = tex && tex.forestAo ? tex.forestAo : flatTexture(235, 235, 235);
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirW = { value: sunDir };
      shader.uniforms.uSunThru = { value: new T.Color(0.98, 0.6, 0.32) };
      shader.uniforms.uGrass = { value: gTex };
      shader.uniforms.uForest = { value: fTex };
      shader.uniforms.uRock = { value: rTex };
      shader.uniforms.uSnow = { value: sTex };
      shader.uniforms.uGrassN = { value: grassN };
      shader.uniforms.uForestN = { value: fTexN };
      shader.uniforms.uRockN = { value: rTexN };
      shader.uniforms.uGrassAo = { value: gTexAo };
      shader.uniforms.uForestAo = { value: fTexAo };
      shader.uniforms.uMeanGrass = { value: new T.Vector3(mean.grass[0], mean.grass[1], mean.grass[2]) };
      shader.uniforms.uMeanForest = { value: new T.Vector3(mean.forest[0], mean.forest[1], mean.forest[2]) };
      shader.uniforms.uMeanRock = { value: new T.Vector3(mean.rock[0], mean.rock[1], mean.rock[2]) };
      shader.uniforms.uMeanSnow = { value: new T.Vector3(mean.snow[0], mean.snow[1], mean.snow[2]) };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 mat;\nvarying vec4 vMat;\nvarying vec3 vWPos;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = mat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", [
          "#include <common>",
          "varying vec4 vMat;",
          "varying vec3 vWPos;",
          "uniform sampler2D uGrass, uForest, uRock, uSnow;",
          "uniform sampler2D uGrassN, uForestN, uRockN, uGrassAo, uForestAo;",
          "uniform vec3 uMeanGrass, uMeanForest, uMeanRock, uMeanSnow, uSunDirW, uSunThru;",
        ].join("\n"))
        .replace("#include <color_fragment>", [
          "#include <color_fragment>",
          "{",
          "  vec2 wp = vWPos.xz;",
          "  vec4 w = vMat;",
          "  // photographic detail, normalised by each map's mean so it modulates the vertex hue",
          "  vec3 g = texture2D(uGrass, wp * 0.043).rgb / uMeanGrass;",
          "  vec3 f = texture2D(uForest, wp * 0.038 + vec2(0.37, 0.61)).rgb / uMeanForest;",
          "  vec3 r = texture2D(uRock, wp * 0.027 + vec2(0.11, 0.73)).rgb / uMeanRock;",
          "  vec3 s = texture2D(uSnow, wp * 0.05).rgb / uMeanSnow;",
          "  vec3 det = g * w.x + f * w.y + r * w.z + s * w.w;",
          "  det = clamp(pow(det, vec3(1.85)), 0.0, 3.2); // deepen the crevices and highlights",
          "  // close to the camera add a finer blade-scale grass sample so the verge is crisp",
          "  float nearW = (1.0 - smoothstep(12.0, 70.0, length(vViewPosition))) * w.x;",
          "  if (nearW > 0.01) {",
          "    vec3 gn = texture2D(uGrass, wp * 0.4 + vec2(0.17, 0.29)).rgb / uMeanGrass;",
          "    det = mix(det, clamp(pow(gn, vec3(1.85)), 0.0, 3.2), nearW * 0.6);",
          "  }",
          "  // second, much larger sample of the grass map breaks up the tiling at distance",
          "  vec3 macro = texture2D(uGrass, wp * 0.0031 + vec2(0.21, 0.43)).rgb / uMeanGrass;",
          "  float mm = clamp(dot(macro, vec3(0.34, 0.52, 0.14)), 0.55, 1.55);",
          "  // occlusion from the real grass and forest-floor maps: tufts sit in their own shadow",
          "  float aoG = texture2D(uGrassAo, wp * 0.043).r;",
          "  float aoF = texture2D(uForestAo, wp * 0.038 + vec2(0.37, 0.61)).r;",
          "  float ao = mix(1.0, aoG, w.x) * mix(1.0, aoF, w.y);",
          "  diffuseColor.rgb *= mix(vec3(1.0), det, 0.96) * (0.72 + 0.42 * mm) * mix(1.0, ao, 0.85);",
          "}",
        ].join("\n"))
        .replace("#include <normal_fragment_maps>", [
          "#ifdef USE_NORMALMAP_TANGENTSPACE",
          "{",
          "  // real normal maps of each Poly Haven material, blended by the splat weights",
          "  vec2 wpN = vWPos.xz;",
          "  vec4 wN = vMat;",
          "  vec3 nG = texture2D(uGrassN, wpN * 0.043).xyz * 2.0 - 1.0;",
          "  vec3 nF = texture2D(uForestN, wpN * 0.038 + vec2(0.37, 0.61)).xyz * 2.0 - 1.0;",
          "  vec3 nR = texture2D(uRockN, wpN * 0.027 + vec2(0.11, 0.73)).xyz * 2.0 - 1.0;",
          "  vec3 mapN = normalize(nG * wN.x + nF * wN.y + nR * wN.z + vec3(0.0, 0.0, wN.w));",
          "  mapN.xy *= normalScale;",
          "  normal = normalize(tbn * mapN);",
          "}",
          "#endif",
        ].join("\n"))
        .replace("#include <roughnessmap_fragment>", [
          "#include <roughnessmap_fragment>",
          "{",
          "  // wet-after-rain ground: damp rock and snow hold a soft sheen, grass matte",
          "  float rW = mix(0.95, 0.58, vMat.z);",
          "  rW = mix(rW, mix(0.84, 0.62, texture2D(uSnow, vWPos.xz * 0.05).r), vMat.w);",
          "  roughnessFactor = clamp(rW, 0.0, 1.0);",
          "}",
        ].join("\n"))
        .replace("#include <opaque_fragment>", [
          "{",
          "  // subsurface scattering: low sun shines through grass blades and snow crust",
          "  vec3 Vv = normalize(vViewPosition);",
          "  vec3 Lv = normalize((viewMatrix * vec4(uSunDirW, 0.0)).xyz);",
          "  float back = pow(clamp(dot(-Lv, Vv), 0.0, 1.0), 2.4);",
          "  float turf = vMat.x + vMat.y * 0.6;",
          "  vec3 thru = diffuseColor.rgb * vec3(1.25, 1.05, 0.42);",
          "  outgoingLight += thru * uSunThru * back * turf * 0.55;",
          "  outgoingLight += diffuseColor.rgb * vec3(0.03, 0.07, 0.045) * turf * 0.5;",
          "  outgoingLight += vec3(0.06, 0.10, 0.19) * vMat.w * (0.22 + 0.78 * back);",
          "}",
          "#include <opaque_fragment>",
        ].join("\n"));
    };
    mat.customProgramCacheKey = function () { return "rr-terrain-splat-sss"; };
    var mesh = new T.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = "terrain";
    return mesh;
  }

  /* -------------------------------- road -------------------------------- */

  function makeRoad(course, tex) {
    var path = course.path;
    var step = 2;
    var n = Math.floor(path.count / step);
    var half = course.half;
    var pos = new Float32Array((n + 1) * 4 * 3);
    var uv = new Float32Array((n + 1) * 4 * 2);
    var out = new Uint32Array(n * 6 * 3);
    var k = 0, kk = 0, t = 0;
    for (var j = 0; j <= n; j++) {
      var s = j * step * path.ds;
      var p = path.pointAt(s);
      var y = course.elevAt(s);
      // four columns: left skirt, left road edge, right road edge, right skirt
      var offs = [-(half + 0.35), -half, half, half + 0.35];
      var ys = [y - 2.2, y + 0.02, y + 0.02, y - 2.2];
      var us = [0.0, 0.02, 0.98, 1.0];
      for (var q = 0; q < 4; q++) {
        pos[k++] = p.x + p.nx * offs[q];
        pos[k++] = ys[q];
        pos[k++] = p.z + p.nz * offs[q];
        uv[kk++] = us[q];
        uv[kk++] = s / 18;
      }
      if (j < n) {
        var a = j * 4, b = a + 4;
        for (var e = 0; e < 3; e++) {
          out[t++] = a + e; out[t++] = a + e + 1; out[t++] = b + e;
          out[t++] = a + e + 1; out[t++] = b + e + 1; out[t++] = b + e;
        }
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    geo.setIndex(new T.BufferAttribute(out, 1));
    geo.computeVertexNormals();
    var water = roadWaterMask();
    var surf = roadSurface(water);
    // After rain the carriageway is matte damp tarmac. Only the water that is
    // actually lying on it shines: sheets and shallow pools carried by the wet
    // map's red channel into clearcoat. The matching normal map gives each
    // sheet a soft meniscus and a rippled surface, so the lane reads as a road
    // with water lying on it, not as a mirror.
    var wetMaps = roadWetMaps(water);
    var mat = new T.MeshPhysicalMaterial({
      map: surf.map, normalMap: surf.normal, normalScale: new T.Vector2(0.45, 0.45),
      roughnessMap: wetMaps.wet, roughness: 1.0, metalness: 0.0,
      clearcoat: 1.0, clearcoatMap: wetMaps.wet, clearcoatRoughness: 0.05,
      clearcoatNormalMap: wetMaps.dropN, clearcoatNormalScale: new T.Vector2(1.0, 1.0),
      envMapIntensity: 0.8, side: T.DoubleSide,
    });
    // Planar mirror for the water lying on the tarmac. The shader projects every
    // wet fragment into the road-height mirror camera, so the water sheets carry
    // the real sky and mountains instead of a skybox, with a rippling meniscus
    // driven by procedural noise that drifts with time.
    var roadPlanar = {
      uPlanar: { value: null },
      uPlanarMatrix: { value: new T.Matrix4() },
      uPlanarAmt: { value: 0.0 },
      uWetMap: { value: wetMaps.wet },
      uTime: { value: 0.0 },
    };
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uPlanar = roadPlanar.uPlanar;
      shader.uniforms.uPlanarMatrix = roadPlanar.uPlanarMatrix;
      shader.uniforms.uPlanarAmt = roadPlanar.uPlanarAmt;
      shader.uniforms.uWetMap = roadPlanar.uWetMap;
      shader.uniforms.uTime = roadPlanar.uTime;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vRWPos;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", [
          "#include <common>",
          "varying vec3 vRWPos;",
          "uniform sampler2D uPlanar, uWetMap;",
          "uniform mat4 uPlanarMatrix;",
          "uniform float uPlanarAmt, uTime;",
          AR.GLSL_NOISE,
        ].join("\n"))
        .replace("#include <opaque_fragment>", [
          "{",
          "  float wet = texture2D(uWetMap, vMapUv).r;",
          "  if (uPlanarAmt > 0.01 && wet > 0.01) {",
          "    // drifting ripples in the lying water bend the mirror slightly",
          "    vec2 rp = vRWPos.xz;",
          "    float n1 = fxNoise2(rp * 3.1 + vec2(uTime * 0.22, uTime * 0.13));",
          "    float n2 = fxNoise2(rp * 7.4 - vec2(uTime * 0.17, -uTime * 0.26));",
          "    vec2 rip = (vec2(n1, n2) - 0.5) * 0.012 * (0.35 + wet);",
          "    vec4 pc = uPlanarMatrix * vec4(vRWPos + vec3(rip.x, 0.0, rip.y), 1.0);",
          "    vec2 ruv = pc.xy / max(pc.w, 0.0001) + rip * 0.6;",
          "    vec3 refl = texture2D(uPlanar, clamp(ruv, 0.003, 0.997)).rgb;",
          "    vec3 Vv = normalize(cameraPosition - vRWPos);",
          "    float ndv = clamp(Vv.y, 0.0, 1.0);",
          "    float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);",
          "    float m = clamp(wet * 1.25, 0.0, 1.0) * clamp(0.12 + fres * 1.35, 0.0, 0.92);",
          "    outgoingLight = mix(outgoingLight, refl * 0.94 + outgoingLight * 0.12, m * uPlanarAmt);",
          "  }",
          "}",
          "#include <opaque_fragment>",
        ].join("\n"));
    };
    mat.customProgramCacheKey = function () { return "rr-road-wet-planar"; };
    var mesh = new T.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = "road";
    mesh.userData.planar = roadPlanar;
    return mesh;
  }

  /* ------------------------------ guardrails ------------------------------ */

  /**
   * W-beam steel guardrail on the valley side: a corrugated ribbon on posts,
   * built as a five-row strip so the profile catches the light.
   */
  function makeRail(course, side) {
    var path = course.path;
    var step = 2;
    var n = Math.floor(path.count / step);
    var lat = course.railAt * side;
    var toRoad = -side;
    // [shift toward the road, height above the road]
    var prof = [[0.0, 0.92], [0.075, 0.82], [0.0, 0.69], [0.075, 0.56], [0.0, 0.46]];
    var rows = prof.length;
    var pos = new Float32Array((n + 1) * rows * 3);
    var idx = new Uint32Array(n * (rows - 1) * 6);
    var j, r;
    for (j = 0; j <= n; j++) {
      var s = j * step * path.ds;
      var p = path.pointAt(s);
      var y = course.elevAt(s);
      for (r = 0; r < rows; r++) {
        var d = lat + prof[r][0] * toRoad;
        var k = (j * rows + r) * 3;
        pos[k] = p.x + p.nx * d;
        pos[k + 1] = y + prof[r][1];
        pos[k + 2] = p.z + p.nz * d;
      }
    }
    var t = 0;
    for (j = 0; j < n; j++) {
      for (r = 0; r < rows - 1; r++) {
        var a = j * rows + r, b = a + rows;
        idx[t++] = a; idx[t++] = a + 1; idx[t++] = b;
        idx[t++] = a + 1; idx[t++] = b + 1; idx[t++] = b;
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var mat = new T.MeshStandardMaterial({ color: 0xc6cdd2, roughness: 0.4, metalness: 0.82, side: T.DoubleSide });
    var band = new T.Mesh(geo, mat);
    band.castShadow = true;
    band.receiveShadow = true;
    band.name = "rail" + side;

    // posts behind the beam
    var spacing = 4;
    var count = Math.floor(path.length / spacing);
    var postGeo = new T.BoxGeometry(0.11, 1.75, 0.15);
    var posts = new T.InstancedMesh(postGeo, new T.MeshStandardMaterial({ color: 0x8e979d, roughness: 0.5, metalness: 0.7 }), count);
    var m = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3(1, 1, 1), up = new T.Vector3(0, 1, 0);
    for (var i = 0; i < count; i++) {
      var s2 = i * spacing;
      var p2 = path.pointAt(s2);
      v.set(p2.x + p2.nx * (lat - 0.09 * toRoad), course.elevAt(s2) - 0.02, p2.z + p2.nz * (lat - 0.09 * toRoad));
      q.setFromAxisAngle(up, Math.atan2(p2.tx, p2.tz));
      m.compose(v, q, sc);
      posts.setMatrixAt(i, m);
    }
    posts.castShadow = true;
    posts.receiveShadow = true;
    posts.instanceMatrix.needsUpdate = true;

    var group = new T.Group();
    group.add(band);
    group.add(posts);
    group.name = "railGroup" + side;
    return group;
  }

  /**
   * Gravel and grass verge filling the gap between the asphalt edge and the
   * terrain bench, on both sides of the road.
   */
  function makeShoulder(course) {
    var path = course.path;
    var step = 2;
    var n = Math.floor(path.count / step);
    var half = course.half;
    var cols = [half - 0.03, half + 1.45, half + 4.4];
    var ys = [0.025, -0.06, -0.44];
    var us = [0.0, 0.36, 1.0];
    var rows = 3;
    var pos = new Float32Array(2 * (n + 1) * rows * 3);
    var uv = new Float32Array(2 * (n + 1) * rows * 2);
    var idx = new Uint32Array(2 * n * (rows - 1) * 6);
    var k = 0, kk = 0, t = 0;
    for (var sd = 0; sd < 2; sd++) {
      var side = sd === 0 ? 1 : -1;
      var base = sd * (n + 1) * rows;
      for (var j = 0; j <= n; j++) {
        var s = j * step * path.ds;
        var p = path.pointAt(s);
        var y = course.elevAt(s);
        for (var r = 0; r < rows; r++) {
          var d = cols[r] * side;
          var vi = base + j * rows + r;
          pos[vi * 3] = p.x + p.nx * d;
          pos[vi * 3 + 1] = y + ys[r];
          pos[vi * 3 + 2] = p.z + p.nz * d;
          uv[vi * 2] = us[r];
          uv[vi * 2 + 1] = s / 5.5;
        }
      }
      for (j = 0; j < n; j++) {
        for (r = 0; r < rows - 1; r++) {
          var a = base + j * rows + r, b = a + rows;
          idx[t++] = a; idx[t++] = a + 1; idx[t++] = b;
          idx[t++] = a + 1; idx[t++] = b + 1; idx[t++] = b;
        }
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var mat = new T.MeshStandardMaterial({
      map: gravelTexture(), roughness: 0.96, metalness: 0, side: T.DoubleSide,
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = "shoulder";
    return mesh;
  }

  /**
   * Coursed stone retaining wall holding the uphill cut on the mountain side
   * of the road, like the walls along an alpine pass road.
   */
  function makeRetainingWall(course) {
    var path = course.path;
    var step = 2;
    var n = Math.floor(path.count / step);
    var L0 = 7.0; // road-facing face
    var L1 = 7.75; // back of the coping
    // four columns: foot of the face, top of the face, front and back of the coping
    var rows = 4;
    var pos = new Float32Array((n + 1) * rows * 3);
    var uv = new Float32Array((n + 1) * rows * 2);
    var idx = new Uint32Array(n * (rows - 1) * 6);
    for (var j = 0; j <= n; j++) {
      var s = j * step * path.ds;
      var p = path.pointAt(s);
      var y = course.elevAt(s);
      // the wall rises and falls gently along the road
      var H = 1.3 + 0.55 * (0.5 + 0.5 * Math.sin(s * 0.017 + 1.2)) + 0.3 * (0.5 + 0.5 * Math.sin(s * 0.0055 + 0.4));
      var lat = [L0, L0, L0 + 0.06, L1];
      var hy = [-0.35, H, H + 0.035, H + 0.035];
      var v = [0, H / 1.6, H / 1.6, H / 1.6 + 0.42];
      for (var r = 0; r < rows; r++) {
        var vi = j * rows + r;
        pos[vi * 3] = p.x + p.nx * lat[r];
        pos[vi * 3 + 1] = y + hy[r];
        pos[vi * 3 + 2] = p.z + p.nz * lat[r];
        uv[vi * 2] = s / 3.2;
        uv[vi * 2 + 1] = v[r];
      }
    }
    var t = 0;
    for (j = 0; j < n; j++) {
      for (var q = 0; q < rows - 1; q++) {
        var a = j * rows + q, b = a + rows;
        idx[t++] = a; idx[t++] = a + 1; idx[t++] = b;
        idx[t++] = a + 1; idx[t++] = b + 1; idx[t++] = b;
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var tex = stoneWallTexture();
    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    // relief and wetness derived from the same stone drawing: damp faces catch
    // the dusk sky, mortar joints stay matte and dark
    var wallMaps = normalRoughFromCanvas(tex.image, { strength: 4.2, dry: 0.97, wet: 0.46, seed: 4242 });
    var mat = new T.MeshStandardMaterial({
      map: tex, normalMap: wallMaps.normal, normalScale: new T.Vector2(1.35, 1.35),
      roughnessMap: wallMaps.rough, roughness: 1.0, metalness: 0, side: T.DoubleSide,
      envMapIntensity: 0.55,
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "retainingWall";
    return mesh;
  }

  /* ------------------------------- foliage ------------------------------- */

  /** Merge simple transformed geometries into one non-indexed buffer (position, normal, uv). */
  function mergeParts(parts) {
    var pos = [], nrm = [], uvs = [], cols = [];
    var m = new T.Matrix3(), v = new T.Vector3(), nm = new T.Matrix4();
    var allCol = true;
    for (var c0 = 0; c0 < parts.length; c0++) if (!parts[c0].geo.attributes.color) allCol = false;
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      var g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
      var pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv, ca = g.attributes.color;
      var mat4 = new T.Matrix4().compose(
        new T.Vector3(part.x || 0, part.y || 0, part.z || 0),
        new T.Quaternion().setFromEuler(new T.Euler(part.rx || 0, part.ry || 0, part.rz || 0)),
        new T.Vector3(part.sx || 1, part.sy || 1, part.sz || 1)
      );
      m.getNormalMatrix(mat4);
      for (var i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(mat4);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
        nrm.push(v.x, v.y, v.z);
        if (ua) uvs.push(ua.getX(i), ua.getY(i)); else uvs.push(0, 0);
        if (allCol) cols.push(ca.getX(i), ca.getY(i), ca.getZ(i));
      }
      g.dispose();
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
    if (allCol) geo.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
    return geo;
  }

  /* -------------------------- ez-tree forest assets -------------------------- */

  var EZT = root["@dgreenheck/ez-tree"]; // MIT procedural tree library, vendored

  /** Deep-assign option overrides onto an ez-tree options object. */
  function ezOverride(dst, src) {
    for (var k in src) {
      if (src[k] && typeof src[k] === "object" && dst[k] && typeof dst[k] === "object") ezOverride(dst[k], src[k]);
      else dst[k] = src[k];
    }
  }

  /** Generate one ez-tree from a preset, optionally trimmed for fewer triangles. */
  function ezMakeTree(preset, overrides) {
    var t = new EZT.Tree();
    t.loadPreset(preset);
    if (overrides) { ezOverride(t.options, overrides); t.generate(); }
    return t;
  }

  /**
   * Bake a generated tree into an alpha texture (an impostor): the scene's own
   * dusk sun and sky light it for an orthographic camera, so crossed-quad
   * billboards of this texture read as real spruce trees at any distance.
   * Linear HDR-ish values are stored (no sRGB encode) and the billboard
   * material brightens them, so the frame's ACES tone map still applies once.
   */
  function bakeTreeImpostor(renderer, tree, texH, sunDir, envMap) {
    var box = new T.Box3().setFromObject(tree);
    var w = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    var h = Math.max(0.001, box.max.y - box.min.y);
    var cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
    var texW = Math.max(48, Math.round(texH * w / h));
    var rt = new T.WebGLRenderTarget(texW, texH, { depthBuffer: true, stencilBuffer: false });
    rt.texture.minFilter = T.LinearMipmapLinearFilter;
    rt.texture.magFilter = T.LinearFilter;
    rt.texture.generateMipmaps = true;
    rt.texture.colorSpace = T.NoColorSpace;
    rt.texture.wrapS = rt.texture.wrapT = T.ClampToEdgeWrapping;

    var scene = new T.Scene();
    // the real sky lights the tree while it is baked, so needles pick up the
    // pink horizon band from below and the blue cloud deck from above
    if (envMap) { scene.environment = envMap; scene.environmentIntensity = 1.15; }
    // brighter than the live scene on purpose: the 8-bit impostor needs mid-tone
    // values, and the needle atlas is a very dark green
    scene.add(new T.HemisphereLight(col([0.26, 0.36, 0.86]), col([0.28, 0.22, 0.3]), envMap ? 0.45 : 1.3));
    var sun = new T.DirectionalLight(col(SUN_COL), envMap ? 1.6 : 2.0);
    sun.position.copy(sunDir).multiplyScalar(1000);
    scene.add(sun);
    scene.add(tree);
    var leafMat = tree.leavesMesh && tree.leavesMesh.material;
    var prevLeaf = leafMat && leafMat.color ? leafMat.color.clone() : null;
    if (leafMat && leafMat.color) leafMat.color.multiplyScalar(2.2);

    // ortho bounds are relative to the camera position: park the camera at the
    // tree's foot so the frustum covers y = 0..height exactly
    var cam = new T.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 4000);
    cam.position.set(cx, box.min.y, box.max.z + Math.max(w, h) * 2);
    cam.lookAt(cx, box.min.y, cz);
    cam.updateProjectionMatrix();

    var prevRT = renderer.getRenderTarget();
    var prevAuto = renderer.autoClear;
    var prevCol = renderer.getClearColor(new T.Color());
    var prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevCol, prevAlpha);
    renderer.autoClear = prevAuto;
    if (leafMat && prevLeaf) leafMat.color.copy(prevLeaf);
    scene.remove(tree);

    return { tex: rt.texture, aspect: w / h, unitH: h };
  }

  /** N quads crossed around the Y axis: a cheap volumetric billboard. */
  function billboardGeometry(planes) {
    var parts = [];
    for (var i = 0; i < planes; i++) {
      var g = new T.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
      parts.push({ geo: g, ry: (i * Math.PI) / planes });
    }
    var geo = mergeParts(parts);
    // white vertex colour so the per-instance tint (instanceColor) is multiplied
    // into the albedo instead of an unbound attribute turning the cards black
    var n = geo.attributes.position.count;
    var whites = new Float32Array(n * 3);
    for (var k = 0; k < whites.length; k++) whites[k] = 1;
    geo.setAttribute("color", new T.BufferAttribute(whites, 3));
    return geo;
  }

  /**
   * The forest: real spruce trees from ez-tree. Three full trees are baked into
   * impostor textures and scattered as crossed billboards; the closest pines
   * along the pass are the actual generated meshes (branches + leaf cards),
   * and the roadside shrubs are ez-tree bushes as billboards.
   */
  function makeForest(course, rng, lowDetail, tex, renderer, sunDir, envMap, ultra) {
    var path = course.path;
    var L = path.length;
    var treeTop = AR.COURSE.treeline;
    var group = new T.Group();
    group.name = "forest";
    var m = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    var i;

    // ---- impostors from real trees ----
    var texH = lowDetail ? 384 : 512;
    var impPine = [];
    var impAspen = [];
    var impBush = [];
    if (EZT && EZT.Tree && renderer) {
      impPine.push(bakeTreeImpostor(renderer, ezMakeTree("Pine Medium"), texH, sunDir, envMap));
      impPine.push(bakeTreeImpostor(renderer, ezMakeTree("Pine Large"), texH, sunDir, envMap));
      impPine.push(bakeTreeImpostor(renderer, ezMakeTree("Pine Small"), Math.round(texH * 0.8), sunDir, envMap));
      // aspen: the pale-leaved broadleaf that grows in patches on the lower slopes
      impAspen.push(bakeTreeImpostor(renderer, ezMakeTree("Aspen Medium"), texH, sunDir, envMap));
      impAspen.push(bakeTreeImpostor(renderer, ezMakeTree("Aspen Small"), Math.round(texH * 0.8), sunDir, envMap));
      impBush.push(bakeTreeImpostor(renderer, ezMakeTree("Bush 2"), Math.round(texH * 0.5), sunDir, envMap));
      impBush.push(bakeTreeImpostor(renderer, ezMakeTree("Bush 3"), Math.round(texH * 0.8), sunDir, envMap));
    }

    // ---- scatter: every tree, banded by how far it stands from the road ----
    var want = lowDetail ? 3000 : (ultra ? 11800 : 8200);
    var nearQuota = lowDetail ? 18 : (ultra ? 62 : 46);
    var trees = [];   // [x, y, z, scale, rot, band, variant]
    var tries = 0, nNear = 0;
    while (trees.length < want && tries < want * 16) {
      tries++;
      var sArc = rng() * L;
      var pp = path.pointAt(sArc);
      var side = rng() < 0.5 ? -1 : 1;
      var lat = 18 + Math.pow(rng(), 1.6) * 260;
      var x = pp.x + pp.nx * lat * side;
      var z = pp.z + pp.nz * lat * side;
      var n = course.nearest(x, z);
      var absLat = Math.abs(n.lateral);
      if (absLat < 17) continue;
      var h = course.heightAt(x, z);
      if (h < 1.3 || h > treeTop + 6) continue;
      var slope = Math.hypot(course.heightAt(x + 4, z) - h, course.heightAt(x, z + 4) - h) / 4;
      if (slope > 0.8) continue;
      var density = 1 - AR.smoothstep(46, treeTop + 6, h) * 0.86;
      // forests grow in stands with clearings between them, not an even spread
      var stand = AR.fbm2(x / 170 + 3.3, z / 170 - 1.7, 3, 71);
      var standP = AR.smoothstep(0.34, 0.62, stand);
      if (rng() > density * (0.1 + 0.9 * standP)) continue;
      var band = 2, variant = trees.length % 3;
      // aspen stand on the lower slopes by the lake, never in the near mesh band
      var species = (h < 92 && absLat >= 60 && rng() < 0.17) ? 1 : 0;
      if (absLat < 60 && nNear < nearQuota) { band = 0; nNear++; variant = trees.length % 2; species = 0; }
      else if (absLat < 130) { band = 1; variant = species ? trees.length % 2 : trees.length % 2; }
      else { band = 2; variant = species ? trees.length % 2 : 2; }
      // young trees beside old ones, from a half-size sapling to a tall matriarch
      var tscale = standP > 0.72 && rng() < 0.3 ? 1.05 + rng() * 0.35 : 0.5 + rng() * 0.85;
      trees.push([x, h, z, tscale, rng() * TAU, band, variant, species]);
    }

    function addInstanced(geo, mat, list, dutch, cast) {
      if (!list.length) return null;
      var im = new T.InstancedMesh(geo, mat, list.length);
      var c = new T.Color();
      for (var k = 0; k < list.length; k++) {
        var t = list[k];
        v.set(t[0], t[1] - 0.25, t[2]);
        q.setFromAxisAngle(up, t[4]);
        sc.set(t[3], t[3], t[3]);
        m.compose(v, q, sc);
        im.setMatrixAt(k, m);
        // every tree a slightly different spruce: deep blue-green through
        // olive, a touch lighter or darker than its neighbours
        var kk = (k * 37 + 11) % 97;
        var lum = 0.86 + (kk % 7) * 0.05;
        c.setRGB(lum * (0.9 + (kk % 5) * 0.03), lum, lum * (0.88 + (kk % 3) * 0.05));
        im.setColorAt(k, c);
      }
      im.castShadow = cast !== false; im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      group.add(im);
      return im;
    }

    // ---- billboard pines (band 1 mid, band 2 far) ----
    if (impPine.length) {
      var bbGeo = billboardGeometry(3);
      var heights = [15, 19, 10.5];
      for (var bvi = 0; bvi < impPine.length; bvi++) {
        var imp = impPine[bvi];
        var mat = new T.MeshBasicMaterial({ map: imp.tex, alphaTest: 0.45, side: T.DoubleSide, fog: true });
        mat.vertexColors = true;
        // the bake already holds the sky-lit colour; only a neutral multiplier here
        mat.color.setRGB(1.0, 1.0, 1.0);
        var list = [];
        for (i = 0; i < trees.length; i++) if (trees[i][5] !== 0 && trees[i][7] !== 1 && trees[i][6] === bvi) list.push(trees[i]);
        if (!list.length) continue;
        var im2 = new T.InstancedMesh(bbGeo, mat, list.length);
        var cc = new T.Color();
        for (i = 0; i < list.length; i++) {
          var t2 = list[i];
          var H = heights[bvi] * t2[3];
          v.set(t2[0], t2[1] - 0.2, t2[2]);
          q.setFromAxisAngle(up, t2[4]);
          sc.set(H * imp.aspect, H, H * imp.aspect);
          m.compose(v, q, sc);
          im2.setMatrixAt(i, m);
          var kk2 = (i * 29 + 5) % 91;
          var lum2 = 0.86 + (kk2 % 7) * 0.05;
          cc.setRGB(lum2 * (0.9 + (kk2 % 5) * 0.03), lum2, lum2 * (0.88 + (kk2 % 4) * 0.045));
          im2.setColorAt(i, cc);
        }
        im2.castShadow = false; im2.receiveShadow = false;
        im2.instanceMatrix.needsUpdate = true;
        if (im2.instanceColor) im2.instanceColor.needsUpdate = true;
        im2.name = "pineBillboards" + bvi;
        group.add(im2);
      }
    }

    // ---- billboard aspens: pale broadleaves on the lower slopes ----------------
    if (impAspen.length) {
      var bbGeoA = billboardGeometry(3);
      var heightsA = [13.5, 9];
      for (var avi = 0; avi < impAspen.length; avi++) {
        var impA = impAspen[avi];
        var matA = new T.MeshBasicMaterial({ map: impA.tex, alphaTest: 0.4, side: T.DoubleSide, fog: true });
        matA.vertexColors = true;
        matA.color.setRGB(1.0, 1.0, 1.0);
        var listA = [];
        for (i = 0; i < trees.length; i++) if (trees[i][5] !== 0 && trees[i][7] === 1 && trees[i][6] === avi) listA.push(trees[i]);
        if (!listA.length) continue;
        var imA = new T.InstancedMesh(bbGeoA, matA, listA.length);
        var ccA = new T.Color();
        for (i = 0; i < listA.length; i++) {
          var ta = listA[i];
          var HA = heightsA[avi] * ta[3];
          v.set(ta[0], ta[1] - 0.2, ta[2]);
          q.setFromAxisAngle(up, ta[4]);
          sc.set(HA * impA.aspect, HA, HA * impA.aspect);
          m.compose(v, q, sc);
          imA.setMatrixAt(i, m);
          var ka = (i * 31 + 7) % 89;
          var lumA = 0.82 + (ka % 6) * 0.05;
          ccA.setRGB(lumA * (1.0 + (ka % 5) * 0.03), lumA, lumA * (0.78 + (ka % 4) * 0.05));
          imA.setColorAt(i, ccA);
        }
        imA.castShadow = false; imA.receiveShadow = false;
        imA.instanceMatrix.needsUpdate = true;
        if (imA.instanceColor) imA.instanceColor.needsUpdate = true;
        imA.name = "aspenBillboards" + avi;
        group.add(imA);
      }
    }

    // ---- near pines as real geometry (ez-tree branches + alpha leaf cards) ----
    if (EZT && EZT.Tree && renderer && nNear > 0) {
      var nearOpts = {
        branch: { children: { 0: 54 }, sections: { 0: 5, 1: 4, 2: 3, 3: 3 }, segments: { 0: 4, 1: 3, 2: 2, 3: 2 } },
        leaves: { count: 18 },
      };
      var nearTrees = [ezMakeTree("Pine Medium", nearOpts), ezMakeTree("Pine Large", nearOpts)];
      var nearH = [15, 19];
      for (var nv = 0; nv < nearTrees.length; nv++) {
        var nt = nearTrees[nv];
        var list2 = [];
        for (i = 0; i < trees.length; i++) if (trees[i][5] === 0 && trees[i][7] !== 1 && trees[i][6] === nv) list2.push(trees[i]);
        if (!list2.length) continue;
        var box = new T.Box3().setFromObject(nt);
        var scl = nearH[nv] / Math.max(0.001, box.max.y - box.min.y);
        var leafAtlas = nt.leavesMesh && nt.leavesMesh.material ? nt.leavesMesh.material.map : null;
        var parts = [
          { mesh: nt.branchesMesh, cast: true },
          { mesh: nt.leavesMesh, cast: true },
        ];
        for (var pi = 0; pi < parts.length; pi++) {
          var srcMesh = parts[pi].mesh;
          if (!srcMesh || !srcMesh.geometry) continue;
          var g2 = srcMesh.geometry.clone();
          g2.scale(scl, scl, scl);
          g2.computeBoundingSphere();
          var mat2;
          if (pi === 1) {
            // ez-tree's own leaf shader replaces project_vertex without the
            // instance matrix, so instanced foliage gets a plain lit material
            mat2 = new T.MeshStandardMaterial({
              map: leafAtlas, alphaTest: 0.35, side: T.DoubleSide, roughness: 0.9, metalness: 0,
              color: new T.Color(1.0, 1.02, 0.92),
            });
          } else {
            mat2 = srcMesh.material;
            mat2.vertexColors = false;
          }
          var im3 = new T.InstancedMesh(g2, mat2, list2.length);
          var cc3 = new T.Color();
          for (i = 0; i < list2.length; i++) {
            var t3 = list2[i];
            v.set(t3[0], t3[1] - 0.25, t3[2]);
            q.setFromAxisAngle(up, t3[4]);
            sc.set(t3[3], t3[3], t3[3]);
            m.compose(v, q, sc);
            im3.setMatrixAt(i, m);
          }
          im3.castShadow = parts[pi].cast; im3.receiveShadow = true;
          im3.instanceMatrix.needsUpdate = true;
          im3.name = "pineNear" + nv + "_" + pi;
          group.add(im3);
        }
      }
    }

    // ---- shrubs: ez-tree bushes as billboards, hugging the verges ----
    var bushList = [];
    tries = 0;
    while (bushList.length < (lowDetail ? 120 : (ultra ? 700 : 520)) && tries < 12000) {
      tries++;
      var bs = rng() * L;
      var bp = path.pointAt(bs);
      var bside = rng() < 0.5 ? -1 : 1;
      var blat = 9.4 + rng() * 58;
      var bx = bp.x + bp.nx * blat * bside;
      var bz = bp.z + bp.nz * blat * bside;
      var bh = course.heightAt(bx, bz);
      if (bh < 1.0 || bh > treeTop) continue;
      bushList.push([bx, bh - 0.12, bz, 0.7 + rng() * 1.1, rng() * TAU, bushList.length % 2]);
    }
    if (impBush.length && bushList.length) {
      var bbGeoB = billboardGeometry(2);
      for (var bvi2 = 0; bvi2 < impBush.length; bvi2++) {
        var ib = impBush[bvi2];
        var listB = [];
        for (i = 0; i < bushList.length; i++) if (bushList[i][5] === bvi2) listB.push(bushList[i]);
        if (!listB.length) continue;
        var matB = new T.MeshBasicMaterial({ map: ib.tex, alphaTest: 0.45, side: T.DoubleSide, fog: true });
        matB.vertexColors = true;
        matB.color.setRGB(1.0, 1.02, 0.96);
        var imB = new T.InstancedMesh(bbGeoB, matB, listB.length);
        var ccB = new T.Color();
        for (i = 0; i < listB.length; i++) {
          var tb = listB[i];
          var Hb = 2.1 * tb[3];
          v.set(tb[0], tb[1], tb[2]);
          q.setFromAxisAngle(up, tb[4]);
          sc.set(Hb * ib.aspect, Hb, Hb * ib.aspect);
          m.compose(v, q, sc);
          imB.setMatrixAt(i, m);
          var kb = (i * 17 + 3) % 83;
          var lumB = 0.86 + (kb % 6) * 0.05;
          ccB.setRGB(lumB * (0.94 + (kb % 4) * 0.025), lumB, lumB * (0.86 + (kb % 4) * 0.04));
          imB.setColorAt(i, ccB);
        }
        imB.castShadow = false; imB.receiveShadow = false;
        imB.instanceMatrix.needsUpdate = true;
        if (imB.instanceColor) imB.instanceColor.needsUpdate = true;
        imB.name = "bushBillboards" + bvi2;
        group.add(imB);
      }
    }

    // ---- boulders: faceted stones with a real rock photo ----
    var rocks = [];
    tries = 0;
    while (rocks.length < 200 && tries < 5000) {
      tries++;
      var rx = lerp(-900, 900, rng()), rz = lerp(-760, 760, rng());
      var nn = course.nearest(rx, rz);
      if (Math.abs(nn.lateral) < 12) continue;
      var rh = course.heightAt(rx, rz);
      if (rh < 0.4) continue;
      rocks.push([rx, rh - 0.35, rz, 0.5 + rng() * 1.9, rng() * TAU]);
    }
    if (rocks.length) {
      var rockMat = new T.MeshStandardMaterial({
        color: 0x8d8578, roughness: 0.96, metalness: 0, flatShading: true,
        map: tex && tex.rock && tex.rock.image && tex.rock.image.width > 1 ? tex.rock : null,
      });
      var rockMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), rockMat, rocks.length);
      for (i = 0; i < rocks.length; i++) {
        var r = rocks[i];
        v.set(r[0], r[1], r[2]);
        q.setFromAxisAngle(up, r[4]);
        sc.set(r[3] * 1.3, r[3] * 0.72, r[3]);
        m.compose(v, q, sc);
        rockMesh.setMatrixAt(i, m);
      }
      rockMesh.castShadow = true; rockMesh.receiveShadow = true;
      rockMesh.instanceMatrix.needsUpdate = true;
      group.add(rockMesh);
    }

    // ---- contact shadows: a soft dark patch under every tree near the road ----
    // Billboards cannot cast a real shadow, so each trunk gets an ambient-occlusion
    // blob lying on the slope along the terrain normal: the trees stop floating
    // and read as standing in the grass.
    var shadows = [];
    for (i = 0; i < trees.length; i++) {
      var sh = trees[i];
      if (sh[5] < 2) shadows.push(sh);
    }
    if (shadows.length > 2600) shadows.length = 2600;
    if (shadows.length) {
      var blobTex = canvasTex(64, 64, function (g, w, h) {
        var rg = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        rg.addColorStop(0, "rgba(0,0,0,0.85)");
        rg.addColorStop(0.42, "rgba(0,0,0,0.62)");
        rg.addColorStop(0.75, "rgba(0,0,0,0.22)");
        rg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = rg;
        g.fillRect(0, 0, w, h);
      }, false);
      var shGeo = new T.PlaneGeometry(1, 1);
      shGeo.rotateX(-Math.PI / 2);
      var shMat = new T.MeshBasicMaterial({
        map: blobTex, transparent: true, depthWrite: false,
        color: 0x070b12, opacity: 0.62, fog: true,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      var shMesh = new T.InstancedMesh(shGeo, shMat, shadows.length);
      var nrmV = new T.Vector3(), qs = new T.Quaternion();
      for (i = 0; i < shadows.length; i++) {
        var st = shadows[i];
        var sx = st[0], sy = st[1], sz = st[2];
        var dhx = course.heightAt(sx + 2, sz) - course.heightAt(sx - 2, sz);
        var dhz = course.heightAt(sx, sz + 2) - course.heightAt(sx, sz - 2);
        nrmV.set(-dhx / 4, 1, -dhz / 4).normalize();
        qs.setFromUnitVectors(up, nrmV);
        var dia = (st[6] === 2 || st[5] === 2 ? 13 : 15) * st[3];
        v.set(sx, sy, sz).addScaledVector(nrmV, 0.16);
        sc.set(dia, 1, dia);
        m.compose(v, qs, sc);
        shMesh.setMatrixAt(i, m);
      }
      shMesh.instanceMatrix.needsUpdate = true;
      shMesh.renderOrder = 1;
      shMesh.name = "treeShadows";
      group.add(shMesh);
    }
    return group;
  }

  /**
   * Grass tuft sprite: blade silhouettes with an alpha cut-out, stroked with the
   * real CC0 grass photo as a canvas pattern so the tufts carry photographic
   * blade detail instead of flat colour.
   */
  function tuftTexture(tex) {
    return canvasTex(256, 256, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      var pat = null;
      if (tex && tex.grass && tex.grass.image && tex.grass.image.width > 1) {
        try { pat = g.createPattern(tex.grass.image, "repeat"); } catch (e) { pat = null; }
      }
      var r = AR.mulberry32(77);
      for (var i = 0; i < 90; i++) {
        var bx = w * 0.5 + (r() - 0.5) * w * 0.72;
        var len = h * (0.35 + r() * 0.6);
        var lean = (r() - 0.5) * w * 0.5;
        if (pat) {
          g.strokeStyle = pat;
          // rotate the pattern slightly so blades do not all sample the same texels
          g.globalAlpha = 0.82 + r() * 0.18;
        } else {
          g.strokeStyle = "hsl(" + (78 + r() * 26).toFixed(0) + "," + (38 + r() * 22).toFixed(0) + "%," + (30 + r() * 24).toFixed(0) + "%)";
          g.globalAlpha = 1;
        }
        g.lineWidth = 2.2 + r() * 3.2;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(bx, h);
        g.quadraticCurveTo(bx + lean * 0.35, h - len * 0.55, bx + lean, h - len);
        g.stroke();
      }
      g.globalAlpha = 1;
    });
  }

  /** Instanced grass tufts along the verges so the roadside has real depth up close. */
  function makeVergeGrass(course, rng, lowDetail, tex, ultra) {
    var p1 = new T.PlaneGeometry(1, 1); p1.translate(0, 0.5, 0);
    var p2 = p1.clone(); p2.rotateY(Math.PI / 2);
    var geo = mergeParts([{ geo: p1 }, { geo: p2 }]);
    var tufTex = tuftTexture(tex);
    var mat = new T.MeshStandardMaterial({
      map: tufTex, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.92, metalness: 0,
      color: new T.Color(1.0, 1.0, 0.86),
    });
    var want = lowDetail ? 950 : (ultra ? 6200 : 4200);
    var list = [], tries = 0;
    var L = course.path.length;
    while (list.length < want && tries < want * 12) {
      tries++;
      var sArc = rng() * L;
      var pp = course.path.pointAt(sArc);
      var side = rng() < 0.72 ? -1 : 1;
      var lat = 6.9 + Math.pow(rng(), 1.3) * 26;
      var x = pp.x + pp.nx * lat * side, z = pp.z + pp.nz * lat * side;
      var n = course.nearest(x, z);
      if (Math.abs(n.lateral) < 6.4) continue;
      var h = course.heightAt(x, z);
      if (h < 1.1 || h > AR.COURSE.treeline - 4) continue;
      var sl = Math.hypot(course.heightAt(x + 3, z) - h, course.heightAt(x, z + 3) - h) / 3;
      if (sl > 0.85) continue;
      list.push([x, h, z, 0.55 + rng() * 0.8, rng() * TAU]);
    }
    if (!list.length) return new T.Group();
    var mesh = new T.InstancedMesh(geo, mat, list.length);
    var m = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    var c = new T.Color();
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      v.set(t[0], t[1] - 0.05, t[2]);
      q.setFromAxisAngle(up, t[4]);
      sc.set(t[3] * 1.25, t[3] * 0.95, t[3] * 1.25);
      m.compose(v, q, sc);
      mesh.setMatrixAt(i, m);
      var k = (i * 29) % 53;
      var lumT = 0.76 + (k % 6) * 0.055;
      c.setRGB(lumT * (0.96 + (k % 4) * 0.04), lumT, lumT * (0.74 + (k % 3) * 0.07));
      mesh.setColorAt(i, c);
    }
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = "verge";
    mesh.frustumCulled = false;
    return mesh;
  }

  /**
   * Timber utility poles on the valley side with three sagging wires, the way a
   * pass road carries its power line. The wires are line segments hung on a
   * parabola between consecutive pole tops, so they catch the dusk sky.
   */
  function makePowerLines(course) {
    var path = course.path;
    var L = path.length;
    var spacing = 42;
    var count = Math.max(4, Math.round(L / spacing));
    spacing = L / count;
    var lat = -(course.railAt + 3.4); // just outside the guardrail, on the lake side
    var poleH = 8.6;
    var group = new T.Group();

    var poleGeo = new T.CylinderGeometry(0.11, 0.17, poleH, 7);
    poleGeo.translate(0, poleH / 2, 0);
    var armGeo = new T.BoxGeometry(2.5, 0.13, 0.13);
    armGeo.translate(0, poleH - 0.55, 0);
    var poleMat = new T.MeshStandardMaterial({ color: 0x3a2f26, roughness: 0.95, metalness: 0 });
    var poles = new T.InstancedMesh(poleGeo, poleMat, count);
    var arms = new T.InstancedMesh(armGeo, poleMat, count);
    var m = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3(1, 1, 1), up = new T.Vector3(0, 1, 0);

    var tops = []; // [x, y, z, px, pz] per pole: top point and the road's lateral axis
    for (var i = 0; i < count; i++) {
      var s = (i + 0.5) * spacing;
      var p = path.pointAt(s);
      var y = course.elevAt(s) - 0.4;
      var x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      v.set(x, y, z);
      // the cross arm runs across the road direction
      q.setFromAxisAngle(up, Math.atan2(p.nx, p.nz) + Math.PI / 2);
      m.compose(v, q, sc);
      poles.setMatrixAt(i, m);
      arms.setMatrixAt(i, m);
      tops.push([x + p.nx * 0, y + poleH - 0.72, z, p.nx, p.nz]);
    }
    poles.castShadow = true; arms.castShadow = true;
    poles.instanceMatrix.needsUpdate = true; arms.instanceMatrix.needsUpdate = true;
    group.add(poles); group.add(arms);

    // three wires per span, hung on a parabola that droops in the middle
    var seg = 7;
    var pts = new Float32Array(count * seg * 3 * 2 * 2 * 3); // spans * wires * segs * 2 verts * 3
    var k = 0;
    var wireOffsets = [-1.05, 0, 1.05];
    for (i = 0; i < count; i++) {
      var a = tops[i], b = tops[(i + 1) % count];
      // skip the wrap span if the loop is closed with a jump in the air
      for (var w = 0; w < wireOffsets.length; w++) {
        var oa = wireOffsets[w];
        var ax = a[0] + a[3] * oa, az = a[2] + a[4] * oa;
        var bx = b[0] + b[3] * oa, bz = b[2] + b[4] * oa;
        var sag = 1.5 + (w === 1 ? 0.25 : 0) + 0.2 * ((i + w) % 3);
        var prevX = ax, prevY = a[1], prevZ = az;
        for (var t = 1; t <= seg; t++) {
          var f = t / seg;
          var cx = ax + (bx - ax) * f;
          var cz = az + (bz - az) * f;
          var cy = a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f);
          pts[k++] = prevX; pts[k++] = prevY; pts[k++] = prevZ;
          pts[k++] = cx; pts[k++] = cy; pts[k++] = cz;
          prevX = cx; prevY = cy; prevZ = cz;
        }
      }
    }
    var wireGeo = new T.BufferGeometry();
    wireGeo.setAttribute("position", new T.BufferAttribute(pts.subarray(0, k), 3));
    var wires = new T.LineSegments(wireGeo, new T.LineBasicMaterial({ color: 0x15161c, transparent: true, opacity: 0.85 }));
    wires.frustumCulled = false;
    group.add(wires);
    group.name = "powerlines";
    return group;
  }

  /** White roadside marker posts with a red cap on the mountain verge. */
  function makeDelineators(course) {
    var path = course.path;
    var spacing = 22;
    var count = Math.floor(path.length / spacing);
    // reflector posts stand on the valley verge, just outside the guardrail
    var lat = -(course.railAt + 1.05);
    var postGeo = new T.BoxGeometry(0.1, 1.0, 0.07);
    postGeo.translate(0, 0.5, 0);
    var capGeo = new T.BoxGeometry(0.11, 0.16, 0.08);
    capGeo.translate(0, 0.92, 0);
    var posts = new T.InstancedMesh(postGeo, new T.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.6 }), count);
    var caps = new T.InstancedMesh(capGeo, new T.MeshStandardMaterial({ color: 0xd42a1e, roughness: 0.45, emissive: 0x2a0503 }), count);
    var m = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3(1, 1, 1), up = new T.Vector3(0, 1, 0);
    for (var i = 0; i < count; i++) {
      var s = i * spacing;
      var p = path.pointAt(s);
      v.set(p.x + p.nx * lat, course.elevAt(s) - 0.1, p.z + p.nz * lat);
      q.setFromAxisAngle(up, Math.atan2(p.tx, p.tz));
      m.compose(v, q, sc);
      posts.setMatrixAt(i, m);
      caps.setMatrixAt(i, m);
    }
    posts.castShadow = true; caps.castShadow = true;
    posts.instanceMatrix.needsUpdate = true; caps.instanceMatrix.needsUpdate = true;
    var g = new T.Group();
    g.add(posts); g.add(caps);
    g.name = "delineators";
    return g;
  }

  /* ---------------------------- gates and signs ---------------------------- */

  function makeStartGate(course) {
    var s = 3;
    var p = course.path.pointAt(s);
    var y = course.elevAt(s);
    var g = new T.Group();
    var postMat = new T.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.55, metalness: 0.6 });
    var span = course.railAt + 0.7;
    var postGeo = new T.BoxGeometry(0.42, 7.2, 0.42);
    [span, -span].forEach(function (off) {
      var post = new T.Mesh(postGeo, postMat);
      // the group is already turned to the road, so its local x is the road
      // normal: keep the posts in local space or they land along the road
      post.position.set(off, 3.6, 0);
      post.castShadow = true;
      g.add(post);
    });
    var beam = new T.Mesh(new T.BoxGeometry(span * 2 + 0.9, 0.42, 0.5), postMat);
    beam.position.set(0, 7.0, 0);
    beam.castShadow = true;
    g.add(beam);

    var bannerMat = new T.MeshStandardMaterial({
      map: bannerTexture(), side: T.DoubleSide, roughness: 0.7, metalness: 0.0,
      emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.0,
    });
    var bannerGeo = new T.PlaneGeometry(span * 2 - 0.2, 1.45);
    var banner = new T.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, 5.9, 0);
    g.add(banner);
    // the same banner on the far face, turned round so the lettering reads
    // the right way from the menu camera and from the far side of the gate
    var bannerBack = new T.Mesh(bannerGeo, bannerMat);
    bannerBack.position.set(0, 5.9, -0.01);
    bannerBack.rotation.y = Math.PI;
    g.add(bannerBack);

    // checkered strip on the asphalt
    var checkerMat = new T.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.8 });
    var strip = new T.Mesh(new T.PlaneGeometry(course.half * 2, 1.7), checkerMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.035, 0);
    g.add(strip);

    g.position.set(p.x, y, p.z);
    g.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI;
    g.name = "startGate";
    return g;
  }

  function makeChevrons(course) {
    var path = course.path;
    var g = new T.Group();
    var tex = chevronTexture();
    var boardMat = new T.MeshStandardMaterial({ map: tex, roughness: 0.55, side: T.DoubleSide });
    var postMat = new T.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.6, metalness: 0.5 });
    var boardGeo = new T.PlaneGeometry(1.7, 0.85);
    var postGeo = new T.BoxGeometry(0.1, 1.7, 0.1);
    // find local curvature maxima
    var spots = [];
    var i, far = 90 / path.ds;
    for (i = 0; i < path.count; i++) {
      var c = Math.abs(path.signedCurve[i]);
      if (c < 0.016) continue;
      var best = true;
      for (var k = -far; k <= far; k += 6) {
        if (Math.abs(path.signedCurve[AR.mod(i + k, path.count)]) > c) { best = false; break; }
      }
      if (best) spots.push(i);
    }
    var last = -9999;
    spots.forEach(function (idx) {
      if (idx - last < 60) return;
      last = idx;
      var s = idx * path.ds;
      var p = path.pointAt(s);
      var y = course.elevAt(s);
      var left = path.signedCurve[idx] > 0; // turning left -> board on the right (outside)
      var off = (left ? -1 : 1) * (course.railAt + 1.5);
      var board = new T.Mesh(boardGeo, boardMat);
      board.position.set(p.x + p.nx * off, y + 1.55, p.z + p.nz * off);
      board.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI;
      board.castShadow = true;
      g.add(board);
      var post = new T.Mesh(postGeo, postMat);
      post.position.set(p.x + p.nx * off, y + 0.75, p.z + p.nz * off);
      g.add(post);
    });
    g.name = "chevrons";
    return g;
  }

  /* -------------------------------- world -------------------------------- */

  /*
   * The world build is written as a generator so the loader can paint between
   * stages. Each `yield` hands back { p: 0..1, label } for the progress bar.
   * AR.createWorld drains it synchronously for callers that do not care.
   */
  function* createWorldGen(renderer, course, opts) {
    opts = opts || {};
    var lowDetail = !!opts.low;
    var ultra = !!opts.ultra;
    var shadowSize = opts.shadowSize === undefined ? 2048 : opts.shadowSize;
    var tex = opts.tex || null;
    var scene = new T.Scene();
    scene.fog = new T.FogExp2(col(FOG_COL), 0.00052);

    // The real sky, when its files loaded: the photograph of the dome for the
    // background, its prefiltered radiance as the environment, and the direction
    // of its brightest sample as the sun. The procedural dusk gradient below is
    // only the fallback.
    var skyPhoto = opts.sky && opts.sky.ok ? opts.sky : null;
    var sunDir = skyPhoto
      ? skyPhoto.sunDir.clone()
      : new T.Vector3(0.55, 0.2, 0.45).normalize();
    var sun = new T.DirectionalLight(col(skyPhoto ? [1.0, 0.80, 0.68] : SUN_COL), skyPhoto ? 1.5 : 3.4);
    sun.castShadow = shadowSize > 0;
    // a tighter window around the car packs more shadow texels per metre, which
    // with PCF soft filtering is what makes the tree and guardrail shadows read
    // as penumbrae instead of jagged steps
    sun.shadow.mapSize.set(shadowSize || 2048, shadowSize || 2048);
    sun.shadow.camera.left = -58;
    sun.shadow.camera.right = 58;
    sun.shadow.camera.top = 58;
    sun.shadow.camera.bottom = -52;
    sun.shadow.camera.near = 40;
    sun.shadow.camera.far = 560;
    sun.shadow.bias = -0.00032;
    sun.shadow.normalBias = 0.55;
    if (sun.shadow.radius !== undefined) sun.shadow.radius = 3.0;
    scene.add(sun);
    scene.add(sun.target);

    // overcast-dusk ambient: blue-violet from the cloud deck, warm bounce from the wet ground.
    // With the photo sky the image-based light does most of this job, so the
    // analytic fill is dialled right back to keep the frame from doubling up.
    var hemi = new T.HemisphereLight(col([0.26, 0.36, 0.86]), col([0.28, 0.22, 0.3]), skyPhoto ? 0.28 : 1.05);
    scene.add(hemi);

    // soft sky bounce from the opposite side: slopes turned away from the sun
    // stay readable instead of going black-blue
    var fill = new T.DirectionalLight(col([0.42, 0.5, 1.0]), skyPhoto ? 0.22 : 0.8);
    fill.position.set(-sunDir.x * 200, 140, -sunDir.z * 200);
    scene.add(fill);

    var sky = skyPhoto && AR.makeSkyDome ? AR.makeSkyDome(skyPhoto) : makeSky(sunDir);
    scene.add(sky);

    if (skyPhoto) {
      // distance haze: the lavender-pink band of the photograph, 10 to 25 degrees
      // above the horizon, so far slopes wash into the sky instead of going orange
      scene.fog.color.setRGB(0.34, 0.28, 0.45);
      scene.fog.density = 0.00042;
    }

    yield { p: 0.06, label: "Hanging the dusk sky" };

    var water = makeWater(course, tex);
    water.material.uniforms.uSun.value.copy(sunDir);
    scene.add(water);
    yield { p: 0.14, label: "Filling the glacial lake" };

    var terrain = makeTerrain(course, { low: lowDetail }, tex, sunDir);
    scene.add(terrain);
    yield { p: 0.38, label: "Sculpting the mountain" };

    var road = makeRoad(course, tex);
    scene.add(road);

    var shoulder = makeShoulder(course);
    scene.add(shoulder);
    yield { p: 0.5, label: "Laying the wet tarmac" };

    // mountain side: a stone retaining wall; valley side: steel guardrail
    var wall = makeRetainingWall(course);
    scene.add(wall);
    var railRight = makeRail(course, -1);
    scene.add(railRight);
    yield { p: 0.58, label: "Dressing the road edges" };

    var rng = AR.mulberry32(20261228);
    var forest = makeForest(course, rng, lowDetail, tex, renderer, sunDir, skyPhoto ? skyPhoto.envMap : null, ultra);
    scene.add(forest);
    yield { p: 0.78, label: "Planting the spruce forest" };

    var verge = makeVergeGrass(course, rng, lowDetail, tex, ultra);
    scene.add(verge);
    var delineators = makeDelineators(course);
    scene.add(delineators);
    var powerlines = makePowerLines(course);
    scene.add(powerlines);
    yield { p: 0.86, label: "Growing the verge" };

    var gate = makeStartGate(course);
    scene.add(gate);

    var chevrons = makeChevrons(course);
    scene.add(chevrons);
    yield { p: 0.89, label: "Setting the start gate" };

    // sun flare sprite, always drawn between the camera and the sun
    var flareMat = new T.SpriteMaterial({
      map: flareTexture(), transparent: true, depthWrite: false, depthTest: false,
      blending: T.AdditiveBlending, opacity: 0.32, fog: false,
    });
    var flare = new T.Sprite(flareMat);
    flare.scale.setScalar(300);
    flare.renderOrder = 5;
    scene.add(flare);

    /* ---- planar reflections: lake surface and the water on the road ---- */
    var planarLake = null, planarRoad = null;
    if (AR.createPlanarReflector && !lowDetail) {
      try {
        planarLake = AR.createPlanarReflector(renderer, { y: course.lakeY, scale: 0.5 });
        planarRoad = AR.createPlanarReflector(renderer, { y: course.lakeY, scale: 0.5 });
        planarLake.every = 2; // the lake changes slowly; every other frame is plenty
        planarRoad.every = 1;
      } catch (err) {
        planarLake = planarRoad = null;
      }
    }

    /* ---- aerial particles: mist, drizzle, dust motes, tyre spray ---- */
    var particles = null;
    if (AR.createParticles && !lowDetail) {
      try {
        var dm = water.userData.depthMap || { minX: -800, minZ: -800, invX: 0.0006, invZ: 0.0006 };
        var mapW = 1 / Math.max(dm.invX, 1e-6), mapD = 1 / Math.max(dm.invZ, 1e-6);
        particles = AR.createParticles({
          course: course,
          lake: {
            x: dm.minX + mapW * 0.5, z: dm.minZ + mapD * 0.5,
            y: course.lakeY, rx: mapW * 0.5, rz: mapD * 0.5,
          },
          waterAt: function (x, z) { return course.heightAt(x, z); },
        });
        scene.add(particles.group);
      } catch (err) {
        particles = null;
      }
    }
    yield { p: 0.93, label: "Raising the valley mist" };

    // reflection probe over the open lake: the water mirrors the real sky and mountains
    var cubeRT = null, cubeCam = null;
    try {
      cubeRT = new T.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
      cubeCam = new T.CubeCamera(3, 9000, cubeRT);
      cubeCam.position.copy(water.userData.lakePoint);
    } catch (err) { cubeRT = null; cubeCam = null; }

    var camera = new T.PerspectiveCamera(62, 16 / 9, 0.3, 9000);

    var world = {
      scene: scene,
      camera: camera,
      sun: sun,
      sunDir: sunDir,
      sky: sky,
      water: water,
      terrain: terrain,
      road: road,
      forest: forest,
      gate: gate,
      flares: flare,
      particles: particles,
      planar: { lake: planarLake, road: planarRoad },
      mode: "cruise",
    };

    // a 1x1 black stand-in bound while a mirror renders its own view, so the
    // sampler never points at the framebuffer it is drawing into
    var blankTex = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, T.RGBAFormat);
    blankTex.needsUpdate = true;
    // small near-field detail that adds draw calls but nothing readable in a
    // mirror half a frame tall: the grass cards are skipped when the scene is
    // re-rendered for the lake and the road
    var mirrorSkip = [verge];
    var planarRoadEvery = 1, planarLakeEvery = 2;
    function mirrorHide() {
      var h = [water, flare];
      for (var i = 0; i < mirrorSkip.length; i++) if (mirrorSkip[i]) h.push(mirrorSkip[i]);
      if (particles) h.push(particles.systems.motes);
      return h;
    }

    /** Switch both planar mirrors on or hand the surfaces back to the probes. */
    world.setPlanarEnabled = function (on) {
      if (planarLake) planarLake.enabled = on;
      if (planarRoad) planarRoad.enabled = on;
      if (!on) {
        road.userData.planar.uPlanarAmt.value = 0.0;
        water.material.uniforms.uPlanarAmt.value = 0.0;
      }
    };

    /**
     * Mirror quality: "off" (probes only), "half" (half-res, lake every other
     * frame) or "full" (larger targets, lake refreshed every frame).
     */
    world.setPlanarQuality = function (mode) {
      var on = mode !== "off";
      world.setPlanarEnabled(on);
      if (!on) return;
      var full = mode === "full";
      tierMirrorFull = full;
      if (planarLake) {
        planarLake.every = full ? 1 : 2;
        if (planarLake.setScale) planarLake.setScale(full ? 0.66 : 0.5);
      }
      if (planarRoad) {
        planarRoad.every = 1;
        if (planarRoad.setScale) planarRoad.setScale(full ? 0.66 : 0.5);
      }
    };

    /** Shadow map size in texels; 0 turns the sun's shadows off entirely. */
    world.setShadowQuality = function (size) {
      if (!(size > 0)) {
        sun.castShadow = false;
        return;
      }
      sun.castShadow = true;
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    };

    /** Particle density multiplier (0 hides the whole group). */
    world.setParticlesDensity = function (k) {
      if (!particles) return;
      particles.setDensity(k);
    };

    /**
     * Adaptive mirror cadence used when the frame rate dips:
     * 0 = tier default, 1 = road every 2nd frame, 2 = road every 4th.
     */
    world.setPlanarCadence = function (level) {
      level = Math.max(0, Math.min(2, level | 0));
      if (level === 0) {
        var full = tierMirrorFull;
        planarRoadEvery = 1;
        planarLakeEvery = full ? 1 : 2;
      } else if (level === 1) {
        planarRoadEvery = 2;
        planarLakeEvery = 4;
      } else {
        planarRoadEvery = 4;
        planarLakeEvery = 6;
      }
    };
    var tierMirrorFull = false;

    /** Size the planar targets to the drawing buffer (pixels). */
    world.resize = function (pw, ph) {
      if (planarLake) planarLake.resize(pw, ph);
      if (planarRoad) planarRoad.resize(pw, ph);
    };

    /**
     * Render the two planar mirror maps. Called once per frame from main before
     * the composer draws, with the road mirror plane sitting at the car's ground
     * height so the lying water reflects about its own surface.
     */
    world.renderPlanar = function (r, cam, groundY) {
      var pu = road.userData.planar;
      if (planarRoad) {
        planarRoad.setPlaneY((groundY !== undefined ? groundY : cam.position.y) - 0.02);
        planarRoad.every = planarRoadEvery;
        // never bind the target being written to any sampler: point the road
        // and the lake at the blank texel for the duration of the mirror render
        pu.uPlanar.value = blankTex;
        pu.uPlanarAmt.value = 0.0;
        var wu0 = water.material.uniforms;
        var prevLakeTex = wu0.uPlanar.value, prevLakeAmt = wu0.uPlanarAmt.value;
        wu0.uPlanar.value = blankTex;
        wu0.uPlanarAmt.value = 0.0;
        var okRoad = planarRoad.render(scene, cam, mirrorHide());
        wu0.uPlanar.value = prevLakeTex;
        wu0.uPlanarAmt.value = prevLakeAmt;
        if (okRoad) {
          pu.uPlanar.value = planarRoad.rt.texture;
          pu.uPlanarMatrix.value.copy(planarRoad.matrix);
          pu.uPlanarAmt.value = 1.0;
        }
      }
      if (planarLake) {
        var wu = water.material.uniforms;
        wu.uPlanar.value = blankTex;
        wu.uPlanarAmt.value = 0.0;
        planarLake.every = planarLakeEvery;
        var okLake = planarLake.render(scene, cam, mirrorHide());
        if (okLake) {
          wu.uPlanar.value = planarLake.rt.texture;
          wu.uPlanarMatrix.value.copy(planarLake.matrix);
          wu.uPlanarAmt.value = 1.0;
        }
      }
    };

    /**
     * Build a prefiltered environment map for reflections from the same sky
     * shader, so car paint, glass and the wet road pick up the sunset. Falls
     * back to the tiny gradient cube when PMREM is unavailable.
     */
    world.applyEnvironment = function (r) {
      if (skyPhoto && skyPhoto.envMap) {
        scene.environment = skyPhoto.envMap;
        scene.environmentIntensity = 1.15;
        return true;
      }
      try {
        var pm = new T.PMREMGenerator(r);
        var es = new T.Scene();
        var dome = makeSky(sunDir);
        dome.scale.setScalar(60);
        es.add(dome);
        var floor = new T.Mesh(new T.CircleGeometry(52, 24), new T.MeshBasicMaterial({ color: 0x3a352a }));
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -4;
        es.add(floor);
        var rt = pm.fromScene(es, 0.04);
        scene.environment = rt.texture;
        scene.environmentIntensity = 1.0;
        pm.dispose();
        return true;
      } catch (err) {
        scene.environment = AR.makeEnvCube();
        scene.environmentIntensity = 0.6;
        return false;
      }
    };

    /** Render the 6-sided probe (sky + terrain + forest) into the water reflection map. */
    world.bakeReflection = function () {
      if (!cubeCam || !cubeRT) return false;
      var wasWater = water.visible, wasFlare = flare.visible;
      try {
        water.visible = false; flare.visible = false;
        cubeCam.update(renderer, scene);
        water.visible = wasWater; flare.visible = wasFlare;
        water.material.uniforms.uRefl.value = cubeRT.texture;
        water.material.uniforms.uReflAmt.value = 1.0;
        // without a photo sky the wet carriageway mirrors the same probe; with one
        // it keeps the high-resolution HDRI environment instead
        if (!skyPhoto) {
          road.material.envMap = cubeRT.texture;
          road.material.needsUpdate = true;
        }
        return true;
      } catch (err) {
        water.visible = true; flare.visible = wasFlare;
        water.material.uniforms.uReflAmt.value = 0.0;
        return false;
      }
    };
    world.bakeReflection();

    world.setMode = function (mode) {
      world.mode = mode;
      railRight.visible = mode === "cruise"; // the lake-side rail exists only in cruise mode
    };

    /** Per-frame updates: water clock, sun shadow window, sky and flare follow. */
    world.update = function (dt, time, focus, camPos, carState) {
      water.material.uniforms.uTime.value = time;
      sky.material.uniforms.uTime.value = time;
      road.userData.planar.uTime.value = time;
      if (particles) particles.update(dt, time, camPos, carState, sunDir);
      if (world.cones) {
        for (var ci = 0; ci < world.cones.length; ci++) world.cones[ci].material.uniforms.uTime.value = time;
      }
      sky.position.copy(camPos);
      // shadow camera window follows the car
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 320);
      sun.target.updateMatrixWorld();
      if (planarRoad) planarRoad.setPlaneY(focus.y - 0.02);
      // flare sits far along the sun direction from the camera, hidden when the sun is behind us
      var toSun = world._toSun || (world._toSun = new T.Vector3());
      toSun.copy(camPos).addScaledVector(sunDir, 4800);
      flare.position.copy(toSun);
      var fwd = world._fwd || (world._fwd = new T.Vector3());
      camera.getWorldDirection(fwd);
      var facing = fwd.dot(sunDir);
      flare.visible = facing > -0.15;
      flareMat.opacity = clamp((facing + 0.15) * 0.34, 0, 0.32) * (skyPhoto ? 0.35 : 1);
      flare.scale.setScalar(clamp(300 + facing * 170, 170, 470));
    };

    yield { p: 0.99, label: "Almost there" };
    return world;
  }

  /** Synchronous build (tests, fallbacks): drains the generator in one go. */
  AR.createWorld = function (renderer, course, opts) {
    var it = createWorldGen(renderer, course, opts);
    var r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };

  /** Staged build for the loader: call .next() and paint between steps. */
  AR.createWorldGen = createWorldGen;
})(typeof window !== "undefined" ? window : globalThis);
