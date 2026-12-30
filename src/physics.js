import * as THREE from 'three';

export class BikePhysics {
  constructor(track) {
    this.track = track;
    this.reset(0.0);
  }

  reset(startT = 0.0) {
    this.s = startT * this.track.totalLength;
    this.u = 0;          // lateral offset from centerline (m)
    this.vLat = 0;       // lateral velocity (m/s)
    this.speed = startT > 0 ? 15.0 : 4.0; // m/s forward
    this.height = 0;     // height above trail surface (m)
    this.vY = 0;         // vertical velocity (m/s)
    this.grounded = true;
    this.airTime = 0;
    this.lastAirTime = 0;
    this.maxAirTime = 0;
    this.topSpeedKmh = 0;
    this.stamina = 1.0;
    this.steer = 0;
    this.lean = 0;
    this.landingDip = 0;
    this.shake = 0;
    this.crashedTimer = 0;
    this.tucking = false;
    this.boosting = false;
    this.braking = false;
    this.finished = false;
    this.lastBiomeId = this.track.getBiomeAt(startT).id;
    this.checkpointS = this.s;
  }

  respawnAtCheckpoint() {
    this.s = Math.max(0, this.checkpointS);
    this.u = 0;
    this.vLat = 0;
    this.speed = 11.0;
    this.height = 0;
    this.vY = 0;
    this.grounded = true;
    this.crashedTimer = 0;
    this.shake = 0.2;
  }

  update(dt, input) {
    const events = { landed: false, airTime: 0, newBiome: null, finished: false, bounced: false };
    if (this.finished) return events;

    const sample = this.track.sampleAtS(this.s);
    const biome = this.track.getBiomeAt(sample.t);

    if (biome.id !== this.lastBiomeId) {
      this.lastBiomeId = biome.id;
      this.checkpointS = this.s;
      events.newBiome = biome;
    }

    // Downhill gravity acceleration along actual spline slope (-tangent.y)
    const slopeDown = Math.max(0.02, -sample.tangent.y);
    const gravityAcc = 9.81 * slopeDown * 3.1;

    this.tucking = !!input.forward;
    this.braking = !!input.brake;
    this.boosting = !!input.boost && this.stamina > 0.08 && this.grounded;

    // Stamina management
    if (this.boosting) {
      this.stamina = Math.max(0, this.stamina - dt * 0.34);
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.16);
    }

    // Forward acceleration & aero drag
    let acc = gravityAcc;
    if (this.tucking && this.grounded) acc += 4.6;
    if (this.boosting) acc += 8.2;
    if (this.braking && this.grounded) acc -= 18.5 * biome.grip;

    // Biome-specific aero drag (Highway & Tunnel let you hit 92-100 km/h!)
    const aeroDrag = (this.tucking ? 0.72 : 1.0) * biome.drag * this.speed * this.speed * 0.125;
    acc -= aeroDrag;

    // Rolling resistance
    if (this.grounded) {
      acc -= 0.45 + (1.0 - biome.grip) * 0.9;
    }

    this.speed = THREE.MathUtils.clamp(this.speed + acc * dt, 0, 29.5); // max ~106 km/h
    const speedKmh = this.speed * 3.6;
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;

    // Steering & lean
    const steerTarget = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const steerRate = this.grounded ? 7.5 : 2.8;
    this.steer = THREE.MathUtils.lerp(this.steer, steerTarget, Math.min(1, dt * steerRate));
    this.lean = THREE.MathUtils.lerp(this.lean, this.steer * Math.min(1, this.speed / 12), Math.min(1, dt * 6.5));

    // Lateral velocity (carving + centrifugal drift in curves!)
    const curveForce = -sample.curvature * this.speed * this.speed * 0.62;
    const steerPower = (7.2 + this.speed * 0.32) * biome.grip;
    const targetVLat = this.steer * steerPower + curveForce * (1.15 - biome.grip * 0.35);
    this.vLat = THREE.MathUtils.lerp(this.vLat, targetVLat, Math.min(1, dt * (this.grounded ? 5.8 * biome.grip : 1.2)));

    // Advance along track
    this.s += this.speed * dt;
    this.u += this.vLat * dt;

    // Keep rider safely inside walls / guardrails / forest banks with tactile bump feedback
    const maxU = sample.halfW + (biome.id === 2 ? 0.05 : 0.75);
    if (Math.abs(this.u) > maxU) {
      const sign = Math.sign(this.u);
      this.u = sign * maxU;
      if (Math.sign(this.vLat) === sign) {
        this.vLat = -sign * Math.min(3.5, Math.abs(this.vLat) * 0.45);
        this.speed *= 0.84;
        this.shake = Math.min(1, this.shake + 0.55);
        events.bounced = true;
      }
    }

    // Kicker ramp & vertical jump physics
    const kInfo = this.track.getKickerBump(this.s, this.u);
    const surfaceH = kInfo.height;

    if (this.grounded) {
      this.height = surfaceH;
      // Launch automatically off kicker lips at speed, or manual bunny-hop (Space)
      if (kInfo.kicker && kInfo.slope > 0.04 && this.speed > 9.0) {
        this.vY = Math.max(this.vY, this.speed * kInfo.slope * 1.05);
      }
      if (input.hop) {
        this.vY = 5.4 + (kInfo.kicker ? 2.4 : 0);
        this.grounded = false;
        this.airTime = 0;
      } else if (kInfo.kicker && this.s - kInfo.kicker.t * this.track.totalLength > kInfo.kicker.len * 0.86 && this.speed > 10.0) {
        this.vY = Math.max(4.8, this.speed * 0.28);
        this.grounded = false;
        this.airTime = 0;
      }
    } else {
      this.airTime += dt;
      this.vY -= 16.5 * dt; // crisp snappy MTB gravity
      this.height += this.vY * dt;
      if (this.height <= surfaceH) {
        this.height = surfaceH;
        this.grounded = true;
        this.landingDip = Math.min(1.0, Math.abs(this.vY) / 11.0);
        this.shake = Math.min(1.0, this.shake + this.landingDip * 0.55);
        if (this.airTime > 0.35) {
          events.landed = true;
          events.airTime = this.airTime;
          this.lastAirTime = this.airTime;
          if (this.airTime > this.maxAirTime) this.maxAirTime = this.airTime;
        }
        this.vY = 0;
      }
    }

    // Decay landing dip & impact shake
    this.landingDip = Math.max(0, this.landingDip - dt * 3.8);
    this.shake = Math.max(0, this.shake - dt * 3.2);

    // Finish line check
    if (this.s >= this.track.totalLength * 0.992) {
      this.finished = true;
      events.finished = true;
    }

    return events;
  }

  getWorldPosition() {
    const sample = this.track.sampleAtS(this.s);
    const p = this.track.getWorldPoint(sample, this.u);
    p.y += this.height;
    return { pos: p, sample };
  }
}
