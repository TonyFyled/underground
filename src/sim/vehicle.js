// Six degree-of-freedom car: raycast suspension, combined-slip tyres, engine + gearbox,
// nitrous, and the driving aids that make it controllable on a keyboard.
// Local frame: +X forward, +Y up, +Z right. Pure simulation code, no rendering.
import { clamp, clamp01, damp, lerp, smoothstep, sq, makeCurve } from '../core/math.js';
import { SURF } from '../world/roadnet.js';

const G = 9.81;
const g = { y: 0, nx: 0, ny: 1, nz: 0, kind: 0, e: null, node: null, d: 0, s: 0 }; // scratch ground sample

const TORQUE = {
  // Normalised torque against normalised rpm.
  na: makeCurve([[0, 0.45], [0.15, 0.62], [0.4, 0.86], [0.65, 1], [0.85, 0.97], [1, 0.84], [1.08, 0]]),
  turbo: makeCurve([[0, 0.3], [0.2, 0.48], [0.36, 0.82], [0.5, 1], [0.75, 0.99], [0.9, 0.88], [1, 0.76], [1.08, 0]]),
  v8: makeCurve([[0, 0.6], [0.18, 0.82], [0.45, 1], [0.7, 0.97], [0.88, 0.86], [1, 0.74], [1.08, 0]]),
  high: makeCurve([[0, 0.36], [0.25, 0.6], [0.5, 0.84], [0.78, 1], [0.93, 0.97], [1, 0.9], [1.07, 0]]),
};

export class Wheel {
  constructor(lx, lz, front) {
    this.lx = lx; this.lz = lz; this.front = front;
    this.omega = 0; this.angle = 0; this.steer = 0;
    this.len = 0.3; this.load = 0; this.contact = false;
    this.slip = 0; this.slipLong = 0; this.slipLat = 0; this.surface = 0;
    this.cx = 0; this.cy = 0; this.cz = 0; this.nx = 0; this.ny = 1; this.nz = 0;
    this.gy = NaN;
  }
}

export class Vehicle {
  constructor(spec, opts = {}) {
    this.spec = spec;
    this.id = opts.id || spec.id;
    this.name = opts.name || spec.name;
    this.kind = opts.kind || 'racer';
    this.mass = spec.mass;
    this.invMass = 1 / spec.mass;
    // Inertia of a box slightly smaller than the body.
    const L = spec.length * 0.92, W = spec.width * 0.9, H = spec.height * 0.8, m = spec.mass / 12;
    this.Ix = m * (W * W + H * H) * 1.25; this.Iy = m * (L * L + W * W); this.Iz = m * (L * L + H * H);
    this.px = 0; this.py = spec.cg; this.pz = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.qx = 0; this.qy = 0; this.qz = 0; this.qw = 1;
    this.wx = 0; this.wy = 0; this.wz = 0;
    this.fx = 1; this.fy = 0; this.fz = 0; this.ux = 0; this.uy = 1; this.uz = 0; this.rx = 0; this.ry = 0; this.rz = 1;
    this.hl = spec.length / 2; this.hw = spec.width / 2;
    const a = spec.wheelbase * (1 - spec.frontBias), b = spec.wheelbase * spec.frontBias, t = spec.track / 2;
    this.cgToFront = a;
    this.wheels = [new Wheel(a, -t, true), new Wheel(a, t, true), new Wheel(-b, -t, false), new Wheel(-b, t, false)];
    const ms = spec.mass / 4, w = 2 * Math.PI * spec.springHz;
    this.k = w * w * ms; this.c = 2 * spec.damping * Math.sqrt(this.k * ms);
    this.Ls = 0.32;
    for (const wh of this.wheels) {
      const share = wh.front ? spec.frontBias : 1 - spec.frontBias;
      wh.static = (spec.mass * G * share) / 2;
      wh.L0 = this.Ls + wh.static / this.k;
      wh.len = this.Ls;
    }
    // Controls.
    this.steer = 0; this.throttle = 0; this.brake = 0; this.handbrake = 0; this.nitro = false;
    this.steerState = 0; this.steerAngle = 0;
    this.gear = 1; this.rpm = spec.idle; this.shiftTimer = 0; this.shiftCool = 0; this.boost = 0;
    this.nos = 0.35; this.nosActive = false; this.nosHeat = 0;
    this.draft = 0; this.drift = 0; this.beta = 0; this.speed = 0; this.vLong = 0; this.vLat = 0; this.yawRate = 0;
    this.gLat = 0; this.gLong = 0; this.pathRate = 0; this.arm = 0;
    this.airTime = 0; this.grounded = 4; this.upset = 0;
    this.gripMul = 1; this.powerMul = 1; this.wet = 0; this.stab = 1;
    this.damage = { f: 0, r: 0, l: 0, rt: 0, total: 0 };
    this.frozen = false; this.alive = true; this.onSurface = 0;
    this.shiftEvent = 0; this.backfire = 0; this.limiter = false;
    this.edge = null; this.node = null;
    this.ghost = 0; // seconds of no car-to-car contact after a reset
    this._q = 0;
    this.setupDrive();
  }

