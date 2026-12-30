import * as THREE from 'three';

export class GoProCockpit {
  constructor(camera) {
    this.camera = camera;
    this.wrapEl = document.getElementById('cockpit-wrap');
    this.imgEl  = document.getElementById('cockpit-img');
    this.tunnelOverlayEl = document.getElementById('tunnel-glow-overlay');
    this.time = 0;
    this.smoothFov = 82;
    this.smoothRoll = 0;
    this.smoothPitch = 0;
  }

  update(dt, physics, worldPos, sample, biome, tunnelWeight, lampProximity) {
    this.time += dt;
    const speedRatio = THREE.MathUtils.clamp(physics.speed / 28.0, 0, 1);

    // Dynamic GoPro wide-angle FOV (82° -> 99° at top speed)
    const targetFov = 82 + speedRatio * 15 + (physics.boosting ? 2.5 : 0) + (physics.tucking ? 1.5 : 0);
    this.smoothFov = THREE.MathUtils.lerp(this.smoothFov, targetFov, Math.min(1, dt * 6.0));
    if (Math.abs(this.camera.fov - this.smoothFov) > 0.02) {
      this.camera.fov = this.smoothFov;
      this.camera.updateProjectionMatrix();
    }

    // Authentic trail chatter on snow & roots
    const chatterAmp = physics.grounded ? biome.chatter * speedRatio * 0.042 : 0;
    const vibY = (Math.sin(this.time * 43.0) * 0.6 + Math.cos(this.time * 71.0) * 0.4) * chatterAmp
               + (Math.random() - 0.5) * physics.shake * 0.14;
    const vibX = Math.sin(this.time * 31.0) * chatterAmp * 0.55
               + (Math.random() - 0.5) * physics.shake * 0.12;

    // Eye height dips slightly when aero-tucking or landing compression
    const eyeHeight = 1.46 - (physics.tucking ? 0.15 : 0) - physics.landingDip * 0.22;

    this.camera.position.set(
      worldPos.x + sample.right.x * vibX,
      worldPos.y + eyeHeight + vibY,
      worldPos.z + sample.right.z * vibX
    );

    // Look ahead along the downhill spline + subtle steering look-into-corner
    const lookAhead = sample.pos.clone()
      .addScaledVector(sample.tangent, 24.0)
      .addScaledVector(sample.right, physics.u * 0.85 + physics.steer * 2.2);
    lookAhead.y = worldPos.y + eyeHeight + sample.tangent.y * 24.0 - (physics.braking ? 0.65 : 0) + (physics.grounded ? 0 : physics.vY * 0.18);

    this.camera.lookAt(lookAhead);

    // Banking roll into corners (±14° smooth action-cam tilt)
    const targetRoll = -physics.lean * 0.23;
    this.smoothRoll = THREE.MathUtils.lerp(this.smoothRoll, targetRoll, Math.min(1, dt * 7.0));
    this.camera.rotateZ(this.smoothRoll);

    // Animate First-Person Handlebar Overlay (steers, bounces, lifts on jumps, compresses on landing!)
    if (this.wrapEl) {
      const barTx = -physics.steer * 22 + vibX * 85;
      const barTy = physics.landingDip * 36
                  - (physics.grounded ? 0 : Math.min(28, physics.height * 7.5))
                  + (physics.tucking ? 16 : 0)
                  + vibY * 140
                  + Math.sin(this.time * (8 + speedRatio * 10)) * (physics.tucking ? 4.5 : 1.5);
      const barRot = physics.steer * 4.2 - physics.lean * 2.5;
      const barScale = 1.0 + (physics.tucking ? 0.035 : 0) + physics.landingDip * 0.025;

      this.wrapEl.style.transform =
        `translate3d(${barTx.toFixed(1)}px, ${barTy.toFixed(1)}px, 0) rotate(${barRot.toFixed(2)}deg) scale(${barScale.toFixed(3)})`;

      // Dynamic lighting match on the handlebar PNG inside Zone 3 Mountain Tunnel!
      if (tunnelWeight > 0.02) {
        const bright = 0.42 + lampProximity * 0.52;
        const sepia  = (0.28 + lampProximity * 0.42) * tunnelWeight;
        const sat    = 1.0 + lampProximity * 0.45 * tunnelWeight;
        this.imgEl.style.filter = `brightness(${bright.toFixed(2)}) sepia(${sepia.toFixed(2)}) saturate(${sat.toFixed(2)}) drop-shadow(0 8px 18px rgba(0,0,0,0.65))`;
      } else if (biome.id === 3) {
        // Slightly cooler, moodier shaded forest canopy lighting
        this.imgEl.style.filter = 'brightness(0.86) contrast(1.04) drop-shadow(0 8px 18px rgba(0,0,0,0.5))';
      } else {
        this.imgEl.style.filter = 'brightness(0.98) drop-shadow(0 8px 18px rgba(0,0,0,0.45))';
      }
    }

    if (this.tunnelOverlayEl) {
      this.tunnelOverlayEl.style.opacity = (tunnelWeight * (0.35 + lampProximity * 0.55)).toFixed(2);
    }
  }
}
