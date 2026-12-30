import * as THREE from 'three';

export class TrailParticles {
  constructor(scene) {
    this.count = 160;
    const loader = new THREE.TextureLoader();
    const sprite = loader.load('assets/tex/snow_dust.png');

    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.count * 3);
    this.velocities = new Float32Array(this.count * 3);
    this.ages = new Float32Array(this.count);
    this.burstFlag = new Uint8Array(this.count);
    this.burstLife = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      this.ages[i] = Math.random();
    }

    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.mat = new THREE.PointsMaterial({
      map: sprite,
      size: 0.38,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      alphaTest: 0.01,
      color: 0xffffff,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /**
   * Landing burst: throws a handful of fresh dust/snow puffs up from under the
   * tyres when the rider touches down (strength 0..1 = impact).
   */
  burst(riderPos, biomeId, strength = 0.6) {
    const pos = this.positions;
    const vel = this.velocities;
    const n = Math.round(10 + 26 * Math.min(1, strength));
    let i = (this._burstCursor || 0) % this.count;
    for (let k = 0; k < n; k++, i = (i + 1) % this.count) {
      const i3 = i * 3;
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.3 + Math.random() * 1.4;
      pos[i3]     = riderPos.x + Math.cos(ang) * rad;
      pos[i3 + 1] = riderPos.y + 0.05 + Math.random() * 0.25;
      pos[i3 + 2] = riderPos.z + Math.sin(ang) * rad;
      vel[i3]     = Math.cos(ang) * (1.2 + Math.random() * 2.8) * (0.5 + strength);
      vel[i3 + 1] = 0.9 + Math.random() * 3.2 * (0.5 + strength);
      vel[i3 + 2] = Math.sin(ang) * (1.2 + Math.random() * 2.8) * (0.5 + strength);
      this.burstFlag[i] = 1;
      this.burstLife[i] = 0.55 + Math.random() * 0.35;      // seconds of life for the puff
      this.ages[i] = 0;
    }
    this._burstCursor = i;
    this._burstTint = biomeId;
  }


  /**
   * Tire carve & brake roost: continuously sprays snow powder, gravel dust, or
   * wet mud plumes up from under the tyres during hard carving or braking.
   */
  roost(riderPos, sample, steer, strength = 0.5) {
    const pos = this.positions;
    const vel = this.velocities;
    const n = Math.max(1, Math.round(2 + strength * 4));
    let i = (this._burstCursor || 0) % this.count;
    const side = steer >= 0 ? -1 : 1; // spray kicks outward away from lean
    for (let k = 0; k < n; k++, i = (i + 1) % this.count) {
      const i3 = i * 3;
      const spread = (Math.random() - 0.5) * 0.8;
      pos[i3]     = riderPos.x + sample.right.x * (side * 0.35 + spread) - sample.tangent.x * (0.6 + Math.random() * 0.5);
      pos[i3 + 1] = riderPos.y + 0.08 + Math.random() * 0.22;
      pos[i3 + 2] = riderPos.z + sample.right.z * (side * 0.35 + spread) - sample.tangent.z * (0.6 + Math.random() * 0.5);
      vel[i3]     = sample.right.x * (side * (1.8 + Math.random() * 2.2) * strength) + (Math.random() - 0.5) * 1.1;
      vel[i3 + 1] = 0.8 + Math.random() * 2.0 * strength;
      vel[i3 + 2] = sample.right.z * (side * (1.8 + Math.random() * 2.2) * strength) + (Math.random() - 0.5) * 1.1;
      this.burstFlag[i] = 1;
      this.burstLife[i] = 0.38 + Math.random() * 0.28;
      this.ages[i] = 0;
    }
    this._burstCursor = i;
  }

  update(dt, riderPos, sample, biome, speed) {
    const pos = this.positions;
    const vel = this.velocities;

    if (biome.id === 0) {
      // Crisp alpine snow dust
      this.mat.color.setHex(0xeef5fc);
      this.mat.opacity = 0.54;
      this.mat.size = 0.45;
    } else if (biome.id === 1) {
      // Faint canyon mist/dust
      this.mat.color.setHex(0xc8ced4);
      this.mat.opacity = 0.16;
      this.mat.size = 0.25;
    } else if (biome.id === 2) {
      // Subtle warm floating tunnel dust motes
      this.mat.color.setHex(0xffc988);
      this.mat.opacity = 0.24;
      this.mat.size = 0.26;
    } else {
      // Damp Pacific Northwest forest mist/droplets
      this.mat.color.setHex(0xcad4cb);
      this.mat.opacity = 0.32;
      this.mat.size = 0.40;
    }

    for (let i = 0; i < this.count; i++) {
      const isBurst = this.burstFlag[i] === 1;
      this.ages[i] += dt * (isBurst ? 1 / this.burstLife[i] : (0.65 + speed * 0.04));
      const i3 = i * 3;
      if (this.ages[i] >= 1.0) {
        this.ages[i] = 0;
        if (isBurst) this.burstFlag[i] = 0;
        const ahead = 4 + Math.random() * 28;
        const lat = (Math.random() - 0.5) * 14;
        const up = 0.3 + Math.random() * 5.2;
        pos[i3]     = riderPos.x + sample.tangent.x * ahead + sample.right.x * lat;
        pos[i3 + 1] = riderPos.y + sample.tangent.y * ahead + up;
        pos[i3 + 2] = riderPos.z + sample.tangent.z * ahead + sample.right.z * lat;
        vel[i3]     = (Math.random() - 0.5) * 1.6;
        vel[i3 + 1] = -0.7 - Math.random() * 0.9;
        vel[i3 + 2] = (Math.random() - 0.5) * 1.6;
      } else {
        pos[i3]     += vel[i3] * dt;
        pos[i3 + 1] += vel[i3 + 1] * dt;
        pos[i3 + 2] += vel[i3 + 2] * dt;
        if (isBurst) { vel[i3] *= (1 - dt * 2.4); vel[i3 + 1] -= dt * 3.2; vel[i3 + 2] *= (1 - dt * 2.4); }
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
