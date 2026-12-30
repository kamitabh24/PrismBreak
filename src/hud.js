export class GameHUD {
  constructor(onZoneJump) {
    this.elZoneNum   = document.getElementById('zone-num');
    this.elZoneName  = document.getElementById('zone-name');
    this.elTimer     = document.getElementById('run-timer');
    this.elProgFill  = document.getElementById('progress-fill');
    this.elProgPct   = document.getElementById('progress-pct');
    this.elSpeed     = document.getElementById('speed-val');
    this.elStamina   = document.getElementById('stamina-fill');
    this.elTuck      = document.getElementById('pill-tuck');
    this.elBoost     = document.getElementById('pill-boost');
    this.elAir       = document.getElementById('pill-air');
    this.elToast     = document.getElementById('hud-center-toast');
    this.elFps       = document.getElementById('fps-badge');
    this.jumpBtns    = Array.from(document.querySelectorAll('.biome-jump-bar button'));

    this.toastTimer = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;

    this.jumpBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const z = Number(btn.dataset.zone);
        onZoneJump(z);
        btn.blur();
      });
    });
  }

  static formatTime(sec) {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
  }

  showToast(text, duration = 2.0) {
    this.elToast.textContent = text;
    this.elToast.classList.add('show');
    this.toastTimer = duration;
  }

  update(dt, runTime, progressT, biome, physics) {
    this.elZoneNum.textContent = biome.code;
    this.elZoneName.textContent = biome.name;
    this.elTimer.textContent = GameHUD.formatTime(runTime);

    const pct = Math.min(100, Math.max(0, Math.round(progressT * 100)));
    this.elProgFill.style.width = `${(progressT * 100).toFixed(1)}%`;
    this.elProgPct.textContent = `${pct}% DESCENT`;

    this.elSpeed.textContent = Math.round(physics.speed * 3.6);
    this.elStamina.style.width = `${Math.round(physics.stamina * 100)}%`;

    this.elTuck.classList.toggle('active', physics.tucking);
    this.elBoost.classList.toggle('active', physics.boosting);
    this.elAir.classList.toggle('active', !physics.grounded);

    this.jumpBtns.forEach((b, i) => b.classList.toggle('active', i === biome.id));

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.classList.remove('show');
    }

    // Smooth FPS readout
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.elFps.textContent = `${fps} FPS`;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  }
}
