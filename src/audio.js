export class BikeAudio {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.hubTimer = 0;
  }

  init() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.ctx.destination);

      // Shared white-noise buffer for wind & knobby tire surface rumble
      const bufSize = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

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

      this.started = true;
    } catch {
      this.started = false;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  playLandingThud(strength = 0.6) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.14);
    g.gain.setValueAtTime(0.45 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.17);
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

  update(dt, physics, biome) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const speedRatio = Math.min(1, physics.speed / 28.0);

    // Wind rises quadratically with speed
    this.windFilter.frequency.setTargetAtTime(260 + speedRatio * 980, now, 0.08);
    this.windGain.gain.setTargetAtTime(speedRatio * speedRatio * 0.55, now, 0.08);

    // Tire timbre varies by biome (snow crisp, asphalt tight hum, tunnel hollow resonance, roots crunchy)
    const targetFreq = biome.id === 0 ? 520 : biome.id === 1 ? 240 : biome.id === 2 ? 360 : 680;
    const targetGain = physics.grounded ? speedRatio * (biome.id === 3 ? 0.36 : 0.24) : 0.0;
    this.tireFilter.frequency.setTargetAtTime(targetFreq + speedRatio * 240, now, 0.06);
    this.tireGain.gain.setTargetAtTime(targetGain, now, 0.06);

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
