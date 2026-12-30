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
      color: 0xffffff,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  update(dt, riderPos, sample, biome, speed) {
    const pos = this.positions;
    const vel = this.velocities;

    if (biome.id === 0) {
      // Crisp alpine snow dust
      this.mat.color.setHex(0xeef5fc);
      this.mat.opacity = 0.48;
      this.mat.size = 0.34;
    } else if (biome.id === 1) {
      // Faint canyon mist/dust
      this.mat.color.setHex(0xc8ced4);
      this.mat.opacity = 0.16;
      this.mat.size = 0.25;
    } else if (biome.id === 2) {
      // Subtle warm floating tunnel dust motes
      this.mat.color.setHex(0xffc988);
      this.mat.opacity = 0.18;
      this.mat.size = 0.22;
    } else {
      // Damp Pacific Northwest forest mist/droplets
      this.mat.color.setHex(0xcad4cb);
      this.mat.opacity = 0.26;
      this.mat.size = 0.30;
    }

    for (let i = 0; i < this.count; i++) {
      this.ages[i] += dt * (0.65 + speed * 0.04);
      const i3 = i * 3;
      if (this.ages[i] >= 1.0) {
        this.ages[i] = 0;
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
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