  setupDrive() {
    const s = this.spec;
    const red = (s.redline * Math.PI) / 30;
    this.ratios = s.gearKmh.map((v) => (red * s.wheelR) / (v / 3.6));
    const curve = (this.curve = TORQUE[s.torque] || TORQUE.na);
    let best = 0;
    for (let i = 20; i <= 100; i++) best = Math.max(best, curve(i / 100) * (i / 100) * red);
    this.peakTorque = (s.hp * 745.7) / best;
    const vt = s.topKmh / 3.6;
    const P = s.hp * 745.7 * 0.86;
    this.rollRes = 0.012 * s.mass * G;
    this.dragC = Math.max(0.3, (P - this.rollRes * vt) / (vt * vt * vt));
    this.revRatio = this.ratios[0] * 0.95;
    // Upshift where the next gear starts pulling harder than the current one.
    this.upKmh = s.gearKmh.map((top, i) => {
      if (i === s.gearKmh.length - 1) return Infinity;
      for (let k = 0.6; k < 0.985; k += 0.01) {
        const v = top * k, x1 = v / s.gearKmh[i + 1];
        if (curve(x1) * this.ratios[i + 1] > curve(k) * this.ratios[i]) return v;
      }
      return top * 0.985;
    });
  }

  /** Place the car on the ground at a world position and heading (radians, atan2(dz,dx)). */
  place(x, y, z, heading, speed = 0) {
    this.px = x; this.py = y + this.spec.cg + 0.02; this.pz = z;
    this.qx = 0; this.qy = Math.sin(-heading / 2); this.qz = 0; this.qw = Math.cos(heading / 2);
    this.basis();
    this.vx = this.fx * speed; this.vy = 0; this.vz = this.fz * speed;
    this.wx = this.wy = this.wz = 0;
    for (const w of this.wheels) { w.omega = speed / this.spec.wheelR; w.len = this.Ls; w.gy = NaN; w.load = w.static; }
    this.steerState = this.steerAngle = 0; this.drift = 0; this.arm = 0; this.pathRate = 0; this.upset = 0; this.airTime = 0;
    this.gear = 1; for (let i = 0; i < this.ratios.length - 1; i++) if (speed * 3.6 > this.spec.gearKmh[i] * 0.86) this.gear = i + 2;
    this.speed = speed; this.vLong = speed; this.nosActive = false; this.rpm = this.spec.idle;
  }

  basis() {
    const x = this.qx, y = this.qy, z = this.qz, w = this.qw;
    this.fx = 1 - 2 * (y * y + z * z); this.fy = 2 * (x * y + z * w); this.fz = 2 * (x * z - y * w);
    this.ux = 2 * (x * y - z * w); this.uy = 1 - 2 * (x * x + z * z); this.uz = 2 * (y * z + x * w);
    this.rx = 2 * (x * z + y * w); this.ry = 2 * (y * z - x * w); this.rz = 1 - 2 * (x * x + y * y);
  }
  get heading() { return Math.atan2(this.fz, this.fx); }

