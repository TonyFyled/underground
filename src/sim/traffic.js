// Civilian traffic. Cars follow lanes, queue at signals, keep their distance, flinch when racers arrive,
// and turn into free rigid bodies the moment somebody hits them.
import { clamp, damp, hermite, lerp, RNG, SpatialHash, wrapAngle } from '../core/math.js';
import { signalState } from '../world/citygen.js';

export const TRAFFIC_TYPES = {
  sedan: { hl: 2.35, hw: 0.9, mass: 1500, w: 5, v: 1 }, hatch: { hl: 2.03, hw: 0.88, mass: 1250, w: 4, v: 1.02 }, taxi: { hl: 2.35, hw: 0.9, mass: 1550, w: 3, v: 1.12 }, van: { hl: 2.5, hw: 0.97, mass: 2200, w: 2, v: 0.95 },
  truck: { hl: 4.1, hw: 1.2, mass: 7800, w: 1.2, v: 0.82 }, bus: { hl: 5.7, hw: 1.26, mass: 11500, w: 1.1, v: 0.8 }, cruiser: { hl: 2.47, hw: 0.96, mass: 1820, w: 0, v: 0.95 },
};
const PALETTE = [[0.5, 0.5, 0.5], [0.03, 0.03, 0.035], [0.6, 0.6, 0.58], [0.12, 0.015, 0.015], [0.02, 0.05, 0.14], [0.18, 0.18, 0.19], [0.28, 0.26, 0.21], [0.03, 0.08, 0.06]];
let uid = 1;

class Car {
  constructor(type, color) {
    const T = TRAFFIC_TYPES[type]; this.type = type; this.T = T; this.id = 't' + uid++; this.hl = T.hl; this.hw = T.hw; this.mass = T.mass; this.invMass = 1 / T.mass; this.Iy = (T.mass / 12) * (4 * T.hl * T.hl + 4 * T.hw * T.hw);
    this.color = color; this.px = this.py = this.pz = 0; this.vx = this.vz = 0; this.vy = 0; this.wy = 0; this.heading = 0; this.fx = 1; this.fz = 0; this.rx = 0; this.rz = 1; this.speed = 0; this.mode = 'lane'; this.t = 0; this.brake = 0; this.dodge = 0; this.hazard = 0; this.roll = 0; this.pitch = 0; this.hop = 0; this.hopV = 0; this._q = 0; this.ghost = 0; this.entry = null; this.kind = 'traffic'; this.horn = 0; this.passed = new Map(); this.cruise = 0.85 + Math.random() * 0.3;
  }
  axes() { this.fx = Math.cos(this.heading); this.fz = Math.sin(this.heading); this.rx = -this.fz; this.rz = this.fx; }
  impulse(x, y, z, jx, jy, jz, ang) {
    this.vx += jx * this.invMass; this.vz += jz * this.invMass; const ox = x - this.px, oz = z - this.pz; this.wy += ((oz * jx - ox * jz) / this.Iy) * ang;
    const k = Math.hypot(jx, jz) * this.invMass; if (k > 1.5) { this.mode = 'crash'; this.t = 0; this.hazard = 1; this.hopV = Math.min(3.2, Math.max(this.hopV, k * 0.28)); this.roll += clamp((jx * this.rx + jz * this.rz) * this.invMass * 0.03, -0.25, 0.25); this.pitch += clamp(-(jx * this.fx + jz * this.fz) * this.invMass * 0.02, -0.2, 0.2); } else if (this.mode === 'lane') this.dodge = clamp(this.dodge + (jx * this.rx + jz * this.rz) * this.invMass * 0.5, -1.4, 1.4);
  }
}

