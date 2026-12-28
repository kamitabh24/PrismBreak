/*
 * Ridge Runner - sound. Everything is synthesised with WebAudio: a two
 * oscillator engine that rises with speed, wind and tyre noise, and a few
 * UI beeps. Silent and harmless when audio is unavailable or locked.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});

  var ctx = null, master = null, ready = false;
  var osc1 = null, osc2 = null, engFilter = null, engGain = null;
  var windGain = null, skidGain = null, noiseBuf = null;

  function build() {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);

    // engine: saw + square through a low pass
    engFilter = ctx.createBiquadFilter();
    engFilter.type = "lowpass";
    engFilter.frequency.value = 420;
    engFilter.Q.value = 1.4;
    engGain = ctx.createGain();
    engGain.gain.value = 0;
    osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 55;
    osc2 = ctx.createOscillator();
    osc2.type = "square";
    osc2.frequency.value = 27.5;
    osc1.connect(engFilter);
    osc2.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(master);
    osc1.start();
    osc2.start();

    // noise source shared by the wind and the skid
    var len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    function noiseLayer(type, freq, q) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      var g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start();
      return g;
    }
    windGain = noiseLayer("lowpass", 1400, 0.4);
    skidGain = noiseLayer("bandpass", 2400, 5.0);
    ready = true;
    return true;
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (!ready) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  AR.Audio = {
    /** Call from a user gesture (button click / keydown). */
    unlock: function () {
      if (!ctx) {
        if (!build()) return;
      }
      if (ctx.state === "suspended") ctx.resume();
    },
    /** Per-frame engine update. speed01 0..1, slip01 0..1, on: engine audible. */
    engine: function (speed01, throttle, slip01, on) {
      if (!ready) return;
      var t = ctx.currentTime;
      var s = Math.max(0, Math.min(1, speed01));
      var freq = 46 + s * 210 + throttle * 16;
      osc1.frequency.setTargetAtTime(freq, t, 0.06);
      osc2.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
      engFilter.frequency.setTargetAtTime(300 + s * 2300 + throttle * 500, t, 0.08);
      engGain.gain.setTargetAtTime(on ? 0.028 + throttle * 0.05 + s * 0.03 : 0, t, 0.08);
      windGain.gain.setTargetAtTime(on ? s * s * 0.075 : 0, t, 0.12);
      skidGain.gain.setTargetAtTime(on ? Math.min(1, slip01) * 0.09 : 0, t, 0.05);
    },
    silence: function () {
      if (!ready) return;
      var t = ctx.currentTime;
      engGain.gain.setTargetAtTime(0, t, 0.05);
      windGain.gain.setTargetAtTime(0, t, 0.05);
      skidGain.gain.setTargetAtTime(0, t, 0.05);
    },
    beep: function (freq, dur, vol) {
      tone(freq || 660, dur || 0.12, "triangle", vol || 0.16);
    },
    thud: function () {
      tone(150, 0.16, "square", 0.12, 60);
    },
    lap: function () {
      tone(880, 0.12, "triangle", 0.16);
      setTimeout(function () { tone(1320, 0.2, "triangle", 0.14); }, 110);
    },
    fanfare: function () {
      tone(660, 0.14, "triangle", 0.16);
      setTimeout(function () { tone(880, 0.14, "triangle", 0.16); }, 130);
      setTimeout(function () { tone(1320, 0.34, "triangle", 0.18); }, 260);
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