  // ------------------------------------------------------------- drivetrain
  updateGearbox(dt, driveOmega) {
    const s = this.spec, red = s.redline;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftCool = Math.max(0, this.shiftCool - dt);
    const r = this.gear > 0 ? this.ratios[this.gear - 1] : this.gear < 0 ? this.revRatio : 0;
    const wheelRpm = (Math.abs(driveOmega) * r * 30) / Math.PI;
    const launch = this.gear === 1 || this.gear < 0 ? lerp(s.idle, red * 0.52, this.throttle) : s.idle;
    let target = Math.max(s.idle, wheelRpm);
    if (Math.abs(this.vLong) < 9 && target < launch) target = lerp(target, launch, 0.85);
    if (this.frozen) target = lerp(s.idle, red * 0.99, this.throttle) - (this.throttle > 0.95 ? Math.random() * 500 : 0);
    this.rpm = damp(this.rpm, Math.min(target, red * 1.03), this.shiftTimer > 0 ? 18 : 30, dt);
    this.limiter = wheelRpm > red * 0.995;
    if (this.frozen) return;
    // Automatic box: upshift near the power peak, downshift when the lower gear is clearly usable.
    if (this.gear > 0 && this.shiftTimer <= 0 && this.shiftCool <= 0) {
      const vKmh = Math.min(Math.abs(driveOmega) * s.wheelR, this.vLong * 1.1) * 3.6, top = this.ratios.length;
      const spinning = wheelRpm > ((this.vLong / s.wheelR) * r * 30) / Math.PI * 1.22 + 500;
      const up = this.upKmh[this.gear - 1] * lerp(0.82, 1, this.throttle);
      if (this.gear < top && vKmh > up && !spinning) this.shift(this.gear + 1);
      else if (this.gear > 1 && vKmh < this.upKmh[this.gear - 2] * lerp(0.62, 0.84, Math.max(this.throttle, this.brake))) this.shift(this.gear - 1);
    }
  }
  shift(n) {
    if (n > this.gear && this.throttle > 0.6 && this.gear > 0) this.backfire = 1;
    this.gear = n; this.shiftTimer = this.spec.shiftTime; this.shiftCool = 0.35;
    this.shiftEvent++;
  }

  updateSteer(dt) {
    const s = this.spec, v = Math.abs(this.vLong);
    // Digital input becomes a progressive rack movement: a tap nudges, a hold commits, and it calms with speed.
    const t = clamp(this.steer, -1, 1), hot = clamp01(v / 62), bot = this.ai ? 1 : 0;
    const toCentre = Math.abs(t) < Math.abs(this.steerState) || t * this.steerState < 0;
    const rate = bot ? (toCentre ? 16 : lerp(11, 6.5, hot)) : toCentre ? lerp(8.5, 5.5, hot) : lerp(4.6, 2.1, hot);
    this.steerState += clamp(t - this.steerState, -rate * dt, rate * dt);
    const cmd = bot ? this.steerState : this.steerState * lerp(1, 0.42 + 0.58 * Math.abs(this.steerState), 0.35 + 0.65 * hot);
    const mu = s.gripF * this.gripMul * (1 - 0.12 * this.wet);
    const grip = mu * G + (s.downforce * v * v) / s.mass;
    // Enough lock to reach peak front grip, never so much that the tyres just scrub.
    const geo = Math.atan((s.wheelbase * grip) / Math.max(v * v, 20));
    const lim = Math.min(s.maxSteer, geo * lerp(1, 0.9, clamp01((v - 25) / 40)) + s.slipF * lerp(0.95, 0.5, clamp01((v - 25) / 40)));
    const vf = this.vLat + this.yawRate * this.cgToFront;
    const bf = Math.atan2(vf, Math.max(v, 3));
    const slide = smoothstep(0.06, 0.2, Math.abs(this.beta)) * smoothstep(4, 10, v);
    const counter = this.vLong > 0 ? clamp(bf, -0.62, 0.62) * slide * 0.82 * this.stab : 0;
    this.steerAngle = clamp(counter + cmd * lim * lerp(1, 0.86, slide), -s.maxSteer, s.maxSteer);
    this.steerLimit = lim;
  }

