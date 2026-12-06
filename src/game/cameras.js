// Player cameras: chase, bumper, hood, cinematic trackside; plus look-back and menu orbits.
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, smoothstep, wrapAngle } from '../core/math.js';

export const CAMS = ['chase', 'far', 'hood', 'bumper', 'cinema'];
export const CAM_NAMES = { chase: 'Chase', far: 'Chase far', hood: 'Hood', bumper: 'Bumper', cinema: 'Cinematic' };
const up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();

export class CameraRig {
  constructor(net) {
    this.net = net; this.cam = new THREE.PerspectiveCamera(62, 1.6, 0.22, 3800); this.mode = 'chase'; this.yaw = 0; this.y = 0; this.dist = 5.6; this.fov = 62; this.shake = 0; this.kick = new THREE.Vector3(); this.hitRoll = 0; this.hitPitch = 0; this.roll = 0; this.look = { x: 0, y: 0, t: 0 }; this.back = false; this.pos = new THREE.Vector3(); this.spot = null; this.time = 0; this.pitch = 0; this.accel = 0; this.nosKick = 0; this.driftBeta = 0; this.driftLat = 0; this.cut = true; this.shakeMul = 1; this.g = {};
  }
  next() { this.mode = CAMS[(CAMS.indexOf(this.mode) + 1) % CAMS.length]; this.cut = true; this.spot = null; return CAM_NAMES[this.mode]; }
  hit(nx, nz, j) {
    const k = clamp01(j) * this.shakeMul; this.shake = Math.min(1.15, this.shake + k * 0.85); this.kick.x += nx * k * 0.42; this.kick.z += nz * k * 0.42;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), side = nx * -sy + nz * cy, fore = nx * cy + nz * sy; // which way the hit shoves the view
    this.hitRoll = clamp(this.hitRoll + side * k * 0.075, -0.085, 0.085); this.hitPitch = clamp(this.hitPitch + fore * k * 0.035, -0.04, 0.04);
  }

  update(dt, v, p) {
    const c = this.cam; this.time += dt; const sp = v.speed, sf = clamp01(sp / 85), nos = v.nosHeat;
    this.shake = Math.max(0, this.shake - dt * 2.4); this.kick.multiplyScalar(Math.exp(-8.5 * dt)); this.hitRoll *= Math.exp(-9 * dt); this.hitPitch *= Math.exp(-10 * dt);
    const heading = Math.atan2(p.fz, p.fx), vel = sp > 4 ? Math.atan2(v.vz, v.vx) : heading, slip = wrapAngle(vel - heading);
    this.accel = damp(this.accel, clamp(v.gLong, -1.5, 1.5), v.gLong > this.accel ? 6.5 : 4.2, dt); this.nosKick = damp(this.nosKick, nos, nos > this.nosKick ? 14 : 4.2, dt);
    let want = 60 + 26 * Math.pow(sf, 1.3) + this.nosKick * 15 + Math.max(0, this.accel) * 2.4 - Math.max(0, -this.accel) * 2.2;
    if (this.mode === 'cinema') { this.cinema(dt, v, p); this.shakeApply(dt, sf * 0.25 + this.nosKick * 0.3); return; }
    if (this.mode === 'hood' || this.mode === 'bumper') {
      const hood = this.mode === 'hood', s = this.back ? -1 : 1, hc = v.hoodCam || [0.7, 0.55], lx = this.back ? -v.hl * 1.02 : hood ? hc[0] : v.hl * 0.99, ly = hood && !this.back ? hc[1] : 0.1;
      c.position.set(p.px + p.fx * lx + p.ux * ly, p.py + p.fy * lx + p.uy * ly, p.pz + p.fz * lx + p.uz * ly);
      t.set(c.position.x + (p.fx * s) * 10 - p.ux * (hood ? 0.75 : 0.35), c.position.y + p.fy * s * 10 - p.uy * (hood ? 0.75 : 0.35), c.position.z + p.fz * s * 10 - p.uz * (hood ? 0.75 : 0.35)); c.up.set(p.ux, p.uy, p.uz).lerp(up, 0.35).normalize(); c.lookAt(t); want += hood ? 4 : 8;
    } else {
      // The camera swings out with a drift and slides sideways a little, so you can see where the nose points.
      const far = this.mode === 'far', rev = v.gear < 0 && v.vLong < -2, beta = rev ? 0 : clamp(slip, -0.85, 0.85) * smoothstep(5.5, 13, sp);
      this.driftBeta = this.cut ? 0 : damp(this.driftBeta, beta, Math.abs(beta) > Math.abs(this.driftBeta) ? 5.5 : 3.8, dt);
      const drift = smoothstep(0.1, 0.48, Math.abs(this.driftBeta)) * smoothstep(5.5, 13, sp), aim = rev ? heading : heading + this.driftBeta * lerp(0.16, 0.68, drift);
      if (this.cut) { this.yaw = aim; this.y = p.py; this.dist = far ? 7.4 : 5.5; this.driftLat = 0; }
      const e = wrapAngle(aim - this.yaw); this.yaw += e * (1 - Math.exp(-dt * lerp(4.6, 9.2, sf) * lerp(1, 0.72, drift)));
      this.y = damp(this.y, p.py, 15, dt); this.dist = damp(this.dist, (far ? 7.3 : 5.45) + this.accel * 0.65 + sf * 0.55 + this.nosKick * 0.95 + drift * 0.4, this.nosKick > 0.2 ? 7.5 : 5, dt); this.driftLat = damp(this.driftLat, this.driftBeta * drift * (far ? 1.25 : 1.05), 4.5, dt);
      this.look.t = Math.max(0, this.look.t - dt); if (this.look.t <= 0) { this.look.x = damp(this.look.x, 0, 4, dt); this.look.y = damp(this.look.y, 0, 4, dt); }
      const tall = clamp01(1.3 - c.aspect), yaw = this.yaw + this.look.x + (this.back ? Math.PI : 0), D = this.dist * (1 + tall * 0.6), H = tall * 0.5 + (far ? 2.32 : 1.68) - 0.12 * sf - this.nosKick * 0.18 + this.look.y * 2, slope = clamp(p.fy, -0.25, 0.25); this.pitch = damp(this.pitch, slope, 5, dt);
      const ox = -Math.sin(yaw) * this.driftLat, oz = Math.cos(yaw) * this.driftLat, x = p.px - Math.cos(yaw) * D + ox, z = p.pz - Math.sin(yaw) * D + oz; let y = this.y + H - v.spec.cg + 0.2 - this.pitch * D * 0.85 * (this.back ? -1 : 1);
      const g = this.net.ground(x, z, this.y + 1.6, this.g); y = Math.max(y, g.y + 0.55); c.position.set(x, y, z);
      t.set(p.px + Math.cos(yaw) * 5.8 - ox * 0.45, this.y + 0.62 + this.pitch * 5 * (this.back ? -1 : 1) - this.nosKick * 0.08, p.pz + Math.sin(yaw) * 5.8 - oz * 0.45); this.roll = damp(this.roll, clamp(-v.gLat * 0.014 - this.driftBeta * 0.042, -0.065, 0.065), 4.2, dt);
      const roll = this.roll + this.hitRoll; c.up.set(Math.sin(yaw) * roll, 1, -Math.cos(yaw) * roll).normalize(); c.lookAt(t);
    }
    this.fov = this.cut ? want : damp(this.fov, want, want > this.fov ? 9.5 : 4.8, dt); c.fov = this.fov; this.cut = false;
    const hi = smoothstep(0.4, 1, sf); this.shakeApply(dt, hi * hi * 0.75 + this.nosKick * 0.62 + (v.onSurface > 1 ? 0.28 : 0));
  }
  shakeApply(dt, base) {
    const k = (this.shake * this.shake * 1.35 + base * 0.13) * this.shakeMul, T = this.time, n = (a, b) => Math.sin(T * a + b) * 0.58 + Math.sin(T * a * 1.73 + b * 2.1) * 0.42; const c = this.cam;
    c.position.x += n(43, 1) * k * 0.095 + this.kick.x; c.position.y += n(51, 4) * k * 0.082; c.position.z += n(45, 7) * k * 0.095 + this.kick.z; c.rotateZ(n(39, 2) * k * 0.013 + this.hitRoll * 0.35); c.rotateX(n(41, 5) * k * 0.009 + this.hitPitch);
  }
  /** Trackside shots: pick a spot ahead of the car, pan with it, then cut. */
  cinema(dt, v, p) {
    const c = this.cam; this.spotT = (this.spotT || 0) + dt; const far = this.spot ? Math.hypot(this.spot.x - p.px, this.spot.z - p.pz) : 1e9;
    if (!this.spot || far > (this.spot.r || 75) || this.spotT > 6.5) {
      this.spotT = 0; this.cut = true; const k = Math.random(), sp = Math.max(v.speed, 8), vx = v.vx / Math.max(v.speed, 1), vz = v.vz / Math.max(v.speed, 1), side = Math.random() < 0.5 ? -1 : 1;
      if (k < 0.62) { const D = clamp(sp * 1.1, 14, 60), o = 5 + Math.random() * 4; const x = p.px + vx * D - vz * o * side, z = p.pz + vz * D + vx * o * side, g = this.net.ground(x, z, p.py + 1.5, {}); this.spot = { kind: 'pan', x, z, y: g.y + 0.4 + Math.random() * Math.random() * 5, r: D + 28, f: 24 + Math.random() * 20 }; }
      else this.spot = { kind: 'ride', x: p.px, z: p.pz, a: [2.4, -2.6, 0.5, Math.PI][Math.floor(Math.random() * 4)] + Math.random() * 0.4, d: 3.6 + Math.random() * 2, h: 0.25 + Math.random() * 1.1, r: 1e9, f: 46 };
    }
    const s = this.spot;
    if (s.kind === 'pan') { c.position.set(s.x, s.y, s.z); t.set(p.px + v.vx * 0.04, p.py + 0.1, p.pz + v.vz * 0.04); const d = Math.hypot(s.x - p.px, s.z - p.pz); c.fov = clamp((s.f * 26) / Math.max(d, 9), 16, 58); }
    else { const a = Math.atan2(p.fz, p.fx) + s.a + this.spotT * 0.07; c.position.set(p.px + Math.cos(a) * s.d, p.py + s.h, p.pz + Math.sin(a) * s.d); s.x = p.px; s.z = p.pz; t.set(p.px, p.py + 0.1, p.pz); c.fov = s.f; }
    c.up.copy(up); c.lookAt(t);
  }
  orbit(x, y, z, a, d, h, fov = 34, ty = 0.55) { const c = this.cam; d *= 1 + clamp01(1.3 - c.aspect) * 0.8; c.position.set(x + Math.cos(a) * d, y + h, z + Math.sin(a) * d); c.up.copy(up); c.lookAt(x, y + ty, z); c.fov = fov; }
}
