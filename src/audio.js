export class BikeAudio {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.hubTimer = 0;
    this.prevLampProx = 0;
    this.lampWhooshCd = 0;
  }

  init() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.ctx.destination);

      // Shared white-noise buffer for wind, knobby tire rumble & hydraulic disc brakes
      const bufSize = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // 1) Rushing Alpine Wind
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 380;
      this.windFilter.Q.value = 1.4;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.0;
      windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
      windSrc.start();

      // 2) Knobby MTB Tire Rolling Surface Sound
      const tireSrc = this.ctx.createBufferSource();
      tireSrc.buffer = buf;
      tireSrc.loop = true;
      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'lowpass';
      this.tireFilter.frequency.value = 320;
      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0.0;
      tireSrc.connect(this.tireFilter).connect(this.tireGain).connect(this.master);
      tireSrc.start();

      // 3) Hydraulic Disc Brake Pad Hiss & Metallic Rotor Bite
      const brakeSrc = this.ctx.createBufferSource();
      brakeSrc.buffer = buf;
      brakeSrc.loop = true;
      this.brakeFilter = this.ctx.createBiquadFilter();
      this.brakeFilter.type = 'bandpass';
      this.brakeFilter.frequency.value = 2650;
      this.brakeFilter.Q.value = 4.2;
      this.brakeGain = this.ctx.createGain();
      this.brakeGain.gain.value = 0.0;
      brakeSrc.connect(this.brakeFilter).connect(this.brakeGain).connect(this.master);
      brakeSrc.start();

      // 4) Tunnel Hollow Low-Mid Acoustic Resonance
      const tunSrc = this.ctx.createBufferSource();
      tunSrc.buffer = buf;
      tunSrc.loop = true;
      this.tunFilter = this.ctx.createBiquadFilter();
      this.tunFilter.type = 'bandpass';
      this.tunFilter.frequency.value = 155;
      this.tunFilter.Q.value = 3.2;
      this.tunGain = this.ctx.createGain();
      this.tunGain.gain.value = 0.0;
      tunSrc.connect(this.tunFilter).connect(this.tunGain).connect(this.master);
      tunSrc.start();

      // 5) Ambient Mountain Rainfall & Wet Tire Water-Spray Hiss
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1850;
      this.rainFilter.Q.value = 0.65;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0.0;
      rainSrc.connect(this.rainFilter).connect(this.rainGain).connect(this.master);
      rainSrc.start();

      this.started = true;
    } catch {
      this.started = false;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    if (this.started && this.master) {
      this.master.gain.setTargetAtTime(0.28, this.ctx.currentTime, 0.06);
    }
  }

  setMuted(muted) {
    if (!this.started || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0.0 : 0.28, this.ctx.currentTime, 0.08);
  }

  playLandingThud(strength = 0.6) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.15);
    g.gain.setValueAtTime(0.48 * Math.min(1, strength), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Crisp pneumatic Fox suspension rebound & tire pop on hop / kicker launch */
  playLaunchPop(strength = 0.7) {
    if (!this.started || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1250, now);
    flt.frequency.exponentialRampToValueAtTime(420, now + 0.12);
    flt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    src.connect(flt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.14);
  }

  /** Guardrail / rock bank bump thump */
  playBounce() {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Crisp adrenaline air whoosh (close call, arch pass, or stomped whip) */
  playWhoosh(pitch = 620) {
    if (!this.started || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(pitch * 1.4, now);
    flt.frequency.exponentialRampToValueAtTime(pitch * 0.45, now + 0.24);
    flt.Q.value = 2.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.20, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(flt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.28);
  }

  _playHubClick(vol) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1850, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.012);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.015);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.016);
  }

  update(dt, physics, biome, tunnelWeight = 0, lampProximity = 0, rainIntensity = 0) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const speedRatio = Math.min(1, physics.speed / 28.0);

    // Wind rises quadratically with speed (+ subtle boost surge)
    const boostAdd = physics.boosting ? 0.14 : 0;
    this.windFilter.frequency.setTargetAtTime(260 + speedRatio * 1020 + (physics.boosting ? 180 : 0), now, 0.08);
    this.windGain.gain.setTargetAtTime(speedRatio * speedRatio * 0.56 + boostAdd, now, 0.08);

    // Tire timbre varies by biome (snow crisp, asphalt tight hum, tunnel hollow resonance, roots crunchy)
    const carveAdd = physics.grounded ? Math.abs(physics.steer) * speedRatio * 0.10 : 0;
    const targetFreq = biome.id === 0 ? 520 : biome.id === 1 ? 240 : biome.id === 2 ? 360 : 680;
    const targetGain = physics.grounded ? speedRatio * (biome.id === 3 ? 0.36 : 0.24) + carveAdd : 0.0;
    this.tireFilter.frequency.setTargetAtTime(targetFreq + speedRatio * 240, now, 0.06);
    this.tireGain.gain.setTargetAtTime(targetGain, now, 0.06);

    // Hydraulic disc brake rotor bite when squeezing brake at speed
    const brakeActive = physics.braking && physics.grounded && physics.speed > 4.0;
    const brakeGain = brakeActive ? Math.min(0.20, 0.06 + speedRatio * 0.14) : 0.0;
    this.brakeFilter.frequency.setTargetAtTime(2200 + speedRatio * 1400, now, 0.05);
    this.brakeGain.gain.setTargetAtTime(brakeGain, now, 0.05);

    // Tunnel deep acoustic cavern resonance + Doppler whoom past each overhead lamp
    this.tunGain.gain.setTargetAtTime(tunnelWeight * speedRatio * 0.34, now, 0.08);
    this.tunFilter.frequency.setTargetAtTime(130 + speedRatio * 95 + lampProximity * 55, now, 0.06);
    if (this.lampWhooshCd > 0) this.lampWhooshCd -= dt;
    if (tunnelWeight > 0.5 && physics.speed > 14 && lampProximity > 0.72 && this.prevLampProx <= 0.72 && this.lampWhooshCd <= 0) {
      this.playWhoosh(420);
      this.lampWhooshCd = 0.55;
    }
    this.prevLampProx = lampProximity;

    if (this.rainGain) {
      const outdoorRain = rainIntensity * (1.0 - tunnelWeight * 0.88);
      const wetSpray = physics.grounded ? speedRatio * outdoorRain * 0.16 : 0;
      this.rainFilter.frequency.setTargetAtTime(1450 + speedRatio * 1200, now, 0.1);
      this.rainGain.gain.setTargetAtTime(outdoorRain * 0.18 + wetSpray, now, 0.12);
    }

    // Iconic MTB freehub ratchet buzzing when coasting (not pedaling/tucking hard)
    if (!physics.tucking && physics.speed > 5.0) {
      const clicksPerSec = 10 + speedRatio * 26;
      this.hubTimer += dt * clicksPerSec;
      if (this.hubTimer >= 1.0) {
        this.hubTimer -= 1.0;
        this._playHubClick(0.055 * (0.5 + speedRatio * 0.5));
      }
    }
  }
}