  // ------------------------------------------------------------------- step
  step(dt, net) {
    const s = this.spec, R = s.wheelR;
    this.basis();
    const { fx, fy, fz, ux, uy, uz, rx, ry, rz } = this;
    this.vLong = this.vx * fx + this.vy * fy + this.vz * fz;
    this.vLat = this.vx * rx + this.vy * ry + this.vz * rz;
    this.speed = Math.hypot(this.vx, this.vz);
    this.yawRate = -(this.wx * ux + this.wy * uy + this.wz * uz); // positive = turning right
    this.beta = this.speed > 2.5 ? Math.atan2(this.vLat, Math.abs(this.vLong)) : 0;
    this.updateSteer(dt);

    const W = this.wheels;
    const awd = s.driveF;
    const wF = (W[0].omega + W[1].omega) * 0.5, wR = (W[2].omega + W[3].omega) * 0.5;
    const driveOmega = awd >= 1 ? wF : awd <= 0 ? wR : Math.max(lerp(wR, wF, awd), 0) ;
    this.updateGearbox(dt, driveOmega);

    // Direction control: brake becomes reverse when stopped.
    let thr = this.throttle, brk = this.brake;
    if (this.gear > 0 && this.vLong < 1.2 && brk > 0.2 && thr < 0.1 && !this.frozen) { this.gear = -1; this.shiftCool = 0.2; }
    else if (this.gear < 0 && thr > 0.1 && this.vLong > -2.5) { this.gear = 1; this.shiftCool = 0.2; }
    if (this.gear < 0) { const x = thr; thr = brk; brk = x; }
    if (this.frozen) { thr = 0; brk = 1; }
    // Line lock: throttle and brake together at a standstill hold only the front wheels, so the rears spin up in a burnout.
    const lock = (this.burnout = !this.frozen && this.gear > 0 && thr > 0.5 && brk > 0.5 && this.vLong < 3 && awd < 0.05);
    // Doughnuts: let go of the brake from a burnout (or keep the rears lit at low speed) with full lock, and the
    // car pivots around its nose on spinning rear tyres for as long as the throttle stays pinned.
    const lit = (W[2].omega + W[3].omega) * 0.5 * R - this.vLong;
    const donut = (this.donut = !lock && !this.frozen && this.gear > 0 && awd < 0.05 && thr > 0.85 && brk < 0.3 && Math.abs(this.steer) > 0.6 && this.speed < 14 && lit > (this.donut ? 4 : 8));

    // Engine.
    const red = s.redline, x = this.rpm / red;
    this.boost = damp(this.boost, thr * smoothstep(0.2, 0.55, x), thr > this.boost ? 3.2 : 9, dt);
    const turboLag = s.torque === 'turbo' ? lerp(0.72, 1, this.boost) : 1;
    let torque = this.peakTorque * this.curve(x) * thr * turboLag * this.powerMul;
    if (this.limiter) torque *= 0.1;
    if (thr < 0.05) torque -= this.peakTorque * 0.09 * x;
    const ratio = this.gear > 0 ? this.ratios[this.gear - 1] : -this.revRatio;
    if (this.shiftTimer > 0) torque *= 0.12;

    // Nitrous.
    const wantNos = this.nitro && this.nos > 0.005 && this.gear > 0 && thr > 0.2 && !this.frozen;
    if (wantNos && !this.nosActive && this.nos < 0.06) { /* needs a little pressure to fire */ } else this.nosActive = wantNos;
    let nosForce = 0;
    if (this.nosActive) {
      this.nos = Math.max(0, this.nos - dt / s.nosTime);
      this.nosHeat = Math.min(1, this.nosHeat + dt * 4);
      torque *= 1 + 0.35 * s.nosPower;
      nosForce = s.mass * 3.1 * s.nosPower * this.nosHeat;
    } else this.nosHeat = Math.max(0, this.nosHeat - dt * 3);
    let drive = torque * ratio * 0.9;

    // Accumulators.
    let Fx = 0, Fy = -s.mass * G, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
    const v2 = this.vx * this.vx + this.vy * this.vy + this.vz * this.vz, v = Math.sqrt(v2);
    const drag = this.dragC * (1 - 0.4 * this.draft) * v + (v > 0.5 ? this.rollRes / Math.max(v, 4) : 0);
    Fx -= drag * this.vx; Fz -= drag * this.vz; Fy -= drag * 0.3 * this.vy;

    // Drifting is a decision: the handbrake (or sustained wheelspin with the tail already out) arms it,
    // straightening up disarms it. Without it the car grips and recovers on its own.
    const ab0 = Math.abs(this.beta), spin = Math.max(0, (wR * R - this.vLong) / Math.max(this.vLong, 6));
    if (this.handbrake > 0.3 && this.speed > 8) this.arm = Math.min(1, this.arm + dt * 9);
    else if (awd < 0.2 && s.tc > 0.2 && thr > 0.85 && ab0 > 0.2 && spin > 0.18 && this.steerState * this.beta < 0 && this.arm < 1) this.arm = Math.min(1, this.arm + dt * 1.7);
    else this.arm = Math.max(0, this.arm - dt * (ab0 < 0.13 ? 4.5 : thr < 0.2 ? 1.6 : 0));
    const sliding = smoothstep(0.14, 0.34, ab0) * smoothstep(7, 13, this.speed) * (this.vLong > 0 ? 1 : 0) * this.arm;
    const want = Math.max(sliding * (0.35 + 0.65 * thr), this.handbrake * smoothstep(6, 12, this.speed) * 0.8, donut ? 0.95 : 0);
    this.drift = damp(this.drift, want, want > this.drift ? 9 : 3.4, dt);
    const wetMul = 1 - 0.12 * this.wet;

    // Suspension pass.
    let grounded = 0, surf = 0;
    const comp = [0, 0, 0, 0];
    const hy = R - s.cg + this.Ls; let pen = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      const ox = fx * w.lx + ux * hy + rx * w.lz, oy = fy * w.lx + uy * hy + ry * w.lz, oz = fz * w.lx + uz * hy + rz * w.lz;
      const hx = this.px + ox, hY = this.py + oy, hz = this.pz + oz;
      // Keep looking at the surface this wheel was on, even if a hard landing pushed the hub below it.
      net.ground(hx, hz, Math.max(hY + 0.35, w.gy < hY + 2.5 ? w.gy + 0.1 : -1e9), g);
      // Tyre envelopes small steps such as kerbs.
      if (!(Math.abs(w.gy - g.y) < 0.6)) w.gy = g.y;
      else w.gy = damp(w.gy, g.y, 38, dt);
      w.surface = g.kind;
      if (g.kind === SURF.OFF) surf += 0.5; else if (g.kind === SURF.WALK) surf += 0.25;
      if (i === 0) { this.edge = g.e; this.node = g.node; this.laneD = g.d; this.edgeS = g.s; }
      const un = ux * g.nx + uy * g.ny + uz * g.nz;
      const dist = un > 0.2 ? ((hY - w.gy) * g.ny) / un : 99;
      const L = dist - R, prev = w.len;
      w.nx = g.nx; w.ny = g.ny; w.nz = g.nz;
      w.cx = hx - ux * dist; w.cy = hY - uy * dist; w.cz = hz - uz * dist;
      if (L < w.L0) {
        w.contact = true; grounded++;
        w.len = Math.max(L, this.Ls - 0.16);
        comp[i] = w.L0 - L;
        let rate = clamp((prev - w.len) / dt, -3, 3);
        let f = this.k * comp[i] + (rate > 0 ? this.c * 0.85 : this.c * 1.15) * rate;
        const bump = this.Ls - 0.1 - L;
        if (bump > 0) f += bump * this.k * 6;
        w.load = clamp(f, 0, w.static * (bump > 0 ? 7 : 3.6)); // the bump stop is stiffer than the spring
        pen = Math.max(pen, (R + this.Ls - 0.2 - dist) * g.ny); // suspension already fully compressed
      } else { w.contact = false; w.len = Math.min(damp(w.len, this.Ls + 0.11, 14, dt), L); w.load = 0; }
    }
    // Anti-roll bars.
    for (let a = 0; a < 2; a++) {
      const l = W[a * 2], r = W[a * 2 + 1];
      const d = (comp[a * 2] - comp[a * 2 + 1]) * this.k * (a ? s.arbR : s.arbF);
      if (l.contact && l.load > 0) l.load = Math.max(0, l.load + d);
      if (r.contact && r.load > 0) r.load = Math.max(0, r.load - d);
    }

