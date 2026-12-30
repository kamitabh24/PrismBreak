/**
 * APEX DESCENT — pro touch controls for phones and tablets.
 *
 * Three ways to steer, all live at once:
 *   1. hold the round ◀ / ▶ buttons at the bottom left
 *   2. drag a thumb left / right anywhere on the 3D view (relative swipe, analog)
 *   3. flick a thumb upwards on the 3D view to bunny hop
 *
 * Every button uses Pointer Events with pointer capture (multi-touch safe),
 * unlocks mobile Web Audio cleanly, and guards against stray input on modals.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function haptic(ms = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch (_) {}
}

export class TouchControls {
  constructor(game) {
    this.game = game;
    this.enabled = false;
    this.attached = false;
    this.held = { left: false, right: false, brake: false, boost: false, tuck: false };
    this.heldPointers = new Map();     // pointerId -> action name
    this.swipe = { active: false, id: -1, startX: 0, startY: 0, target: 0, value: 0, hopped: false };
  }

  setActive(active) {
    if (active) {
      if (!this.attached) this.attach();
      else {
        this.enabled = true;
        document.body.classList.add('has-touch');
        this._checkOrientation();
      }
    } else {
      this.releaseAll();
      this.enabled = false;
      document.body.classList.remove('has-touch');
      if (this.rotateHint) this.rotateHint.classList.remove('show');
    }
  }

  attach() {
    if (this.attached) {
      this.enabled = true;
      document.body.classList.add('has-touch');
      this._checkOrientation();
      return;
    }
    const layer = document.getElementById('touch-layer');
    if (!layer) return;
    this.layer = layer;
    this.attached = true;
    this.enabled = true;
    document.body.classList.add('has-touch');

    // ---- steer + action buttons ------------------------------------------
    this.buttons = Array.from(layer.querySelectorAll('[data-touch]'));
    for (const btn of this.buttons) {
      const action = btn.dataset.touch;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!this.enabled || this.game.state !== 'playing') return;
        if (btn.setPointerCapture) { try { btn.setPointerCapture(e.pointerId); } catch (_) {} }
        btn.classList.add('pressed');
        this.heldPointers.set(e.pointerId, action);
        this.game.audio.init?.();
        this.game.audio.resume?.();
        if (action === 'hop') {
          this.game.input.hop = true;
          haptic(14);
        } else {
          this.held[action] = true;
          haptic(8);
        }
      }, { passive: false });
      const release = (e) => this._release(e.pointerId, btn);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // ---- swipe steering + flick-to-hop on the 3D view ---------------------
    const canvas = this.game.canvas;
    const swipePx = () => Math.max(52, Math.min(window.innerWidth, window.innerHeight) * 0.16);
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      if (!this.enabled || this.game.state !== 'playing') return;
      if (this.swipe.active) return;
      this.swipe.active = true;
      this.swipe.id = e.pointerId;
      this.swipe.startX = e.clientX;
      this.swipe.startY = e.clientY;
      this.swipe.hopped = false;
      if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (_) {} }
      this.game.audio.init?.();
      this.game.audio.resume?.();
    }, { passive: true });
    canvas.addEventListener('pointermove', (e) => {
      const s = this.swipe;
      if (!s.active || e.pointerId !== s.id) return;
      const dx = e.clientX - s.startX;
      const dead = 0.16;
      const raw = dx / swipePx();
      s.target = Math.sign(raw) * clamp((Math.abs(raw) - dead) / (1 - dead), 0, 1);
      const dy = e.clientY - s.startY;
      if (!s.hopped && dy < -Math.max(42, window.innerHeight * 0.12)) {
        s.hopped = true;
        this.game.input.hop = true;
        haptic(14);
      }
    }, { passive: true });
    const endSwipe = (e) => {
      const s = this.swipe;
      if (!s.active || e.pointerId !== s.id) return;
      s.active = false;
      s.id = -1;
      s.target = 0;
      s.hopped = false;
    };
    canvas.addEventListener('pointerup', endSwipe);
    canvas.addEventListener('pointercancel', endSwipe);
    canvas.addEventListener('lostpointercapture', endSwipe);

    // ---- pause button (a phone has no Esc key) ----------------------------
    const pauseBtn = document.getElementById('btn-pause-touch');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.releaseAll();
        this.game.togglePause();
      });
    }

    // ---- rotate hint in portrait ------------------------------------------
    this.rotateHint = document.getElementById('rotate-hint');
    const checkOrientation = () => this._checkOrientation();
    window.addEventListener('orientationchange', () => setTimeout(checkOrientation, 250));
    window.addEventListener('resize', checkOrientation);
    checkOrientation();
  }

  _release(pointerId, btn) {
    const action = this.heldPointers.get(pointerId);
    if (!action) return;
    this.heldPointers.delete(pointerId);
    if (btn) btn.classList.remove('pressed');
    if (action !== 'hop') {
      let still = false;
      for (const a of this.heldPointers.values()) if (a === action) still = true;
      this.held[action] = still;
    }
  }

  /** Clear every held input (pause, finish, respawn, tab hidden). */
  releaseAll() {
    this.heldPointers.clear();
    for (const k of Object.keys(this.held)) this.held[k] = false;
    const s = this.swipe;
    s.active = false; s.id = -1; s.target = 0; s.value = 0; s.hopped = false;
    if (this.buttons) for (const b of this.buttons) b.classList.remove('pressed');
  }

  _checkOrientation() {
    const portrait = window.innerHeight > window.innerWidth;
    document.body.classList.toggle('portrait', portrait);
    if (!this.rotateHint) return;
    if (portrait && this.game.state === 'playing') {
      this.rotateHint.classList.add('show');
      clearTimeout(this._rotateTimer);
      this._rotateTimer = setTimeout(() => this.rotateHint.classList.remove('show'), 5000);
    } else {
      this.rotateHint.classList.remove('show');
    }
  }

  steerAxis() {
    const h = this.held;
    return clamp((h.right ? 1 : 0) - (h.left ? 1 : 0) + this.swipe.value, -1, 1);
  }

  update(dt) {
    const s = this.swipe;
    const k = s.active ? 16 : 10;
    s.value += (s.target - s.value) * (1 - Math.exp(-k * dt));
    if (Math.abs(s.value) < 0.01) s.value = 0;
  }

  apply(game, keys) {
    const h = this.held;
    const keyAxis = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const axis = clamp(keyAxis + this.steerAxis(), -1, 1);
    game.input.left = axis < -0.05;
    game.input.right = axis > 0.05;
    game.steerAxis = axis;
    game.input.brake = keys.brake || h.brake;
    game.input.forward = keys.forward || h.tuck;
    game.input.boost = keys.boost || h.boost;
    game.input.trick = keys.trick || (!game.physics.grounded && h.tuck);
  }
}
