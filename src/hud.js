const BIOME_RADAR_COLORS = ['#38c9ff', '#ff7b29', '#ffaa2c', '#38df98'];
const SPEEDO_ARC_LEN = 246;

export class GameHUD {
  constructor(onZoneJump) {
    this.elZoneNum   = document.getElementById('zone-num');
    this.elZoneName  = document.getElementById('zone-name');
    this.elTimer     = document.getElementById('run-timer');
    this.elProgFill  = document.getElementById('progress-fill');
    this.elProgPct   = document.getElementById('progress-pct');
    this.elDistRem   = document.getElementById('dist-rem');
    this.elSpeed     = document.getElementById('speed-val');
    this.elSpeedoArc = document.getElementById('speedo-arc');
    this.elStamina   = document.getElementById('stamina-fill');
    this.elTuck      = document.getElementById('pill-tuck');
    this.elBoost     = document.getElementById('pill-boost');
    this.elAir       = document.getElementById('pill-air');
    this.elLight     = document.getElementById('pill-light');
    this.elGrade     = document.getElementById('grade-val');
    this.elToast     = document.getElementById('hud-center-toast');
    this.elFps       = document.getElementById('fps-badge');
    this.elAlt       = document.getElementById('alt-val');
    this.elFlowBadge = document.getElementById('flow-badge');
    this.elFlowScore = document.getElementById('flow-score');
    this.elFlowMult  = document.getElementById('flow-mult');
    this.mapCanvas   = document.getElementById('minimap-canvas');
    this.mapCtx      = this.mapCanvas ? this.mapCanvas.getContext('2d') : null;
    this.elevCanvas  = document.getElementById('elev-canvas');
    this.elevCtx     = this.elevCanvas ? this.elevCanvas.getContext('2d') : null;
    this.jumpBtns    = Array.from(document.querySelectorAll('.biome-jump-bar button'));

    // Build reusable child spans inside toast so we never parse HTML strings on showToast
    if (this.elToast) {
      this.elToastKicker = document.createElement('span');
      this.elToastKicker.className = 'toast-kicker';
      this.elToastMain = document.createElement('span');
      this.elToastMain.className = 'toast-main';
      this.elToast.appendChild(this.elToastKicker);
      this.elToast.appendChild(this.elToastMain);
    }

    this.toastTimer = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this._mapAccum = 1;
    this._elevCache = null;
    this._lastElevT = -1;

    this._prev = {
      zoneId: -1,
      timer: '',
      pct: -1,
      distKm: '',
      progScale: -1,
      speed: -1,
      stamScale: -1,
      alt: -1,
      gradeText: '',
      gradeCls: '',
      tuck: null,
      boost: null,
      air: null,
      light: null,
      flowScore: -1,
      flowMult: -1,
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
    if (!this.elToast) return;
    const parts = String(text).split(/\s*·\s*/);
    if (parts.length >= 2) {
      this.elToastKicker.textContent = parts[0];
      this.elToastKicker.style.display = 'block';
      this.elToastMain.textContent = parts.slice(1).join(' · ');
    } else {
      this.elToastKicker.style.display = 'none';
      this.elToastMain.textContent = text;
    }
    this.elToast.classList.add('show');
    this.toastTimer = duration;
  }

  _drawMinimap(track, sample, pos, biomeId) {
    const ctx = this.mapCtx;
    if (!ctx || !track || !sample || !pos) return;
    if (this.mapCanvas.offsetParent === null) return;

    const W = this.mapCanvas.width;
    const H = this.mapCanvas.height;
    const cx = W * 0.5;
    const cy = H * 0.56;
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, W * 0.24, 0, Math.PI * 2);
    ctx.arc(cx, cy, W * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    const tx = sample.tangent.x;
    const tz = sample.tangent.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const fx = tx / tLen, fz = tz / tLen;
    const rx = -fz, rz = fx;
    const scale = 0.40;

    const iNow = Math.round(sample.t * track.sampleCount);
    const iMin = Math.max(0, iNow - 18);
    const iMax = Math.min(track.sampleCount, iNow + 68);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let i = iMin; i <= iNow; i += 2) {
      const p = track.samples[i].pos;
      const dx = p.x - pos.x, dz = p.z - pos.z;
      const mx = cx + (dx * rx + dz * rz) * scale;
      const my = cy - (dx * fx + dz * fz) * scale;
      if (i === iMin) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    const accent = BIOME_RADAR_COLORS[biomeId] || '#ff4b8b';
    ctx.beginPath();
    for (let i = iNow; i <= iMax; i += 2) {
      const p = track.samples[i].pos;
      const dx = p.x - pos.x, dz = p.z - pos.z;
      const mx = cx + (dx * rx + dz * rz) * scale;
      const my = cy - (dx * fx + dz * fz) * scale;
      if (i === iNow) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.globalAlpha = 0.26;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8.0;
    ctx.stroke();
    ctx.globalAlpha = 1.0;
    ctx.lineWidth = 3.6;
    ctx.stroke();

    ctx.fillStyle = '#ffd166';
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
        ctx.arc(kx, ky, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const nAng = Math.atan2(-rz, -fz);
    const nr = W * 0.44;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '800 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + Math.sin(nAng) * nr, H * 0.5 - Math.cos(nAng) * nr);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 5.2, cy + 5.2);
    ctx.lineTo(cx, cy + 2.4);
    ctx.lineTo(cx - 5.2, cy + 5.2);
    ctx.closePath();
    ctx.fill();
  }

  _drawElevation(track, progressT) {
    const ctx = this.elevCtx;
    if (!ctx || !track || this.elevCanvas.offsetParent === null) return;
    const W = this.elevCanvas.width;
    const H = this.elevCanvas.height;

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
      oc.fillStyle = 'rgba(255, 130, 62, 0.22)';
      oc.fill();

      oc.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = (i / (pts.length - 1)) * W;
        const y = H - 3 - ((pts[i] - minY) / span) * (H - 7);
        if (i === 0) oc.moveTo(x, y); else oc.lineTo(x, y);
      }
      oc.strokeStyle = 'rgba(255, 175, 118, 0.90)';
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
    ctx.fillStyle = '#ff3468';
    ctx.beginPath();
    ctx.arc(px, py, 3.0, 0, Math.PI * 2);
    ctx.fill();
  }

  update(dt, runTime, progressT, biome, physics, track = null, sample = null, pos = null, headlightOn = false) {
    const prev = this._prev;

    if (prev.zoneId !== biome.id) {
      prev.zoneId = biome.id;
      document.body.dataset.biome = String(biome.id);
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

    if (this.elDistRem && track) {
      const remKm = Math.max(0, (track.totalLength * (1 - clampedT)) / 1000).toFixed(1);
      if (prev.distKm !== remKm) {
        prev.distKm = remKm;
        this.elDistRem.textContent = `${remKm} KM LEFT`;
      }
    }

    const spd = Math.round(physics.speed * 3.6);
    if (prev.speed !== spd) {
      prev.speed = spd;
      this.elSpeed.textContent = spd;
      if (this.elSpeedoArc) {
        const frac = Math.min(1, spd / 108);
        this.elSpeedoArc.style.strokeDashoffset = (SPEEDO_ARC_LEN * (1 - frac)).toFixed(1);
      }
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
    if (this.elLight && prev.light !== headlightOn) {
      prev.light = headlightOn;
      this.elLight.classList.toggle('active', headlightOn);
    }
    if (this.elFlowBadge) {
      const fScore = Math.round(physics.flowScore || 0);
      const fMult = physics.flowMult || 1;
      if (prev.flowScore !== fScore) {
        prev.flowScore = fScore;
        this.elFlowScore.textContent = fScore.toLocaleString();
        this.elFlowBadge.classList.toggle('visible', fScore >= 50);
      }
      if (prev.flowMult !== fMult) {
        prev.flowMult = fMult;
        this.elFlowMult.textContent = `x${fMult}`;
      }
    }

    if (track && sample && pos) {
      this._mapAccum += dt;
      if (this._mapAccum >= 0.033) {
        this._mapAccum = 0;
        this._drawMinimap(track, sample, pos, biome.id);
      }
      this._drawElevation(track, clampedT);
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.classList.remove('show');
    }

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
