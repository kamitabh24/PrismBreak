/*
 * Ridge Runner - shared helpers and noise. Classic script: attaches to window.AR.
 * No DOM and no THREE here, so the same file loads in Node for tests.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});

  var TAU = Math.PI * 2;
  AR.TAU = TAU;

  AR.clamp = function (v, a, b) {
    return v < a ? a : v > b ? b : v;
  };
  AR.lerp = function (a, b, t) {
    return a + (b - a) * t;
  };
  AR.mod = function (v, m) {
    return ((v % m) + m) % m;
  };
  /** Shortest signed angle from a to b, in -PI..PI. */
  AR.angDelta = function (a, b) {
    return AR.mod(b - a + Math.PI, TAU) - Math.PI;
  };
  /** 0 before edge0, 1 after edge1, smooth in between. */
  AR.smoothstep = function (e0, e1, x) {
    var t = AR.clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  /** Small deterministic PRNG so every run builds the same mountain. */
  AR.mulberry32 = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  AR.ordinal = function (n) {
    var s = ["th", "st", "nd", "rd"];
    var v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };

  AR.formatTime = function (sec) {
    if (!isFinite(sec)) return "0:00.0";
    var s = Math.max(0, sec);
    var m = Math.floor(s / 60);
    var r = s - m * 60;
    var whole = Math.floor(r);
    var tenth = Math.floor((r - whole) * 10);
    return m + ":" + String(whole).padStart(2, "0") + "." + tenth;
  };

  AR.readStore = function (key, fallback) {
    try {
      var raw = root.localStorage.getItem("rr:" + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  };

  AR.writeStore = function (key, value) {
    try {
      root.localStorage.setItem("rr:" + key, JSON.stringify(value));
    } catch (err) {
      /* private mode, ignore */
    }
  };

  /* ------------------------------ noise ------------------------------ */

  function hash2(ix, iz, seed) {
    var h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  AR.hash2 = hash2;

  /** Smooth value noise in 0..1. */
  AR.noise2 = function (x, z, seed) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    var ux = fx * fx * (3 - 2 * fx);
    var uz = fz * fz * (3 - 2 * fz);
    var a = hash2(ix, iz, seed);
    var b = hash2(ix + 1, iz, seed);
    var c = hash2(ix, iz + 1, seed);
    var d = hash2(ix + 1, iz + 1, seed);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };

  /** Fractal value noise in 0..1. */
  AR.fbm2 = function (x, z, octaves, seed) {
    var sum = 0, amp = 0.5, norm = 0;
    for (var i = 0; i < octaves; i++) {
      sum += AR.noise2(x, z, seed + i * 17) * amp;
      norm += amp;
      x *= 2.03;
      z *= 2.03;
      amp *= 0.5;
    }
    return sum / norm;
  };

  /** Ridged noise in 0..1, sharp mountain crests. */
  AR.ridge2 = function (x, z, octaves, seed) {
    var sum = 0, amp = 0.5, norm = 0;
    for (var i = 0; i < octaves; i++) {
      var n = 1 - Math.abs(AR.noise2(x, z, seed + i * 31) * 2 - 1);
      sum += n * n * amp;
      norm += amp;
      x *= 2.07;
      z *= 2.07;
      amp *= 0.5;
    }
    return sum / norm;
  };
})(typeof window !== "undefined" ? window : globalThis);
