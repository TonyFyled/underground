// Records every car at 30 Hz and plays it back through the normal renderer with cinematic cameras.
import { lerp } from '../core/math.js';

const N = 22; // px py pz qx qy qz qw vx vz steer spin brake nos gear rpm slip0-3 len(avg) beta speed
export class Replay {
  constructor(max = 260) { this.max = max * 30; this.frames = []; this.t = 0; this.acc = 0; }
  record(dt, cars, traffic) {
    this.acc += dt; if (this.acc < 1 / 30) return; this.acc %= 1 / 30; if (this.frames.length >= this.max) this.frames.shift();
    const a = new Float32Array(cars.length * N); cars.forEach((v, i) => { const w = v.wheels; a.set([v.px, v.py, v.pz, v.qx, v.qy, v.qz, v.qw, v.vx, v.vz, v.steerAngle, w[2].angle, v.brake, v.nosHeat, v.gear, v.rpm, w[0].slip, w[1].slip, w[2].slip, w[3].slip, w[0].len, v.beta, v.speed], i * N); });
    let t = null; if (traffic) { t = new Float32Array(traffic.cars.length * 6); traffic.cars.forEach((c, i) => t.set([c.px, c.py, c.pz, c.heading, c.roll, c.hop], i * 6)); t.ids = traffic.cars.map((c) => c); }
    this.frames.push({ a, t, n: cars.length });
  }
  get length() { return this.frames.length / 30; }
  /** Pose the live vehicles as they were at time t. */
  apply(t, cars, dt) {
    const f = Math.max(0, Math.min(this.frames.length - 1.001, t * 30)), i = Math.floor(f), u = f - i, A = this.frames[i], B = this.frames[Math.min(i + 1, this.frames.length - 1)]; if (!A) return;
    cars.forEach((v, k) => {
      if (k >= A.n || k >= B.n) return; const o = k * N, a = A.a, b = B.a, L = (j) => lerp(a[o + j], b[o + j], u), jump = Math.abs(a[o] - b[o]) + Math.abs(a[o + 2] - b[o + 2]) > 9; const G = jump ? (j) => a[o + j] : L;
      v.px = G(0); v.py = G(1); v.pz = G(2); const s = a[o + 3] * b[o + 3] + a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6] < 0 ? -1 : 1; const q = [3, 4, 5, 6].map((j) => lerp(a[o + j], b[o + j] * s, u)), l = Math.hypot(...q) || 1; v.qx = q[0] / l; v.qy = q[1] / l; v.qz = q[2] / l; v.qw = q[3] / l; v.basis();
      v.vx = L(7); v.vz = L(8); v.steerAngle = L(9); v.brake = L(11); v.nosHeat = L(12); v.gear = a[o + 13]; v.rpm = L(14); v.beta = L(20); v.speed = L(21); v.vLong = v.speed; const ang = L(10); v.frozen = false; v.prev = null; v.ghost = 0;
      v.wheels.forEach((w, j) => { w.angle = ang; w.steer = w.front ? v.steerAngle : 0; w.slip = L(15 + j); w.contact = true; w.len = L(19); const hy = v.spec.wheelR - v.spec.cg + v.Ls - w.len - v.spec.wheelR; w.cx = v.px + v.fx * w.lx + v.ux * hy + v.rx * w.lz; w.cy = v.py + v.fy * w.lx + v.uy * hy + v.ry * w.lz; w.cz = v.pz + v.fz * w.lx + v.uz * hy + v.rz * w.lz; w.nx = v.ux; w.ny = v.uy; w.nz = v.uz; });
    });
    if (A.t) { const list = A.t.ids; for (let k = 0; k < list.length; k++) { const c = list[k], o = k * 6; c.px = A.t[o]; c.py = A.t[o + 1]; c.pz = A.t[o + 2]; c.heading = A.t[o + 3]; c.roll = A.t[o + 4]; c.hop = A.t[o + 5]; c.axes(); } this.cars = list; }
    void dt;
  }
}