    // Traction budget for the differential and driver aids.
    const down = s.downforce * v2;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      w.steer = w.front ? this.steerAngle : 0;
      if (!w.contact) {
        const share = w.front ? awd * 0.5 : (1 - awd) * 0.5;
        w.omega += (dt * drive * share) / 3;
        w.omega -= w.omega * Math.min(1, dt * (0.3 + 12 * (brk + (w.front ? 0 : this.handbrake))));
        w.omega = clamp(w.omega, -120, 320);
        w.angle += w.omega * dt; w.slip = 0; w.slipLat = 0; w.slipLong = 0;
        continue;
      }
      const load = w.load + down * 0.25;
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      let ax = fx * cs + rx * sn, ay = fy * cs + ry * sn, az = fz * cs + rz * sn;
      const dn = ax * w.nx + ay * w.ny + az * w.nz;
      ax -= w.nx * dn; ay -= w.ny * dn; az -= w.nz * dn;
      const al = 1 / (Math.hypot(ax, ay, az) || 1); ax *= al; ay *= al; az *= al;
      const bx = ay * w.nz - az * w.ny, by = az * w.nx - ax * w.nz, bz = ax * w.ny - ay * w.nx; // right
      const cxr = w.cx - this.px, cyr = w.cy - this.py, czr = w.cz - this.pz;
      const cvx = this.vx + this.wy * czr - this.wz * cyr, cvy = this.vy + this.wz * cxr - this.wx * czr, cvz = this.vz + this.wx * cyr - this.wy * cxr;
      const vl = cvx * ax + cvy * ay + cvz * az, vs = cvx * bx + cvy * by + cvz * bz;

