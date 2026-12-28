/*
 * Ridge Runner - car physics.
 *
 * An arcade bicycle model: forward speed on a heading, lateral velocity bled
 * off by tyre grip, so the handbrake slides the tail out. Units are metres and
 * seconds. Heading yaw: forward = (sin yaw, cos yaw) in the XZ plane.
 * Pure maths, no THREE.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var clamp = AR.clamp, lerp = AR.lerp;

  var CFG = {
    maxSpeed: 66, // m/s, soft limiter near 220 km/h
    accel: 11, // m/s^2 at rest
    brake: 30,
    reverseMax: 13,
    drag: 0.00035, // quadratic air drag
    roll: 0.02, // rolling resistance (1/s)
    grip: 10.5, // lateral damping (1/s) on asphalt
    gripHand: 1.7,
    latAccel: 12.5, // cornering limit on asphalt (m/s^2)
    wheelbase: 2.75,
    steerLow: 0.52, // max steer angle at rest (rad)
    steerHigh: 0.11, // max steer angle at top speed
    steerRate: 4.2, // how fast the wheel turns (units/s)
    offGrip: 0.56,
    offDrag: 1.15,
  };
  AR.CAR_CFG = CFG;

  function Vehicle() {
    this.x = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0;
    this.steer = 0;
    this.speed = 0; // forward speed m/s
    this.slip = 0; // lateral speed m/s
    this.yawRate = 0;
    this.accelLong = 0; // for body pitch
    this.accelLat = 0; // for body roll
    this.wheelSpin = 0; // radians, for the wheel meshes
    this.handbrake = false;
  }
  AR.Vehicle = Vehicle;

  Vehicle.prototype.reset = function (x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vz = 0;
    this.steer = 0; this.speed = 0; this.slip = 0; this.yawRate = 0;
    this.accelLong = 0; this.accelLat = 0;
  };

  /**
   * Advance one step.
   * @param {number} dt   seconds, already clamped
   * @param {object} inp  { throttle 0..1, brake 0..1, steer -1..1 (+left), handbrake bool }
   * @param {object} surf { grip 0..1, offroad bool }
   */
  Vehicle.prototype.step = function (dt, inp, surf) {
    var c = CFG;
    var gripF = surf && surf.grip !== undefined ? surf.grip : 1;
    var off = !!(surf && surf.offroad);
    var hand = !!inp.handbrake;

    // steering wheel moves toward the input at a finite rate
    var target = clamp(inp.steer || 0, -1, 1);
    this.steer += clamp(target - this.steer, -c.steerRate * dt, c.steerRate * dt);

    var fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    var rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    var vF = this.vx * fx + this.vz * fz;
    var vR = this.vx * rx + this.vz * rz;
    var vF0 = vF;

    // engine and brakes act along the heading
    var throttle = clamp(inp.throttle || 0, 0, 1);
    var brake = clamp(inp.brake || 0, 0, 1);
    var ratio = clamp(vF / c.maxSpeed, -1.3, 1.3);
    if (throttle > 0 && !hand && ratio < 1) {
      // power curve: strong at low speed, tapering to nothing at maxSpeed
      vF += c.accel * gripF * throttle * (1 - ratio * ratio * ratio) * dt;
    }
    if (brake > 0) {
      if (vF > 0.6) vF -= c.brake * brake * dt;
      else vF -= c.accel * 0.62 * brake * dt;
    }
    if (vF < -c.reverseMax) vF = -c.reverseMax;

    // resistance
    vF -= vF * Math.abs(vF) * c.drag * dt;
    vF -= vF * c.roll * dt;
    if (off) vF -= vF * c.offDrag * dt;
    if (hand) vF -= vF * 0.9 * dt;
    if (throttle === 0 && brake === 0 && Math.abs(vF) < 0.25) vF = 0;

    // put the forward change back into world velocity
    this.vx += fx * (vF - vF0);
    this.vz += fz * (vF - vF0);

    // lateral grip: only the sideways part of the velocity is bled off, so
    // the heading can turn away from the velocity vector and the car slides
    var gripLat = (hand ? c.gripHand : c.grip) * gripF;
    var keep = Math.exp(-gripLat * dt);
    var lost = vR * (1 - keep);
    this.vx -= rx * lost;
    this.vz -= rz * lost;

    // yaw from the steered front wheels, capped by available cornering grip
    var speedAbs = Math.abs(vF);
    var maxSteer = lerp(c.steerLow, c.steerHigh, clamp(speedAbs / 58, 0, 1));
    var steerAngle = this.steer * maxSteer;
    var yawRate = (vF * Math.tan(steerAngle)) / c.wheelbase;
    var latCap = (hand ? 9 : c.latAccel) * gripF;
    var cap = latCap / Math.max(4.5, speedAbs);
    yawRate = clamp(yawRate, -cap, cap);
    this.yaw += yawRate * dt;

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.speed = vF;
    this.slip = vR;
    this.yawRate = yawRate;
    this.handbrake = hand;
    this.accelLong = (vF - vF0) / dt;
    this.accelLat = yawRate * vF;
    this.wheelSpin += (vF / 0.36) * dt;
  };

  /** Speed in km/h, always positive. */
  Vehicle.prototype.kmh = function () {
    return Math.abs(this.speed) * 3.6;
  };
})(typeof window !== "undefined" ? window : globalThis);
