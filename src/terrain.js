/*
 * Ridge Runner - the mountain.
 *
 * One closed pass road climbs from the lakeside up to a summit with three
 * switchbacks and drops back down. The terrain is defined relative to the road:
 * the inside of the loop is the mountain wall, the outside falls into the lake.
 * Pure maths, no THREE, so Node tests and the world builder share it.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var TAU = AR.TAU, clamp = AR.clamp, smoothstep = AR.smoothstep, lerp = AR.lerp, mod = AR.mod;

  /** Closed loop of [x, z] control points, counter-clockwise from the start line. */
  var CTRL = [
    [-430, 250], [-170, 262], [80, 250], [280, 205], [420, 95], [462, -70],
    [380, -205], [235, -300], [95, -392], [10, -300], [-115, -392], [-235, -305],
    [-360, -345], [-490, -230], [-545, -70], [-455, 45], [-520, 150], [-500, 240],
  ];

  var ROAD_HALF = 5.6; // asphalt half width in metres
  var RAIL_AT = 5.9; // guardrail offset from centre line
  var SHELF = 9.5; // flat road bench, buried under the road bed
  var BLEND = 6.5; // metres of grass verge before natural ground takes over
  var LAKE_Y = 0;
  var SNOW_LINE = 200; // permanent snow above this height (metres)
  var TREELINE = 166; // spruce forest thins out above this
  var LAPS = 2;

  AR.COURSE = {
    ctrl: CTRL,
    roadHalf: ROAD_HALF,
    railAt: RAIL_AT,
    lakeY: LAKE_Y,
    snowLine: SNOW_LINE,
    treeline: TREELINE,
    laps: LAPS,
    baseY: 15,
    climb: 30,
  };

  /** Road centre height at arc length s. Periodic and smooth (a closed loop). */
  function elevAt(s, L) {
    var t = mod(s / L, 1);
    return 15 + 30 * (1 - Math.cos(TAU * t)) + 4 * Math.sin(TAU * 2 * t);
  }
  AR.elevAt = elevAt;

  /**
   * Course context: the path plus fast queries used by the terrain mesh, the
   * road ribbon, the car and the minimap.
   */
  AR.makeCourse = function (path) {
    var L = path.length;
    var step = 6;
    var coarse = [];
    for (var i = 0; i < path.count; i += step) {
      coarse.push(i);
    }
    var cn = coarse.length;
    var cx = new Float64Array(cn), cz = new Float64Array(cn);
    for (i = 0; i < cn; i++) {
      cx[i] = path.x[coarse[i]];
      cz[i] = path.z[coarse[i]];
    }

    /** Nearest road sample by brute force over the coarse set, then refine. */
    function nearest(px, pz) {
      var best = 0, bestD = Infinity;
      for (var k = 0; k < cn; k++) {
        var dx = px - cx[k], dz = pz - cz[k];
        var d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = k; }
      }
      var hint = coarse[best];
      // refine over the neighbouring fine samples
      var fi = hint, fd = bestD;
      for (var o = -step; o <= step; o++) {
        var ii = mod(hint + o, path.count);
        var ex = px - path.x[ii], ez = pz - path.z[ii];
        var e = ex * ex + ez * ez;
        if (e < fd) { fd = e; fi = ii; }
      }
      var tx = path.tx[fi], tz = path.tz[fi];
      var along = clamp((px - path.x[fi]) * tx + (pz - path.z[fi]) * tz, -path.ds, path.ds);
      var s = mod(fi * path.ds + along, L);
      var lateral = (px - path.x[fi]) * path.nx[fi] + (pz - path.z[fi]) * path.nz[fi];
      return { i: fi, s: s, lateral: lateral, dist: Math.sqrt(fd) };
    }

    /**
     * Natural ground height at distance g beyond the road bench.
     * d > 0 is the inside of the loop (the mountain wall), d < 0 the outside
     * (valley falling into the lake, then far shore mountains beyond it).
     */
    function groundAt(d, ry, x, z) {
      if (d >= 0) {
        // The mountain wall on the inside of the loop: an alpine flank the
        // road is cut into, climbing into ribbed rock and a snow-capped crest.
        var u = Math.max(0, d - SHELF);
        // foot of the flank: a steady ~28 degree climb out of the road bench
        var rise = 120 * (1 - Math.exp(-u / 200));
        // crest line of the massif: ridged noise gives arêtes, not domes
        var crest = AR.ridge2(x / 470 + 11.3, z / 470 - 4.7, 4, 7);
        // buttresses and rock ribs running down the face
        var spur = AR.ridge2(x / 200 + 2.1, z / 200 + 6.4, 3, 13);
        // fine crags on the upper face
        var crag = AR.ridge2(x / 62 - 3.7, z / 62 + 8.1, 2, 19);
        // couloirs: shallow gullies between the ribs
        var gul = Math.abs(AR.fbm2(x / 90 + 4.2, z / 90 - 2.9, 3, 29) - 0.5);
        rise += (crest - 0.3) * 235 * smoothstep(70, 330, u);
        rise += (spur - 0.42) * 34 * smoothstep(30, 160, u);
        rise += (crag - 0.4) * 13 * smoothstep(50, 200, u);
        rise -= (1 - smoothstep(0.0, 0.09, gul)) * 12 * smoothstep(26, 110, u);
        // broken rock and grass texture
        rise += (AR.fbm2(x / 40, z / 40, 2, 21) - 0.5) * 6 * smoothstep(10, 40, u)
              + (AR.fbm2(x / 12, z / 12, 2, 5) - 0.5) * 1.8 * smoothstep(6, 30, u);
        return ry + rise;
      }
      // valley falling to the lake on the outside
      var g = Math.max(0, -d - SHELF);
      var drop = 215 * (1 - Math.exp(-g / 230));
      var rough2 = AR.fbm2(x / 52 + 7.2, z / 52 + 1.9, 3, 33) - 0.5;
      var y = ry - drop + rough2 * 20 * smoothstep(8, 60, g);
      y += (AR.ridge2(x / 130 + 1.3, z / 130 - 5.6, 2, 37) - 0.45) * 7 * smoothstep(14, 70, g);
      // far shore: the lake ends against a big snow-capped range
      var far = smoothstep(215, 600, g);
      if (far > 0) {
        var range = AR.ridge2(x / 850 + 3.1, z / 850 - 8.3, 4, 51);
        var peaks = AR.ridge2(x / 320 - 1.7, z / 320 + 4.4, 3, 61);
        var crags = AR.ridge2(x / 115 + 5.3, z / 115 - 3.9, 2, 73);
        var valley = AR.fbm2(x / 160 - 6.1, z / 160 + 2.7, 3, 67);
        y = Math.max(y, -16);
        // a sharp alpine ridge: the crest line is squared so the aretes stay
        // knife-edged instead of rounding off into hills
        var crestFar = Math.pow(range, 1.35);
        var up = (crestFar - 0.2) * 660 + (peaks - 0.42) * 62 * smoothstep(300, 560, g);
        up += (crags - 0.42) * 34 * smoothstep(320, 600, g);
        // valleys between the far peaks run down toward the lake
        up -= (1 - smoothstep(0.3, 0.62, valley)) * 95;
        y += Math.max(0, up) * far;
      }
      return Math.max(y, -16);
    }

    /** Ground height anywhere on the map. */
    function heightAt(x, z) {
      var n = nearest(x, z);
      var ry = elevAt(n.s, L);
      var ad = Math.abs(n.lateral);
      if (ad <= SHELF) return ry - 0.45;
      var nat = groundAt(n.lateral, ry, x, z);
      // grass verge blend from the buried road bed up to natural ground
      var t = smoothstep(SHELF, SHELF + BLEND, ad);
      return lerp(ry - 0.45, nat, t);
    }

    /** Everything the car needs at (x, z): road frame, height, surface. */
    function frameAt(x, z, hint) {
      var p = hint >= 0 ? path.project(x, z, hint, 26) : path.project(x, z, -1);
      var ry = elevAt(p.s, L);
      var slope = (elevAt(p.s + 3, L) - elevAt(p.s - 3, L)) / 6;
      var ad = Math.abs(p.lateral);
      return {
        i: p.i, s: p.s, lateral: p.lateral, tx: p.tx, tz: p.tz, nx: p.nx, nz: p.nz,
        roadY: ry,
        grade: slope,
        onRoad: ad < ROAD_HALF,
        onShoulder: ad >= ROAD_HALF && ad < ROAD_HALF + 2.2,
        edgeDist: ROAD_HALF - ad, // > 0 while on the asphalt
      };
    }

    return {
      path: path,
      length: L,
      half: ROAD_HALF,
      railAt: RAIL_AT,
      lakeY: LAKE_Y,
      elevAt: function (s) { return elevAt(s, L); },
      nearest: nearest,
      heightAt: heightAt,
      frameAt: frameAt,
    };
  };

  /**
   * Build the terrain grid: positions, vertex colours and indices.
   * Grid covers the path bounding box plus a margin of mountains and lake bed.
   */
  AR.buildTerrainData = function (course, opts) {
    opts = opts || {};
    var margin = opts.margin || 760;
    var segX = opts.segX || 380, segZ = opts.segZ || 320;
    var b = course.path.bounds;
    var minX = b.minX - margin, maxX = b.maxX + margin;
    var minZ = b.minZ - margin, maxZ = b.maxZ + margin;
    var nx = segX + 1, nz = segZ + 1;
    var count = nx * nz;
    var pos = new Float32Array(count * 3);
    var col = new Float32Array(count * 3);
    var mat = new Float32Array(count * 4); // splat weights: grass, forest floor, rock, snow
    var heights = new Float32Array(count);

    var i, j, k = 0;
    for (j = 0; j < nz; j++) {
      var z = lerp(minZ, maxZ, j / segZ);
      for (i = 0; i < nx; i++) {
        var x = lerp(minX, maxX, i / segX);
        var h = course.heightAt(x, z);
        heights[k] = h;
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        k++;
      }
    }

    // colours from height, slope and noise: meadow -> alpine tussock -> rock -> snow
    k = 0;
    var cellX = (maxX - minX) / segX, cellZ = (maxZ - minZ) / segZ;
    for (j = 0; j < nz; j++) {
      for (i = 0; i < nx; i++) {
        var idx = j * nx + i;
        var hh = heights[idx];
        var hx = heights[j * nx + Math.min(nx - 1, i + 1)] - heights[j * nx + Math.max(0, i - 1)];
        var hz = heights[Math.min(nz - 1, j + 1) * nx + i] - heights[Math.max(0, j - 1) * nx + i];
        var slope = Math.sqrt((hx / (2 * cellX)) * (hx / (2 * cellX)) + (hz / (2 * cellZ)) * (hz / (2 * cellZ)));
        var px = pos[idx * 3], pz = pos[idx * 3 + 2];
        // local curvature: a crest is convex (lighter), a gully concave (darker)
        var hW = heights[j * nx + Math.max(0, i - 1)], hE = heights[j * nx + Math.min(nx - 1, i + 1)];
        var hS = heights[Math.max(0, j - 1) * nx + i], hN = heights[Math.min(nz - 1, j + 1) * nx + i];
        var lap = (hW + hE + hS + hN) * 0.25 - hh;
        var ridgeLight = clamp(1 - lap * 0.028, 0.72, 1.2);
        var patch = AR.fbm2(px / 130, pz / 130, 3, 99);    // big meadow / forest patches
        var fine = AR.fbm2(px / 24, pz / 24, 2, 41);       // close mottling
        var strata = AR.fbm2(px / 58 + hh * 0.035, pz / 58 - hh * 0.02, 3, 23); // rock banding

        // lush low meadow, drier tussock grass higher up
        var low = 1 - smoothstep(60, 150, hh);
        // alpine meadow greens: deep olive near the lake, sun-bleached tussock higher up
        var gr = [lerp(0.43, 0.235, low) + patch * 0.09 + fine * 0.045,
                  lerp(0.40, 0.305, low) + patch * 0.075 + fine * 0.035,
                  lerp(0.21, 0.115, low) + patch * 0.045 + fine * 0.02];
        // weathered alpine rock, banded by height
        var band = 0.86 + strata * 0.34;
        var rock = [(0.42 + fine * 0.08) * band, (0.40 + fine * 0.07) * band, (0.37 + fine * 0.06) * band];
        var scree = [0.52 + fine * 0.1, 0.50 + fine * 0.09, 0.47 + fine * 0.08];
        var snow = [0.93, 0.95, 0.985];
        var sand = [0.50, 0.46, 0.36];

        var r = gr[0], g = gr[1], bl = gr[2];

        // rock takes over on steep faces and above the alpine grass
        var rocky = clamp(smoothstep(0.6, 1.02, slope) * 0.94 + smoothstep(SNOW_LINE - 40, SNOW_LINE + 4, hh) * 0.92, 0, 1);
        // a band of scree just below the snow line
        var screeAmt = smoothstep(SNOW_LINE - 30, SNOW_LINE - 8, hh) * (1 - smoothstep(SNOW_LINE - 12, SNOW_LINE + 6, hh)) * 0.5;
        r = lerp(r, rock[0], rocky); g = lerp(g, rock[1], rocky); bl = lerp(bl, rock[2], rocky);
        r = lerp(r, scree[0], screeAmt); g = lerp(g, scree[1], screeAmt); bl = lerp(bl, scree[2], screeAmt);

        // snow settles above the snow line, less on steep faces, with a ragged edge
        var ragged = (patch - 0.5) * 26 + (fine - 0.5) * 12;
        var snowy = smoothstep(SNOW_LINE - 14, SNOW_LINE + 16, hh + ragged - slope * 62);
        r = lerp(r, snow[0], snowy); g = lerp(g, snow[1], snowy); bl = lerp(bl, snow[2], snowy);

        // pale shore where the land meets the lake
        var shore = 1 - smoothstep(0.3, 2.4, hh);
        r = lerp(r, sand[0], shore * 0.85); g = lerp(g, sand[1], shore * 0.85); bl = lerp(bl, sand[2], shore * 0.85);

        // ridge-and-gully shading, plus a little natural mottling
        var shade = ridgeLight * (0.93 + 0.14 * fine);
        r *= shade; g *= shade; bl *= shade;
        col[idx * 3] = r; col[idx * 3 + 1] = g; col[idx * 3 + 2] = bl;

        // splat weights for the photographic ground textures
        var wSnow = clamp(snowy, 0, 1);
        var wRock = clamp(rocky * 0.95 + screeAmt * 0.8, 0, 1) * (1 - wSnow);
        // forest floor in the wooded belt below the treeline, in noisy patches
        var belt = (1 - smoothstep(TREELINE - 46, TREELINE + 4, hh)) * (1 - smoothstep(0.6, 0.95, slope));
        var woods = belt * smoothstep(0.38, 0.64, patch + (fine - 0.5) * 0.25);
        var wForest = clamp(woods * 0.88, 0, 1) * (1 - wSnow) * (1 - wRock);
        var wGrass = Math.max(0, 1 - wSnow - wRock - wForest);
        var wsum = wGrass + wForest + wRock + wSnow || 1;
        mat[idx * 4] = wGrass / wsum;
        mat[idx * 4 + 1] = wForest / wsum;
        mat[idx * 4 + 2] = wRock / wsum;
        mat[idx * 4 + 3] = wSnow / wsum;
      }
    }

    // indices
    var idxArr = new Uint32Array(segX * segZ * 6);
    k = 0;
    for (j = 0; j < segZ; j++) {
      for (i = 0; i < segX; i++) {
        var a = j * nx + i, bb = a + 1, c = a + nx, d = c + 1;
        idxArr[k++] = a; idxArr[k++] = c; idxArr[k++] = bb;
        idxArr[k++] = bb; idxArr[k++] = c; idxArr[k++] = d;
      }
    }

    return { pos: pos, col: col, mat: mat, idx: idxArr, count: count, nx: nx, nz: nz, bounds: { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ } };
  };
})(typeof window !== "undefined" ? window : globalThis);