      let mu = (w.front ? s.gripF : s.gripR) * this.gripMul * wetMul;
      if (w.surface === SURF.WALK) mu *= 0.93; else if (w.surface === SURF.OFF) mu *= 0.78;
      if ((lock || donut) && !w.front) mu *= lock ? 0.55 : 0.6; // a smoking, spinning tyre has little bite, so the front brakes can hold the car
      mu *= 1 - 0.07 * clamp(load / w.static - 1, -0.6, 2);
      const a0 = w.front ? s.slipF : s.slipR;
      let latMul = 1;
      if (!w.front) latMul = lerp(1.09, s.driftGrip, this.drift);
      const k0 = 0.11, vden = Math.max(Math.abs(vl), 3.2);
      const kappa = (w.omega * R - vl) / vden, ta = vs / vden;
      const sx = kappa / k0, sy = ta / a0, sl = Math.sqrt(sx * sx + sy * sy) + 1e-5;
      const gs = 0.86;
      const shape = sl < 1 ? sl * (1.5 - 0.5 * sl * sl) : gs + (1 - gs) / (1 + sq((sl - 1) * 0.55));
      const cap = mu * load, F = cap * shape;
      let flong = (F * sx * 1.12) / sl;
      const flat = (-F * sy * latMul) / sl;

      // Drive and brake torques at this wheel (with ABS and traction control).
      const share = w.front ? awd * 0.5 : (1 - awd) * 0.5;
      const other = W[i ^ 1];
      let Td = drive * share - (share > 0 ? s.lsd * (w.omega - other.omega) : 0);
      const use = Math.min(1, Math.abs(ta) / a0), limT = cap * R * ((1 + s.tc) * Math.sqrt(1 - lerp(0.84, 0.5, Math.min(1, s.tc / 0.34)) * use * use * (1 - this.drift)) + 0.5 * this.drift);
      if (Td > limT && !((lock || donut) && !w.front)) Td = limT; // traction control lets go during a burnout
      const rat = Math.abs(ratio);
      const I = 1.3 + (share > 0 ? 0.035 * rat * rat * share : 0);
      const K = ((F / sl) / k0) * (R / vden);
      const den = I + dt * R * K;
      let om = w.omega + (dt * (Td - flong * R)) / den;
      let Tb = brk * s.mass * G * s.brakeG * R * (lock ? (w.front ? 1 : 0) : w.front ? s.brakeBias : 1 - s.brakeBias) * 0.5;
      if (!this.frozen) Tb = Math.min(Tb, cap * R * 0.98);
      if (!w.front) Tb += this.handbrake * s.mass * 9 * R;
      if (Tb > 0) { const db = (dt * Tb) / den; om = Math.abs(om) <= db ? 0 : om - Math.sign(om) * db; }
      flong = clamp(flong + K * (om - w.omega), -cap * 1.12, cap * 1.12);
      w.omega = clamp(om, -120, 330);
      w.angle += w.omega * dt;
      w.slipLong = kappa; w.slipLat = ta; w.vs = vs;
      const rub = Math.abs(w.omega * R - vl) * 0.55 + Math.abs(vs);
      w.slip = damp(w.slip, smoothstep(1.6, 8.5, rub) * clamp01(load / (w.static * 0.6)), 22, dt);

