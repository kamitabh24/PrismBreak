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
    this.elGrade     = document.getElementById('grade-val');
    this.elToast     = document.getElementById('hud-center-toast');
    this.elFps       = document.getElementById('fps-badge');
    this.elAlt       = document.getElementById('alt-val');
    this.mapCanvas   = document.getElementById('minimap-canvas');
    this.mapCtx      = this.mapCanvas ? this.mapCanvas.getContext('2d') : null;
    this.elevCanvas  = document.getElementById('elev-canvas');
    this.elevCtx     = this.elevCanvas ? this.elevCanvas.getContext('2d') : null;
    this.jumpBtns    = Array.from(document.querySelectorAll('.biome-jump-bar button'));

    this.toastTimer = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this._mapAccum = 1; // draw immediately on first frame
    this._elevCache = null;
    this._lastElevT = -1;

    // Dirty-check cache so we NEVER mutate unchanged DOM nodes at 60-144 FPS
    this._prev = {
      zoneId: -1,
      timer: '',
      pct: -1,
      progScale: -1,
      speed: -1,
      stamScale: -1,
      alt: -1,
      gradeText: '',
      gradeCls: '',
      tuck: null,
      boost: null,
      air: null,
    };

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
    if (this.elToast.textContent !== text) this.elToast.textContent = text;
    this.elToast.classList.add('show');
    this.toastTimer = duration;
  }

  _drawMinimap(track, sample, pos) {
    const ctx = this.mapCtx;
    if (!ctx || !track || !sample || !pos) return;
    // Skip canvas work if radar is hidden (e.g. phone or compact window)
    if (this.mapCanvas.offsetParent === null) return;

    const W = this.mapCanvas.width;
    const H = this.mapCanvas.height;
    const cx = W * 0.5;
    const cy = H * 0.56;
    ctx.clearRect(0, 0, W, H);

    // Subtle concentric radar range rings
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, W * 0.24, 0, Math.PI * 2);
    ctx.arc(cx, cy, W * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    // Forward horizontal basis (heading-up radar!)
    const tx = sample.tangent.x;
    const tz = sample.tangent.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const fx = tx / tLen, fz = tz / tLen;
    const rx = -fz, rz = fx;
    const scale = 0.40; // px per metre -> ~150 m look-ahead

    const iNow = Math.round(sample.t * track.sampleCount);
    const iMin = Math.max(0, iNow - 18);
    const iMax = Math.min(track.sampleCount, iNow + 68);

    // Behind-trail muted line
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let i = iMin; i <= iNow; i += 2) {
      const p = track.samples[i].pos;
      const dx = p.x - pos.x, dz = p.z - pos.z;
      const mx = cx + (dx * rx + dz * rz) * scale;
      const my = cy - (dx * fx + dz * fz) * scale;
      if (i === iMin) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    // Ahead-trail neon glow (2-pass stroke instead of slow CPU shadowBlur!)
    ctx.beginPath();
    for (let i = iNow; i <= iMax; i += 2) {
      const p = track.samples[i].pos;
      const dx = p.x - pos.x, dz = p.z - pos.z;
      const mx = cx + (dx * rx + dz * rz) * scale;
      const my = cy - (dx * fx + dz * fz) * scale;
      if (i === iNow) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.strokeStyle = 'rgba(255, 75, 139, 0.28)';
    ctx.lineWidth = 8.0;
    ctx.stroke();
    ctx.strokeStyle = '#ff4b8b';
    ctx.lineWidth = 3.8;
    ctx.stroke();

    // Upcoming kickers as bright amber dots on radar
    ctx.fillStyle = '#ffb838';
    for (let ki = 0; ki < track.kickers.length; ki++) {
      const k = track.kickers[ki];
      const ks = k.t * track.totalLength;
      if (ks > sample.s && ks < sample.s + 150) {
        const kIdx = Math.min(track.sampleCount, Math.round(k.t * track.sampleCount));
        const kp = track.samples[kIdx].pos;
        const dx = kp.x - pos.x, dz = kp.z - pos.z;
        const kx = cx + (dx * rx + dz * rz) * scale;
        const ky = cy - (dx * fx + dz * fz) * scale;
        ctx.beginPath();
        ctx.arc(kx, ky, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // North compass pip along outer bezel (-Z = North)
    const nAng = Math.atan2(-rz, -fz);
    const nr = W * 0.44;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '800 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + Math.sin(nAng) * nr, H * 0.5 - Math.cos(nAng) * nr);

    // Rider directional chevron at radar center
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 5.5, cy + 5.5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx - 5.5, cy + 5.5);
    ctx.closePath();
    ctx.fill();
  }

  _drawElevation(track, progressT) {
    const ctx = this.elevCtx;
    if (!ctx || !track || this.elevCanvas.offsetParent === null) return;
    const W = this.elevCanvas.width;
    const H = this.elevCanvas.height;

    // Pre-render the static mountain elevation silhouette ONCE onto an offscreen canvas!
    if (!this._elevCache) {
      let minY = Infinity, maxY = -Infinity;
      const pts = [];
      const steps = 54;
      for (let i = 0; i <= steps; i++) {
        const y = track.samples[Math.round((i / steps) * track.sampleCount)].pos.y;
        pts.push(y);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const span = Math.max(1, maxY - minY);
      const off = document.createElement('canvas');
      off.width = W;
      off.height = H;
      const oc = off.getContext('2d');
      oc.beginPath();
      oc.moveTo(0, H);
      for (let i = 0; i < pts.length; i++) {
        const x = (i / (pts.length - 1)) * W;
        const y = H - 3 - ((pts[i] - minY) / span) * (H - 7);
        oc.lineTo(x, y);
      }
      oc.lineTo(W, H);
      oc.closePath();
      oc.fillStyle = 'rgba(255, 118, 56, 0.24)';
      oc.fill();

      oc.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = (i / (pts.length - 1)) * W;
        const y = H - 3 - ((pts[i] - minY) / span) * (H - 7);
        if (i === 0) oc.moveTo(x, y); else oc.lineTo(x, y);
      }
      oc.strokeStyle = 'rgba(255, 165, 110, 0.88)';
      oc.lineWidth = 1.5;
      oc.stroke();
      this._elevCache = { pts, minY, span, off };
    }

    if (Math.abs(progressT - this._lastElevT) < 0.002) return;
    this._lastElevT = progressT;

    const { pts, minY, span, off } = this._elevCache;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(off, 0, 0);

    const px = Math.max(0, Math.min(1, progressT)) * W;
    const idx = Math.min(pts.length - 1, Math.round(progressT * (pts.length - 1)));
    const py = H - 3 - ((pts[idx] - minY) / span) * (H - 7);
    ctx.fillStyle = '#ff4b8b';
    ctx.beginPath();
    ctx.arc(px, py, 3.0, 0, Math.PI * 2);
    ctx.fill();
  }

  update(dt, runTime, progressT, biome, physics, track = null, sample = null, pos = null) {
    const prev = this._prev;

    if (prev.zoneId !== biome.id) {
      prev.zoneId = biome.id;
      this.elZoneNum.textContent = biome.code;
      this.elZoneName.textContent = biome.name;
      for (let i = 0; i < this.jumpBtns.length; i++) {
        this.jumpBtns[i].classList.toggle('active', i === biome.id);
      }
    }

    const timerStr = GameHUD.formatTime(runTime);
    if (prev.timer !== timerStr) {
      prev.timer = timerStr;
      this.elTimer.textContent = timerStr;
    }

    const clampedT = Math.min(1, Math.max(0, progressT));
    const progScale = Math.round(clampedT * 1000) / 1000;
    if (prev.progScale !== progScale) {
      prev.progScale = progScale;
      this.elProgFill.style.transform = `scaleX(${progScale})`;
    }

    const pct = Math.round(clampedT * 100);
    if (prev.pct !== pct) {
      prev.pct = pct;
      this.elProgPct.textContent = `${pct}% DESCENT`;
    }

    const spd = Math.round(physics.speed * 3.6);
    if (prev.speed !== spd) {
      prev.speed = spd;
      this.elSpeed.textContent = spd;
    }

    const stamScale = Math.round(Math.min(1, Math.max(0, physics.stamina)) * 200) / 200;
    if (prev.stamScale !== stamScale) {
      prev.stamScale = stamScale;
      this.elStamina.style.transform = `scaleX(${stamScale})`;
    }

    if (this.elAlt && pos) {
      const alt = Math.round(900 + pos.y);
      if (prev.alt !== alt) {
        prev.alt = alt;
        this.elAlt.textContent = `${alt} M`;
      }
    }

    // Live trail grade: amber while climbing a pinch, orange on steep drops
    const g = physics.grade || 0;
    const gp = Math.round(Math.abs(g) * 100);
    let gradeText, gradeCls;
    if (g < -0.025) {
      gradeText = `\u25B2 CLIMB ${gp}%`;
      gradeCls = 'grade-val climb';
    } else if (g > 0.17) {
      gradeText = `\u25BC STEEP ${gp}%`;
      gradeCls = 'grade-val steep';
    } else {
      gradeText = `\u25BC ${gp}%`;
      gradeCls = 'grade-val';
    }
    if (prev.gradeText !== gradeText) {
      prev.gradeText = gradeText;
      this.elGrade.textContent = gradeText;
    }
    if (prev.gradeCls !== gradeCls) {
      prev.gradeCls = gradeCls;
      this.elGrade.className = gradeCls;
    }

    const air = !physics.grounded;
    if (prev.tuck !== physics.tucking) {
      prev.tuck = physics.tucking;
      this.elTuck.classList.toggle('active', physics.tucking);
    }
    if (prev.boost !== physics.boosting) {
      prev.boost = physics.boosting;
      this.elBoost.classList.toggle('active', physics.boosting);
    }
    if (prev.air !== air) {
      prev.air = air;
      this.elAir.classList.toggle('active', air);
    }

    // Throttle radar redraw to ~30 Hz for buttery-smooth frame pacing
    if (track && sample && pos) {
      this._mapAccum += dt;
      if (this._mapAccum >= 0.033) {
        this._mapAccum = 0;
        this._drawMinimap(track, sample, pos);
      }
      this._drawElevation(track, clampedT);
    }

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