export class Traffic {
  constructor(world, opts = {}) {
    this.world = world; this.net = world.net; this.cars = []; this.target = opts.count ?? 26; this.allowed = opts.allowed || null; this.rng = new RNG(opts.seed || Date.now() & 0xffff); this.radius = opts.radius || 330; this.hash = new SpatialHash(32); this.tmp = []; this.g = {}; this.focus = null; this.cops = opts.cops || 0; world.traffic = this; this.spawnT = 0; this.sameWay = opts.sameWay || null;
  }
  near(x, z, r) { this.hash.query(x - r, z - r, x + r, z + r, this.tmp); return this.tmp; }

  laneOffset(e, lane) { const T = e.T; return T.median * 0.5 + (T.median > 0 ? 0.6 : 0) + T.laneW * (lane + 0.5); }
  /** Pose on an edge; dir = +1 travels a->b. Right-hand traffic. */
  poseOn(e, dir, s, off, out) {
    const P = e.pts, u = clamp((dir > 0 ? s : e.run - s) / e.run, 0, 1) * (P.length - 1), i = Math.min(P.length - 2, Math.floor(u)), t = u - i, a = P[i], b = P[i + 1], nx = lerp(a.nx, b.nx, t), nz = lerp(a.nz, b.nz, t);
    out.x = lerp(a.x, b.x, t) + nx * off * dir; out.z = lerp(a.z, b.z, t) + nz * off * dir; out.y = this.net.heightAt(e, e.ta + (dir > 0 ? s : e.run - s)); out.h = Math.atan2(-nx * dir, nz * dir); out.g = this.net.slopeAt(e, e.ta + (dir > 0 ? s : e.run - s)) * dir; return out;
  }

