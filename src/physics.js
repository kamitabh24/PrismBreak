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
    this.speed = startT > 0 ? 16.0 : 8.5; // crisp rolling drop-in (~31 km/h at Glacier gate!)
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
    this.airPitch = 0;      // rad, + = nose up (player-controlled in the air)
    this.airWhip = 0;       // rad, stylish mid-air whip controlled by A/D in air
    this.maxAirWhip = 0;
    this.closeCallCd = 0;
    this.flowStreak = 0;
    this.flowScore = 0;
    this.flowMult = 1;
    this.flowTimer = 0;
    this.barspinTimer = 0;
    this.barspinDur = 0.46;
    this.barspinAngle = 0;
    this.barspinCount = 0;
    this.tabletop = 0;
    this.maxTabletop = 0;
    this.xup = 0;
    this.maxXup = 0;
    this.manual = 0;
    this.manualTime = 0;
    this.grade = 0;         // signed slope under the bike: + descending, - climbing
    this.climbMinSpeed = 0; // signed slope conserved for the HUD climb indicator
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
    this.airPitch = 0;
    this.airWhip = 0;
    this.maxAirWhip = 0;
    this.closeCallCd = 0;
    this.barspinTimer = 0;
    this.barspinAngle = 0;
    this.barspinCount = 0;
    this.tabletop = 0;
    this.maxTabletop = 0;
    this.xup = 0;
    this.maxXup = 0;
    this.manual = 0;
    this.manualTime = 0;
  }

  update(dt, input) {
    const events = { landed: false, airTime: 0, newBiome: null, finished: false, bounced: false, popped: false, perfect: false, launched: false, whipStomped: false, closeCall: false, trickStarted: null, tricksStomped: null, trickPoints: 0 };
    if (this.finished) return events;

    const sample = this.track.sampleAtS(this.s);
    const biome = this.track.getBiomeAt(sample.t);

    if (biome.id !== this.lastBiomeId) {
      this.lastBiomeId = biome.id;
      this.checkpointS = this.s;
      events.newBiome = biome;
    }

    // Gravity along the REAL spline slope (-tangent.y). Positive = descending,
    // negative = CLIMBING: climbs bleed speed, crests feed it.
    const slopeDown = -sample.tangent.y;
    const gravityAcc = 9.81 * slopeDown * 3.1;
    this.grade = slopeDown;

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
    if (this.tucking && this.grounded) {
      const lowSpeedTorque = Math.max(0, 1.0 - this.speed / 11.0) * 4.4;
      acc += 4.6 + lowSpeedTorque;
    }
    if (this.boosting) acc += 8.2;
    if (this.braking && this.grounded) acc -= 18.5 * biome.grip;

    // Biome-specific aero drag (Highway & Tunnel let you hit 92-100 km/h!)
    const aeroDrag = (this.tucking ? 0.72 : 1.0) * biome.drag * this.speed * this.speed * 0.125;
    acc -= aeroDrag;

    // Rolling resistance
    if (this.grounded) {
      acc -= 0.45 + (1.0 - biome.grip) * 0.9;
    }

    // On a climb never stall dead: under jogging pace the rider hops off and
    // runs the bike up the pinch instead of rolling backwards down the hill.
    const minClimbSpeed = (slopeDown < -0.005 && this.grounded && !input.brake) ? 2.6 : 0;
    this.climbMinSpeed = minClimbSpeed;
    this.speed = THREE.MathUtils.clamp(this.speed + acc * dt, minClimbSpeed, 29.5); // max ~106 km/h
    const speedKmh = this.speed * 3.6;
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;

    // Steering & lean (steerAxis lets touch swipes steer proportionally;
    // keyboard-only callers keep the plain -1 / 0 / +1 behaviour)
    const steerTarget = (typeof input.steerAxis === 'number')
      ? THREE.MathUtils.clamp(input.steerAxis, -1, 1)
      : (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const steerRate = this.grounded ? 7.5 : 2.8;
    this.steer = THREE.MathUtils.lerp(this.steer, steerTarget, Math.min(1, dt * steerRate));
    this.lean = THREE.MathUtils.lerp(this.lean, this.steer * Math.min(1, this.speed / 12), Math.min(1, dt * 6.5));

    // Lateral velocity (carving + centrifugal drift in curves!)
    const curveForce = -sample.curvature * this.speed * this.speed * 0.62;
    const moveFactor = THREE.MathUtils.clamp(this.speed / 3.8, 0.0, 1.0);
    const steerPower = (7.4 + this.speed * 0.34) * biome.grip * moveFactor;
    const targetVLat = this.steer * steerPower + curveForce * (1.15 - biome.grip * 0.35);
    this.vLat = THREE.MathUtils.lerp(this.vLat, targetVLat, Math.min(1, dt * (this.grounded ? 5.8 * biome.grip : 1.2)));

    // Advance along track
    this.s += this.speed * dt;
    this.u += this.vLat * dt;

    if (this.closeCallCd > 0) this.closeCallCd = Math.max(0, this.closeCallCd - dt);
    if (this.flowTimer > 0) {
      this.flowTimer = Math.max(0, this.flowTimer - dt);
      if (this.flowTimer <= 0) this.flowMult = 1;
    }
    if (this.grounded && this.speed > 18.0) this.flowScore += this.speed * dt * 0.65 * this.flowMult;

    // Keep rider safely inside walls / guardrails / forest banks with tactile bump feedback
    const maxU = sample.halfW + (biome.id === 2 ? 0.05 : 0.75);
    if (this.grounded && this.closeCallCd <= 0 && this.speed > 17.5 && Math.abs(this.u) > sample.halfW - 0.35 && Math.abs(this.u) < maxU - 0.05 && Math.abs(this.steer) > 0.35) {
      this.closeCallCd = 5.5;
      this.stamina = Math.min(1, this.stamina + 0.14);
      events.closeCall = true;
      this.flowMult = Math.min(5, this.flowMult + 1);
      this.flowTimer = 8.0;
      this.flowScore += 300 * this.flowMult;
    }
    if (Math.abs(this.u) > maxU) {
      const sign = Math.sign(this.u);
      this.u = sign * maxU;
      if (Math.sign(this.vLat) === sign) {
        this.vLat = -sign * Math.min(3.5, Math.abs(this.vLat) * 0.45);
        this.speed *= 0.84;
        this.shake = Math.min(1, this.shake + 0.55);
        events.bounced = true;
        this.flowMult = 1;
        this.flowTimer = 0;
    this.barspinTimer = 0;
    this.barspinDur = 0.46;
    this.barspinAngle = 0;
    this.barspinCount = 0;
    this.tabletop = 0;
    this.maxTabletop = 0;
    this.xup = 0;
    this.maxXup = 0;
    this.manual = 0;
    this.manualTime = 0;
      }
    }

    // Kicker ramp & vertical jump physics
    const kInfo = this.track.getKickerBump(this.s, this.u);
    const surfaceH = kInfo.height;

    if (this.grounded) {
      this.height = surfaceH;

      // ---- Crest launch: rollers and ridge tops ----------------------------
      // Over a convex crest the trail bends away under the wheels faster than
      // gravity can pull the bike down, so the bike flies. Same idea as a
      // kicker lip, except here the lip is the mountain's own profile.
      if (surfaceH <= 0.02 && this.speed > 10.0) {
        const look = 1.6 + this.speed * 0.16;
        const ahead = this.track.sampleAtS(this.s + look);
        const dropAway = (-ahead.tangent.y) - slopeDown;
        if (dropAway > 0.165) {
          this.vY = Math.max(this.vY, Math.min(8.5, this.speed * dropAway * 0.9));
          this.grounded = false;
          this.airTime = 0;
          this.airPitch = Math.min(0.30, 0.10 + this.speed * 0.007);
          events.popped = true;
          events.launched = true;
          this.flowTimer = Math.max(this.flowTimer, 6.0);
          this.flowScore += 200 * this.flowMult;
          this.maxAirWhip = 0; this.barspinCount = 0; this.maxTabletop = 0; this.maxXup = 0;
        }
      }

      // Launch automatically off kicker lips at speed, or manual bunny-hop (Space)
      if (this.grounded && kInfo.kicker && kInfo.slope > 0.04 && this.speed > 9.0) {
        this.vY = Math.max(this.vY, this.speed * kInfo.slope * 1.05);
      }
      if (this.grounded && input.hop) {
        this.vY = 5.4 + (kInfo.kicker ? 2.4 : 0);
        this.grounded = false;
        this.airTime = 0;
        this.airPitch = 0.26;   // ollie: front wheel pops up off the bars
        this.maxAirWhip = 0; this.barspinCount = 0; this.maxTabletop = 0; this.maxXup = 0;
        events.launched = true;
      } else if (this.grounded && kInfo.kicker && kInfo.progress > 0.86 && this.speed > 10.0) {
        // Bigger ramps pop harder (k.pop), so the canyon mega-ramp really sends it.
        const pop = kInfo.kicker.pop ?? 1.0;
        this.vY = Math.max(4.8, this.speed * (0.255 + kInfo.kicker.height * 0.030) * pop);
        this.grounded = false;
        this.airTime = 0;
        this.airPitch = Math.min(0.30, 0.14 + this.speed * 0.006);  // kicker lip pops the nose
        this.maxAirWhip = 0; this.barspinCount = 0; this.maxTabletop = 0; this.maxXup = 0;
        events.launched = true;
      }
    } else {
      this.airTime += dt;
      this.vY -= 16.5 * dt; // crisp snappy MTB gravity
      this.height += this.vY * dt;
      // Air control: W drops the nose, S brings the nose up (it also changes the
      // camera pitch in the cockpit, so you can level the bike for a landing).
      const pitchCmd = (input.brake ? 1 : 0) - (input.forward ? 1 : 0);
      this.airPitch = THREE.MathUtils.lerp(this.airPitch, pitchCmd * 0.42, Math.min(1, dt * 3.4));
      // Stylish MTB mid-air whip: carving A/D in the air kicks the bar & tail sideways
      const whipTarget = steerTarget * 0.52;
      this.airWhip = THREE.MathUtils.lerp(this.airWhip, whipTarget, Math.min(1, dt * 4.5));
      if (Math.abs(this.airWhip) > this.maxAirWhip) this.maxAirWhip = Math.abs(this.airWhip);

      // 360° BARSPIN: tap Space / HOP again while airborne
      if (input.hop && this.height > 0.25 && this.barspinTimer <= 0) {
        this.barspinTimer = this.barspinDur;
        this.barspinCount++;
        events.trickStarted = 'BARSPIN';
      }
      if (this.barspinTimer > 0) {
        this.barspinTimer = Math.max(0, this.barspinTimer - dt);
        const prog = 1.0 - (this.barspinTimer / this.barspinDur);
        const eased = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
        this.barspinAngle = eased * Math.PI * 2;
      } else {
        this.barspinAngle = 0;
      }

      // TABLETOP: hold Shift (PC) or BOOST (Mobile) while airborne
      const ttTarget = input.boost ? 1.0 : 0.0;
      if (ttTarget > 0.5 && this.tabletop < 0.15 && this.maxTabletop < 0.5) events.trickStarted = 'TABLETOP';
      this.tabletop = THREE.MathUtils.lerp(this.tabletop, ttTarget, Math.min(1, dt * 7.5));
      if (this.tabletop > this.maxTabletop) this.maxTabletop = this.tabletop;

      // X-UP 180°: hold E (PC) or TUCK (Mobile) while airborne
      const xupTarget = input.trick ? 1.0 : 0.0;
      if (xupTarget > 0.5 && this.xup < 0.15 && this.maxXup < 0.5) events.trickStarted = 'X-UP';
      this.xup = THREE.MathUtils.lerp(this.xup, xupTarget, Math.min(1, dt * 8.5));
      if (this.xup > this.maxXup) this.maxXup = this.xup;

      this.manual = THREE.MathUtils.lerp(this.manual, 0, Math.min(1, dt * 10));
      if (this.height <= surfaceH) {
        this.height = surfaceH;
        this.grounded = true;
        // Landing on the backside of a roller / steep downslope is smooth;
        // casing a flat or an upslope hits hard and scrubs speed.
        const landSlope = -this.track.sampleAtS(this.s).tangent.y; // + downslope
        const clean = THREE.MathUtils.clamp(landSlope / 0.24, 0, 1);
        const impact = Math.min(1.0, Math.abs(this.vY) / 11.0);
        this.landingDip = Math.min(1.0, impact * (1.0 - clean * 0.5));
        this.shake = Math.min(1.0, this.shake + this.landingDip * 0.55);
        if (this.airTime > 0.35) {
          events.landed = true;
          events.airTime = this.airTime;
          events.perfect = clean > 0.55 && impact > 0.28;
          this.lastAirTime = this.airTime;
          if (this.airTime > this.maxAirTime) this.maxAirTime = this.airTime;
          // Stomping a jump recharges the sprint a little; a clean, long air is
          // worth the most.
          const tricks = [];
          let baseTrickPts = 0;
          if (this.barspinCount > 0) {
            tricks.push(this.barspinCount > 1 ? `${this.barspinCount}x BARSPIN` : 'BARSPIN');
            baseTrickPts += 900 * this.barspinCount;
          }
          if (this.maxTabletop > 0.52) {
            tricks.push('TABLETOP');
            baseTrickPts += 850;
          }
          if (this.maxXup > 0.52) {
            tricks.push('X-UP');
            baseTrickPts += 750;
          }
          const whipped = this.maxAirWhip > 0.30 && this.airTime > 0.55;
          if (whipped) {
            events.whipStomped = true;
            tricks.push('MOTO WHIP');
            baseTrickPts += 600;
          }

          this.flowStreak = events.perfect ? this.flowStreak + 1 : 0;
          if (tricks.length > 0) {
            const comboBonus = tricks.length > 1 ? (1 + (tricks.length - 1) * 0.55) : 1.0;
            this.flowMult = Math.min(5, this.flowMult + tricks.length);
            this.flowTimer = 10.0;
            const pts = Math.round(baseTrickPts * comboBonus * this.flowMult);
            this.flowScore += pts;
            events.tricksStomped = tricks;
            events.trickPoints = pts;
          } else if (events.perfect) {
            this.flowMult = Math.min(5, this.flowMult + 1);
            this.flowTimer = 9.0;
            this.flowScore += (this.airTime >= 1.15 ? 550 : 320) * this.flowMult;
          }
          this.stamina = Math.min(1, this.stamina + 0.08 + this.airTime * (events.perfect ? 0.24 : 0.12) + tricks.length * 0.18);
          this.barspinTimer = 0; this.barspinAngle = 0; this.barspinCount = 0;
          this.maxTabletop = 0; this.maxXup = 0;
          // Casing penalty: hard hits on flat / uphill ground scrub speed.
          const caseLoss = THREE.MathUtils.clamp((impact - 0.25) * 0.32, 0, 0.16) * (1.0 - clean * 0.85);
          this.speed *= (1.0 - caseLoss);
        }
        this.vY = 0;
      }
    }

    // On the ground the bike settles back to neutral pitch
    if (this.grounded) {
      this.airPitch = THREE.MathUtils.lerp(this.airPitch, 0, Math.min(1, dt * 10));
      this.airWhip = THREE.MathUtils.lerp(this.airWhip, 0, Math.min(1, dt * 12));
      this.tabletop = THREE.MathUtils.lerp(this.tabletop, 0, Math.min(1, dt * 14));
      this.xup = THREE.MathUtils.lerp(this.xup, 0, Math.min(1, dt * 14));
      this.barspinTimer = 0;
      this.barspinAngle = 0;

      // Ground WHEELIE / MANUAL: hold E while rolling > 20 km/h
      const wantManual = !!input.trick && !this.braking && this.speed > 5.5;
      this.manual = THREE.MathUtils.lerp(this.manual, wantManual ? 1.0 : 0.0, Math.min(1, dt * 6.5));
      if (this.manual > 0.55) {
        this.manualTime += dt;
        this.flowTimer = Math.max(this.flowTimer, 4.0);
        this.flowScore += dt * 165 * this.flowMult;
        this.stamina = Math.min(1, this.stamina + dt * 0.06);
      } else {
        this.manualTime = 0;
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