      // Loads act along the ground normal, tyre forces in the ground plane.
      const PX = w.nx * w.load + ax * flong + bx * flat, PY = w.ny * w.load + ay * flong + by * flat, PZ = w.nz * w.load + az * flong + bz * flat;
      Fx += PX; Fy += PY; Fz += PZ;
      // Tyre forces act through the suspension's roll and pitch centres, not at road level.
      const NX = w.nx * w.load, NY = w.ny * w.load, NZ = w.nz * w.load, TX = PX - NX, TY = PY - NY, TZ = PZ - NZ, hr = cyr * 0.56;
      Tx += cyr * NZ - czr * NY + hr * TZ - czr * TY; Ty += czr * PX - cxr * PZ; Tz += cxr * NY - cyr * NX + cxr * TY - hr * TX;
    }
    // Rigid floor: whatever the springs did, the body never ends up inside the road.
    if (pen > 0.004) { this.py += pen; if (this.vy < 0) this.vy *= 0.2; } // the landing is absorbed, not bounced
    this.grounded = grounded; this.onSurface = surf;
    if (grounded === 0) this.airTime += dt; else this.airTime = 0;

    // Downforce and nitrous thrust act through the centre of mass.
    Fx -= ux * down; Fy -= uy * down; Fz -= uz * down;
    if (nosForce && grounded) { Fx += fx * nosForce; Fy += fy * nosForce; Fz += fz * nosForce; }

    // Yaw control. Gripping: damp towards the turn the steering asks for. Sliding: hold a slip
    // angle set by the player's steering, so drifts can be extended, tightened or caught.
    if (grounded >= 2 && donut) {
      // Doughnut: the tail swings round the nose at a steady rate set by how far the wheel is turned.
      const ty = clamp((Math.sign(this.steerAngle) * lerp(1.6, 2.7, (Math.abs(this.steer) - 0.6) / 0.4) - this.yawRate) * 4, -11, 11) * this.Iy * (grounded / 4);
      Tx -= ux * ty; Ty -= uy * ty; Tz -= uz * ty;
    } else if (grounded >= 2 && this.speed > 4) {
      const grip = s.gripF * this.gripMul * wetMul * G + down / s.mass;
      const steerWant = clamp((this.vLong * Math.tan(this.steerAngle)) / s.wheelbase, -grip / this.speed, grip / this.speed);
      const ab = Math.abs(this.beta);
      const slide = this.vLong > 0 ? smoothstep(0.12, 0.26, ab) * smoothstep(6, 11, this.speed) * this.arm : 0, fix = this.vLong > 0 ? smoothstep(0.075, 0.2, ab) * smoothstep(5, 10, this.speed) * (1 - this.arm) : 0;
      const dir = this.beta < 0 ? 1 : -1, into = this.steerState * dir;
      let aim = into >= 0 ? lerp(0.36, 0.66, into) : lerp(0.36, -0.05, -into);
      aim *= lerp(0.5, 1, Math.max(thr, this.handbrake));
      const slideWant = this.pathRate + dir * (aim - ab) * 3.4;
      const want = lerp(lerp(steerWant, this.pathRate + this.beta * 3.6, fix), slideWant, slide);
      const kd = lerp(lerp(lerp(1.5, 3.6, clamp01((this.speed - 25) / 35)), 6, fix), 5.2, slide) * this.stab;
      // Turn-in may not outrun what the tyres can actually bend the path by, or the car darts and then weaves.
      const cap = (grip / this.speed) * lerp(1.12, 1.02, clamp01((this.speed - 18) / 40)) + 0.02, over = Math.abs(this.yawRate) - cap, tame = over > 0 && this.vLong > 4 ? Math.sign(this.yawRate) * over * lerp(6, 26, clamp01((this.speed - 14) / 30)) * (1 - slide) * (1 - 0.8 * this.arm) * this.stab : 0;
      const ty = clamp((want - this.yawRate) * kd - tame, -11, 11) * this.Iy * (grounded / 4);
      Tx -= ux * ty; Ty -= uy * ty; Tz -= uz * ty;
      // Power keeps a committed slide moving instead of bleeding all its speed.
      const push = slide * thr * s.mass * s.driftPush * smoothstep(8, 16, this.speed) / Math.max(this.speed, 1);
      Fx += this.vx * push; Fz += this.vz * push;
    }
    // Suspension links fight a rollover long before the roof does.
    if (grounded > 0 && grounded < 4 || uy < 0.985) { const k = this.Iz * (uy < 0.2 ? 14 : 34) * smoothstep(0.99, 0.9, uy); Tx += -uz * k - this.wx * this.Ix * 3.5 * (uy < 0.97 ? 1 : 0); Tz += ux * k - this.wz * this.Iz * 2.0 * (uy < 0.97 ? 1 : 0); }
    // In the air: damp tumbling and gently level out.
    if (grounded === 0) {
      const k = this.Iz;
      Tx += -uz * k * 1.5 - this.wx * k * 1.1; Tz += ux * k * 1.5 - this.wz * k * 1.1; Ty -= this.wy * this.Iy * 0.5;
    }

    // Integrate.
    const im = this.invMass * dt;
    const avx = this.vx, avz = this.vz;
    this.vx += Fx * im; this.vy += Fy * im; this.vz += Fz * im;
    const ddx = (this.vx - avx) / dt, ddz = (this.vz - avz) / dt;
    this.gLong = damp(this.gLong, (ddx * fx + ddz * fz) / G, 9, dt);
    this.gLat = damp(this.gLat, (ddx * rx + ddz * rz) / G, 9, dt);
    this.pathRate = damp(this.pathRate, (this.vx * ddz - this.vz * ddx) / Math.max(this.speed * this.speed, 16), 14, dt);
    const lx = (Tx * fx + Ty * fy + Tz * fz) / this.Ix, ly = (Tx * ux + Ty * uy + Tz * uz) / this.Iy, lz = (Tx * rx + Ty * ry + Tz * rz) / this.Iz;
    this.wx += (fx * lx + ux * ly + rx * lz) * dt;
    this.wy += (fy * lx + uy * ly + ry * lz) * dt;
    this.wz += (fz * lx + uz * ly + rz * lz) * dt;
    const wl = Math.hypot(this.wx, this.wy, this.wz);
    if (wl > 9) { const k = 9 / wl; this.wx *= k; this.wy *= k; this.wz *= k; }

    // Parked cars stay parked.
    if ((this.frozen || (thr < 0.05 && (brk > 0.1 || this.handbrake > 0.1))) && this.speed < 0.8 && grounded > 2) {
      const k = Math.exp(-14 * dt); this.vx *= k; this.vz *= k; this.wy *= k;
    }
    this.px += this.vx * dt; this.py += this.vy * dt; this.pz += this.vz * dt;
    const hx = this.wx * dt * 0.5, hY = this.wy * dt * 0.5, hz = this.wz * dt * 0.5;
    const { qx, qy, qz, qw } = this;
    this.qx += hx * qw + hY * qz - hz * qy; this.qy += hY * qw + hz * qx - hx * qz;
    this.qz += hz * qw + hx * qy - hY * qx; this.qw -= hx * qx + hY * qy + hz * qz;
    const q = 1 / Math.hypot(this.qx, this.qy, this.qz, this.qw);
    this.qx *= q; this.qy *= q; this.qz *= q; this.qw *= q;

    this.bodyGround(net, dt);
    this.backfire = Math.max(0, this.backfire - dt * 5);
    if (this.ghost > 0) this.ghost -= dt;
    this.upset = uy < 0.35 ? this.upset + dt : Math.max(0, this.upset - dt * 3);
  }

  /** Keeps the shell out of the road after heavy landings or rollovers. */
  bodyGround(net, dt) {
    if (this.grounded === 4 && this.uy > 0.96) return;
    const s = this.spec, yb = 0.16 - s.cg, yt = s.height - s.cg - 0.05;
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? 1 : -1) * this.hl * (i & 4 ? 0.45 : 0.93), lz = (i & 2 ? 1 : -1) * this.hw * (i & 4 ? 0.62 : 0.86), ly = i & 4 ? yt : yb;
      const ox = this.fx * lx + this.ux * ly + this.rx * lz, oy = this.fy * lx + this.uy * ly + this.ry * lz, oz = this.fz * lx + this.uz * ly + this.rz * lz;
      const x = this.px + ox, y = this.py + oy, z = this.pz + oz;
      net.ground(x, z, this.py + 0.6, g);
      const pen = g.y - y;
      if (pen <= 0 || pen > 1.4) continue;
      const vy = this.vy + this.wz * ox - this.wx * oz;
      const vx = this.vx + this.wy * oz - this.wz * oy, vz = this.vz + this.wx * oy - this.wy * ox;
      const jn = Math.max(0, (-vy * 1.05 + pen * 9)) * s.mass * 0.2;
      const vt = Math.hypot(vx, vz) || 1, jt = Math.min(jn * 0.45, vt * s.mass * 0.2);
      this.impulse(x, y, z, (-vx / vt) * jt, jn, (-vz / vt) * jt, 0.6);
      this.py += pen * 0.15;
      if (jn > s.mass * 0.25) this.scrape = { x, y: g.y, z, v: vt };
    }
  }

  /** Apply a world-space impulse at a world point. angular scales the rotational response. */
  impulse(x, y, z, jx, jy, jz, angular = 1) {
    this.vx += jx * this.invMass; this.vy += jy * this.invMass; this.vz += jz * this.invMass;
    const ox = x - this.px, oy = y - this.py, oz = z - this.pz;
    const tx = oy * jz - oz * jy, ty = oz * jx - ox * jz, tz = ox * jy - oy * jx;
    const { fx, fy, fz, ux, uy, uz, rx, ry, rz } = this;
    const a = ((tx * fx + ty * fy + tz * fz) / this.Ix) * angular, b = ((tx * ux + ty * uy + tz * uz) / this.Iy) * angular, c = ((tx * rx + ty * ry + tz * rz) / this.Iz) * angular;
    this.wx += fx * a + ux * b + rx * c; this.wy += fy * a + uy * b + ry * c; this.wz += fz * a + uz * b + rz * c;
  }

  addNos(v) { this.nos = Math.min(1, this.nos + v); }
}