  spawn(first = false) {
    const R = this.rng, f = this.focus, net = this.net;
    for (let k = 0; k < 14; k++) {
      const e = R.pick(net.edges); if (e.type === 'alley' || e.run < 40 || (this.allowed && !this.allowed.has(e.idx))) continue;
      const dir = this.sameWay && this.sameWay.has(e.idx) && R.chance(0.6) ? this.sameWay.get(e.idx) : R.sign(), lane = R.int(0, e.T.lanes - 1), s = R.range(8, e.run - 8), p = this.poseOn(e, dir, s, this.laneOffset(e, lane), {});
      const d = Math.hypot(p.x - f.px, p.z - f.pz); if (d > this.radius || d < (first ? 45 : 150)) continue;
      if (!first) { const dx = (p.x - f.px) / d, dz = (p.z - f.pz) / d; if (dx * f.fx + dz * f.fz > 0.72 && d < 240) continue; }
      if (this.near(p.x, p.z, 14).some((c) => Math.hypot(c.px - p.x, c.pz - p.z) < 13)) continue;
      if (this.world.vehicles.some((v) => Math.hypot(v.px - p.x, v.pz - p.z) < 26)) continue;
      let type = 'sedan'; if (this.cops > 0 && this.cars.filter((c) => c.type === 'cruiser').length < this.cops) type = 'cruiser'; else { let w = R.next() * 16.3; for (const t in TRAFFIC_TYPES) { w -= TRAFFIC_TYPES[t].w; if (w <= 0) { type = t; break; } } }
      const c = new Car(type, type === 'taxi' ? [0.75, 0.42, 0.01] : type === 'bus' ? R.pick([[0.35, 0.03, 0.02], [0.03, 0.14, 0.2]]) : type === 'cruiser' ? [0.012, 0.013, 0.015] : R.pick(PALETTE));
      c.e = e; c.dir = dir; c.lane = type === 'bus' || type === 'truck' ? e.T.lanes - 1 : lane; c.s = s; c.turn = null; c.speed = e.T.limit * 0.6; c.next = null; this.follow(c, 0); this.cars.push(c); return c;
    }
    return null;
  }
  /** Choose what to do at the end of the current edge. */
  plan(c) {
    const n = c.dir > 0 ? c.e.B : c.e.A, opts = [];
    for (const o of n.out) { if (o.e === c.e || o.e.type === 'alley' || (this.allowed && !this.allowed.has(o.e.idx))) continue; opts.push(o); }
    if (!opts.length) { c.next = null; c.stop = true; return; }
    const d = c.dir > 0 ? c.e.dirB : c.e.dirA; let o = this.rng.pick(opts);
    for (const q of opts) { const w = q.end ? q.e.dirB : q.e.dirA; if (w[0] * -d[0] + w[1] * -d[1] > 0.8 && this.rng.chance(0.62)) o = q; }
    c.next = { e: o.e, dir: o.end ? -1 : 1, lane: Math.min(c.lane, o.e.T.lanes - 1), joint: n.joint };
  }
  follow(c, dt) {
    const p = (this.pp ||= {}); let h, y, g = 0;
    if (c.turn) {
      const t = c.turn; t.u += (c.speed * dt) / t.len; if (t.u >= 1) { c.e = t.to.e; c.dir = t.to.dir; c.lane = t.to.lane; c.s = 0.1; c.turn = null; c.next = null; return this.follow(c, 0); }
      const u = t.u, x = hermite(t.a.x, t.mx0, t.b.x, t.mx1, u), z = hermite(t.a.z, t.mz0, t.b.z, t.mz1, u), e = 0.02, x2 = hermite(t.a.x, t.mx0, t.b.x, t.mx1, u + e), z2 = hermite(t.a.z, t.mz0, t.b.z, t.mz1, u + e); p.x = x; p.z = z; h = Math.atan2(z2 - z, x2 - x); y = lerp(t.a.y, t.b.y, u);
    } else {
      c.s += c.speed * dt; if (!c.next && !c.stop) this.plan(c);
      if (c.s >= c.e.run) {
        if (!c.next) { c.s = c.e.run; c.speed = 0; } else { const a = this.poseOn(c.e, c.dir, c.e.run, this.laneOffset(c.e, c.lane), {}), b = this.poseOn(c.next.e, c.next.dir, 0, this.laneOffset(c.next.e, c.next.lane), {}), len = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z)); c.turn = { u: 0, len: len * 1.1, a, b, to: c.next, mx0: Math.cos(a.h) * len * 1.2, mz0: Math.sin(a.h) * len * 1.2, mx1: Math.cos(b.h) * len * 1.2, mz1: Math.sin(b.h) * len * 1.2 }; return this.follow(c, 0); }
      }
      this.poseOn(c.e, c.dir, c.s, this.laneOffset(c.e, c.lane) + c.dodge, p); h = p.h; y = p.y; g = p.g;
    }
    const ox = c.px, oz = c.pz; c.px = p.x; c.pz = p.z; c.py = y + 0.55; c.grade = g; c.heading = dt > 0 ? c.heading + wrapAngle(h - c.heading) * Math.min(1, dt * 9) : h; c.axes(); c.vx = Math.cos(h) * c.speed; c.vz = Math.sin(h) * c.speed; c.wy = 0; void ox; void oz;
  }

  think(c, dt) {
    const W = this.world, e = c.turn ? c.turn.to.e : c.e; let want = e.T.limit * c.cruise * c.T.v, gap = 1e9, vl = 0; if (c.turn) want = Math.min(want, 8.5); else if (c.next && !c.next.joint && c.e.run - c.s < 26) want = Math.min(want, 9 + (c.e.run - c.s) * 0.35);
    const look = 9 + c.speed * 1.9; for (const o of this.near(c.px, c.pz, look + 6)) if (o !== c) { const dx = o.px - c.px, dz = o.pz - c.pz, f = dx * c.fx + dz * c.fz, l = Math.abs(dx * c.rx + dz * c.rz); if (f > 0 && f < look + o.hl && l < c.hw + o.hw + 0.25) { const g2 = f - c.hl - o.hl; if (g2 < gap) { gap = g2; vl = Math.max(0, o.vx * c.fx + o.vz * c.fz); } } }
    let flinch = 0; for (const o of W.vehicles) {
      const dx = o.px - c.px, dz = o.pz - c.pz, d2 = dx * dx + dz * dz; if (d2 > 4900 || Math.abs(o.py - c.py) > 3) continue; const f = dx * c.fx + dz * c.fz, l = dx * c.rx + dz * c.rz, al = Math.abs(l);
      if (f > 0 && f < look + 2 && al < c.hw + o.hw + 0.3) { const g2 = f - c.hl - o.hl; if (g2 < gap) { gap = g2; vl = Math.max(0, o.vx * c.fx + o.vz * c.fz); } }
      const rvx = o.vx - c.vx, rvz = o.vz - c.vz, close = -(dx * rvx + dz * rvz) / Math.sqrt(d2 + 1), T = Math.sqrt(d2) / Math.max(close, 0.1);
      if (close > 13 && T < 1.5) { const miss = Math.abs(dx * rvz - dz * rvx) / Math.hypot(rvx, rvz); if (miss < 2.4) flinch = Math.max(flinch, (1.5 - T) * (1 - miss / 2.6)); }
      if (o.siren && d2 < 3000) flinch = Math.max(flinch, 0.5);
    }
    if (flinch > 0.1) { if (c.horn <= 0 && this.rng.chance(0.5)) { c.horn = 3; W.events.push({ type: 'horn', a: c, x: c.px, y: c.py, z: c.pz, t: W.time }); } want *= 1 - 0.5 * Math.min(1, flinch); c.dodge = damp(c.dodge, 0.95, 5 * flinch, dt); } else c.dodge = damp(c.dodge, 0, 0.8, dt); c.horn -= dt;
    if (!c.turn && c.next) { const n = c.dir > 0 ? c.e.B : c.e.A, rem = c.e.run - c.s - c.hl; if (n.signal && rem < 45 && rem > -1) { const sp = n.spokes.find((s) => s.e === c.e && s.end === (c.dir > 0 ? 1 : 0)); const st = sp ? signalState(W.time, n.idx * 3.7, sp.group || 0) : 0; if (st === 2 || (st === 1 && rem > c.speed * 1.4)) { const g2 = rem - 4.6; if (g2 < gap) { gap = Math.max(0.1, g2); vl = 0; } } } }
    if (c.stop && !c.turn) { const g2 = c.e.run - c.s - 8; if (g2 < gap) { gap = Math.max(0.1, g2); vl = 0; } }
    const a = 2.4, b = 4.2, s0 = 2.2, sStar = s0 + Math.max(0, c.speed * 1.15 + (c.speed * (c.speed - vl)) / (2 * Math.sqrt(a * b))); let acc = a * (1 - Math.pow(c.speed / Math.max(want, 0.5), 4) - (gap < 1e8 ? (sStar / Math.max(gap, 0.3)) ** 2 : 0)); acc = clamp(acc, -9, a); c.brake = acc < -1 || c.speed < 0.3 ? 1 : 0; c.speed = Math.max(0, c.speed + acc * dt);
  }

  step(dt) {
    const W = this.world, f = this.focus; if (!f) return; this.frame = (this.frame || 0) + 1;
    if (this.frame % 4 === 1) { // lane logic runs at 30 Hz
      const d4 = dt * 4; this.hash.clear(); for (const c of this.cars) this.hash.insertBox(c, c.px - c.hl, c.pz - c.hl, c.px + c.hl, c.pz + c.hl);
      for (let i = this.cars.length - 1; i >= 0; i--) { const c = this.cars[i], d = Math.hypot(c.px - f.px, c.pz - f.pz); if (d > this.radius + 60 || (c.mode === 'crash' && c.t > 14 && d > 90)) { this.cars.splice(i, 1); continue; } if (c.mode === 'lane') this.think(c, d4); }
      this.spawnT -= d4; if (this.cars.length < this.target && this.spawnT <= 0) { this.spawnT = 0.25; this.spawn(); }
      this.misses(d4);
    }
    for (const c of this.cars) { if (c.mode === 'lane') this.follow(c, dt); else this.tumble(c, dt); if (c.hop > 0 || c.hopV > 0) { c.hopV -= 9.8 * dt; c.hop = Math.max(0, c.hop + c.hopV * dt); if (c.hop === 0) c.hopV = c.hopV < -1.4 ? -c.hopV * 0.3 : 0; } }
  }
  /** Free body: sliding friction along and across the car, wall contact from the road net. */
  tumble(c, dt) {
    c.t += dt; c.axes(); let vl = c.vx * c.fx + c.vz * c.fz, vs = c.vx * c.rx + c.vz * c.rz; const air = c.hop > 0.05 ? 0.15 : 1; vl -= clamp(vl, -5.2 * dt * air, 5.2 * dt * air); vs -= clamp(vs, -7.4 * dt * air, 7.4 * dt * air); c.vx = c.fx * vl + c.rx * vs; c.vz = c.fz * vl + c.rz * vs; c.wy -= clamp(c.wy, -2.4 * dt * air, 2.4 * dt * air);
    c.px += c.vx * dt; c.pz += c.vz * dt; c.heading -= c.wy * dt; c.speed = Math.hypot(c.vx, c.vz); c.roll = damp(c.roll, 0, 2.5, dt); c.pitch = damp(c.pitch, 0, 2.5, dt); this.net.ground(c.px, c.pz, c.py + 0.7, this.g); c.py = damp(c.py, this.g.y + 0.55, 20, dt); c.brake = 1;
    this.wq ||= []; const r = c.hl + 1; this.net.wallHash.query(c.px - r, c.pz - r, c.px + r, c.pz + r, this.wq);
    for (const w of this.wq) { if (c.py < w.y0 || c.py > w.y1) continue; const d = (c.px - w.x0) * w.nx + (c.pz - w.z0) * w.nz, t = (c.px - w.x0) * w.tx + (c.pz - w.z0) * w.tz; if (t < -1 || t > w.len + 1 || d < -2) continue; const e = Math.abs(c.fx * w.nx + c.fz * w.nz) * c.hl + Math.abs(c.rx * w.nx + c.rz * w.nz) * c.hw; if (d < e) { c.px += w.nx * (e - d) * 0.6; c.pz += w.nz * (e - d) * 0.6; const vn = c.vx * w.nx + c.vz * w.nz; if (vn < 0) { c.vx -= w.nx * vn * 1.3; c.vz -= w.nz * vn * 1.3; c.wy *= 0.7; } } }
  }
  /** Close shaves at speed fill the nitrous bottle. */
  misses(dt) {
    const W = this.world; for (const v of W.vehicles) {
      const m = v.pendingMiss; if (m && W.time > m.t) { v.pendingMiss = null; if (W.time - (v.lastHit || -9) > 0.5) { v.addNos(m.on ? 0.1 : 0.065); W.events.push({ type: 'miss', a: v, on: m.on, gap: m.gap, t: W.time, x: v.px, y: v.py, z: v.pz }); } }
      if (v.speed < 20) continue; for (const c of this.near(v.px, v.pz, 9)) { const dx = c.px - v.px, dz = c.pz - v.pz, f = dx * v.fx + dz * v.fz, l = Math.abs(dx * v.rx + dz * v.rz) - v.hw - c.hw; if (Math.abs(f) > 3.2 || l > 1.25 || l < -0.3) continue; if (Math.hypot(v.vx - c.vx, v.vz - c.vz) < 12 || (c.passed.get(v.id) || -9) > W.time - 3) continue; c.passed.set(v.id, W.time); const on = v.vx * c.vx + v.vz * c.vz < 0; v.pendingMiss = { t: W.time + 0.35, c, on, gap: l }; }
    }
  }
}
