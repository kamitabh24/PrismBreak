import * as THREE from 'three';

export class TrailParticles {
  constructor(scene, loadingManager = null) {
    this.count = 160;
    const loader = new THREE.TextureLoader(loadingManager || undefined);
    const sprite = loader.load('assets/tex/snow_dust.png?v=17');

    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.count * 3);
    this.velocities = new Float32Array(this.count * 3);
    this.ages = new Float32Array(this.count);
    this.burstFlag = new Uint8Array(this.count);
    this.burstLife = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) this.ages[i] = Math.random();

    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.mat = new THREE.PointsMaterial({
      map: sprite, size: 0.38, transparent: true, opacity: 0.42,
      depthWrite: false, alphaTest: 0.01, color: 0xffffff,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    // 3D Slanted Rainfall Streaks (single LineSegments draw call, zero GC per frame)
    this.maxRain = 520;
    this.rainCount = 380;
    this.rainPos = new Float32Array(this.maxRain * 6);
    this.rainData = new Float32Array(this.maxRain * 4);
    for (let i = 0; i < this.maxRain; i++) {
      this.rainData[i * 4 + 0] = (Math.random() - 0.5) * 28;
      this.rainData[i * 4 + 1] = Math.random() * 14;
      this.rainData[i * 4 + 2] = (Math.random() - 0.5) * 28;
      this.rainData[i * 4 + 3] = 20 + Math.random() * 10;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    rainGeo.setDrawRange(0, this.rainCount * 2);
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xd8e8f8, transparent: true, opacity: 0.0, depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    scene.add(this.rainLines);
  }

  setQuality(tier) {
    const map = { low: 140, mobile: 240, medium: 280, high: 400, ultra: 520 };
    this.rainCount = map[tier] || 360;
    this.rainLines.geometry.setDrawRange(0, this.rainCount * 2);
  }

  burst(riderPos, biomeId, strength = 0.6) {
    const pos = this.positions, vel = this.velocities;
    const n = Math.round(10 + 26 * Math.min(1, strength));
    let i = (this._burstCursor || 0) % this.count;
    for (let k = 0; k < n; k++, i = (i + 1) % this.count) {
      const i3 = i * 3, ang = Math.random() * Math.PI * 2, rad = 0.3 + Math.random() * 1.4;
      pos[i3]     = riderPos.x + Math.cos(ang) * rad;
      pos[i3 + 1] = riderPos.y + 0.05 + Math.random() * 0.25;
      pos[i3 + 2] = riderPos.z + Math.sin(ang) * rad;
      vel[i3]     = Math.cos(ang) * (1.2 + Math.random() * 2.8) * (0.5 + strength);
      vel[i3 + 1] = 0.9 + Math.random() * 3.2 * (0.5 + strength);
      vel[i3 + 2] = Math.sin(ang) * (1.2 + Math.random() * 2.8) * (0.5 + strength);
      this.burstFlag[i] = 1;
      this.burstLife[i] = 0.55 + Math.random() * 0.35;
      this.ages[i] = 0;
    }
    this._burstCursor = i;
    this._burstTint = biomeId;
  }

  roost(riderPos, sample, steer, strength = 0.5) {
    const pos = this.positions, vel = this.velocities;
    const n = Math.max(1, Math.round(2 + strength * 4));
    let i = (this._burstCursor || 0) % this.count;
    const side = steer >= 0 ? -1 : 1;
    for (let k = 0; k < n; k++, i = (i + 1) % this.count) {
      const i3 = i * 3, spread = (Math.random() - 0.5) * 0.8;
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

  update(dt, riderPos, sample, biome, speed, rainIntensity = 0) {
    const pos = this.positions, vel = this.velocities;
    if (biome.id === 0) {
      this.mat.color.setHex(0xeef5fc);
      this.mat.opacity = 0.42 + rainIntensity * 0.14;
      this.mat.size = 0.36;
    } else if (biome.id === 1) {
      this.mat.color.setHex(rainIntensity > 0.15 ? 0xd2dfe8 : 0xc8ced4);
      this.mat.opacity = 0.16 + rainIntensity * 0.22;
      this.mat.size = 0.26 + rainIntensity * 0.12;
    } else if (biome.id === 2) {
      this.mat.color.setHex(0xffc988);
      this.mat.opacity = 0.22;
      this.mat.size = 0.25;
    } else {
      this.mat.color.setHex(rainIntensity > 0.15 ? 0xcfe0dc : 0xcad4cb);
      this.mat.opacity = 0.28 + rainIntensity * 0.16;
      this.mat.size = 0.36;
    }

    for (let i = 0; i < this.count; i++) {
      const isBurst = this.burstFlag[i] === 1;
      this.ages[i] += dt * (isBurst ? 1 / this.burstLife[i] : (0.65 + speed * 0.04));
      const i3 = i * 3;
      if (this.ages[i] >= 1.0) {
        this.ages[i] = 0;
        if (isBurst) this.burstFlag[i] = 0;
        const ahead = 4 + Math.random() * 28, lat = (Math.random() - 0.5) * 14, up = 0.3 + Math.random() * 5.2;
        pos[i3]     = riderPos.x + sample.tangent.x * ahead + sample.right.x * lat;
        pos[i3 + 1] = riderPos.y + sample.tangent.y * ahead + up;
        pos[i3 + 2] = riderPos.z + sample.tangent.z * ahead + sample.right.z * lat;
        vel[i3]     = (Math.random() - 0.5) * 1.6;
        vel[i3 + 1] = -0.8 - Math.random() * 1.1;
        vel[i3 + 2] = (Math.random() - 0.5) * 1.6;
      } else {
        pos[i3]     += vel[i3] * dt;
        pos[i3 + 1] += vel[i3 + 1] * dt;
        pos[i3 + 2] += vel[i3 + 2] * dt;
        if (isBurst) { vel[i3] *= (1 - dt * 2.4); vel[i3 + 1] -= dt * 3.2; vel[i3 + 2] *= (1 - dt * 2.4); }
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;

    if (rainIntensity > 0.02) {
      this.rainLines.visible = true;
      this.rainMat.opacity = Math.min(0.58, rainIntensity * 0.52);
      const rPos = this.rainPos, rDat = this.rainData;
      const tx = sample.tangent.x, ty = sample.tangent.y, tz = sample.tangent.z;
      const rx = sample.right.x, rz = sample.right.z;
      const streakLen = 0.54 + Math.min(0.46, speed * 0.015);
      const slantFwd = Math.min(0.44, speed * 0.013);
      const windX = 0.08;

      for (let i = 0; i < this.rainCount; i++) {
        const i4 = i * 4;
        let x = rDat[i4], y = rDat[i4 + 1], z = rDat[i4 + 2];
        y -= rDat[i4 + 3] * dt;
        const dx = x - riderPos.x, dz = z - riderPos.z;
        if (y < riderPos.y - 1.5 || dx * dx + dz * dz > 580) {
          const fwd = 1.5 + Math.random() * 23.0, lat = (Math.random() - 0.5) * 16.0;
          x = riderPos.x + tx * fwd + rx * lat;
          z = riderPos.z + tz * fwd + rz * lat;
          y = riderPos.y + ty * fwd + 4.0 + Math.random() * 11.0;
        }
        rDat[i4] = x; rDat[i4 + 1] = y; rDat[i4 + 2] = z;
        const i6 = i * 6;
        rPos[i6 + 0] = x;
        rPos[i6 + 1] = y;
        rPos[i6 + 2] = z;
        rPos[i6 + 3] = x + tx * slantFwd + rx * windX;
        rPos[i6 + 4] = y + streakLen;
        rPos[i6 + 5] = z + tz * slantFwd + rz * windX;
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
    } else {
      this.rainLines.visible = false;
    }
  }
}
