/*
 * Ridge Runner - the race line.
 *
 * A closed Catmull-Rom loop resampled to uniform arc length, so position(s),
 * tangent(s) and the nearest-point projection are O(1). The course builder
 * (THREE) and the Node tests use the same class.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var clamp = AR.clamp, mod = AR.mod;

  /** Catmull-Rom on a closed loop, written into out[0], out[1]. */
  function crClosed(ctrl, seg, t, out) {
    var n = ctrl.length;
    var p0 = ctrl[mod(seg - 1, n)];
    var p1 = ctrl[mod(seg, n)];
    var p2 = ctrl[mod(seg + 1, n)];
    var p3 = ctrl[mod(seg + 2, n)];
    var t2 = t * t, t3 = t2 * t;
    out[0] =
      0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
    out[1] =
      0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
    return out;
  }
  AR.crClosed = crClosed;

  /**
   * @param {number[][]} ctrl  closed loop of [x, z] control points
   * @param {object} [opts]   samplesPerSeg, resample
   */
  function RacePath(ctrl, opts) {
    opts = opts || {};
    var samplesPerSeg = opts.samplesPerSeg || 24;
    var resample = opts.resample || 1400;
    var n = ctrl.length;

    // 1. dense raw samples from the closed spline
    var rawN = n * samplesPerSeg;
    var rx = new Float64Array(rawN);
    var rz = new Float64Array(rawN);
    var out = [0, 0];
    for (var i = 0; i < rawN; i++) {
      crClosed(ctrl, Math.floor(i / samplesPerSeg), (i % samplesPerSeg) / samplesPerSeg, out);
      rx[i] = out[0];
      rz[i] = out[1];
    }

    // 2. cumulative length of the raw samples
    var cum = new Float64Array(rawN + 1);
    for (i = 0; i < rawN; i++) {
      var j = (i + 1) % rawN;
      cum[i + 1] = cum[i] + Math.hypot(rx[j] - rx[i], rz[j] - rz[i]);
    }
    var total = cum[rawN];

    // 3. resample to uniform arc length
    var x = new Float64Array(resample);
    var z = new Float64Array(resample);
    var r = 0;
    for (i = 0; i < resample; i++) {
      var target = (i / resample) * total;
      while (r < rawN - 1 && cum[r + 1] < target) r++;
      var span = cum[r + 1] - cum[r] || 1;
      var f = clamp((target - cum[r]) / span, 0, 1);
      var jj = (r + 1) % rawN;
      x[i] = rx[r] + (rx[jj] - rx[r]) * f;
      z[i] = rz[r] + (rz[jj] - rz[r]) * f;
    }

    this.count = resample;
    this.length = total;
    this.ds = total / resample;
    this.x = x;
    this.z = z;

    // tangent + left normal per sample
    this.tx = new Float64Array(resample);
    this.tz = new Float64Array(resample);
    this.nx = new Float64Array(resample);
    this.nz = new Float64Array(resample);
    for (i = 0; i < resample; i++) {
      var a = (i - 1 + resample) % resample;
      var b = (i + 1) % resample;
      var dx = x[b] - x[a];
      var dz = z[b] - z[a];
      var len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      this.tx[i] = dx;
      this.tz[i] = dz;
      // left normal of (dx, dz) in the XZ plane
      this.nx[i] = dz;
      this.nz[i] = -dx;
    }

    // curvature radius per sample, used for signs and the AI driver
    this.curve = new Float64Array(resample);
    for (i = 0; i < resample; i++) {
      var ia = (i - 3 + resample) % resample;
      var ib = (i + 3) % resample;
      var turn = Math.acos(clamp(this.tx[ia] * this.tx[ib] + this.tz[ia] * this.tz[ib], -1, 1));
      this.curve[i] = turn / (6 * this.ds); // radians per metre
    }
    /** signed curvature, positive = turning left */
    this.signedCurve = new Float64Array(resample);
    for (i = 0; i < resample; i++) {
      var ip = (i + 6) % resample, im = (i - 6 + resample) % resample;
      var cross = this.tx[im] * this.tz[ip] - this.tz[im] * this.tx[ip];
      this.signedCurve[i] = -Math.asin(clamp(cross, -1, 1)) / (12 * this.ds);
    }

    // bounding box, used by the minimap and the terrain grid
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (i = 0; i < resample; i++) {
      if (x[i] < minX) minX = x[i];
      if (x[i] > maxX) maxX = x[i];
      if (z[i] < minZ) minZ = z[i];
      if (z[i] > maxZ) maxZ = z[i];
    }
    this.bounds = { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
  }
  AR.RacePath = RacePath;

  var tmpP = { x: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0, i: 0 };

  /** Point on the centre line at arc length s (wraps). Reuses `out`. */
  RacePath.prototype.pointAt = function (s, out) {
    var n = this.count;
    var u = mod(s, this.length) / this.ds;
    var i = Math.floor(u) % n;
    var j = (i + 1) % n;
    var f = u - Math.floor(u);
    var o = out || tmpP;
    o.x = this.x[i] + (this.x[j] - this.x[i]) * f;
    o.z = this.z[i] + (this.z[j] - this.z[i]) * f;
    var tx = this.tx[i] + (this.tx[j] - this.tx[i]) * f;
    var tz = this.tz[i] + (this.tz[j] - this.tz[i]) * f;
    var len = Math.hypot(tx, tz) || 1;
    o.tx = tx / len;
    o.tz = tz / len;
    o.nx = o.tz;
    o.nz = -o.tx;
    o.i = i;
    return o;
  };

  /** World position at arc length s with a lateral offset (+ is left of the line). */
  RacePath.prototype.at = function (s, lateral, out) {
    var p = this.pointAt(s, tmpP);
    var o = out || { x: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0 };
    o.x = p.x + p.nx * lateral;
    o.z = p.z + p.nz * lateral;
    o.tx = p.tx;
    o.tz = p.tz;
    o.nx = p.nx;
    o.nz = p.nz;
    return o;
  };

  /**
   * Nearest point on the centre line to (px, pz).
   * `hint` is the previous sample index; a local window around it keeps the
   * cost at a handful of samples per frame. Pass hint < 0 for a full scan.
   */
  RacePath.prototype.project = function (px, pz, hint, win) {
    var n = this.count;
    var best = -1;
    var bestD = Infinity;
    var w = win || 26;
    if (hint < 0) {
      for (var i = 0; i < n; i++) {
        var dx0 = this.x[i] - px, dz0 = this.z[i] - pz;
        var d0 = dx0 * dx0 + dz0 * dz0;
        if (d0 < bestD) { bestD = d0; best = i; }
      }
    } else {
      for (var k = -w; k <= w; k++) {
        var ii = mod(hint + k, n);
        var dx = this.x[ii] - px, dz = this.z[ii] - pz;
        var d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = ii; }
      }
    }
    var cx = this.x[best], cz = this.z[best];
    var tx = this.tx[best], tz = this.tz[best];
    var along = clamp((px - cx) * tx + (pz - cz) * tz, -this.ds, this.ds);
    var lateral = (px - cx) * this.nx[best] + (pz - cz) * this.nz[best];
    return {
      i: best,
      s: mod(best * this.ds + along, this.length),
      lateral: lateral,
      tx: tx, tz: tz,
      nx: this.nx[best], nz: this.nz[best],
      dist: Math.sqrt(bestD),
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
