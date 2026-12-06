// Contact resolution: cars against walls, cars against cars (and traffic), cars against props.
// Contacts are found in the ground plane and solved as real impulses on the 3D bodies.
import { clamp, SpatialHash } from '../core/math.js';

const near = [];
// Perimeter sample points as fractions of the half extents (rounded corners).
const RIM = [
  [0.98, -0.8], [0.98, 0.8], [1, 0], [0.88, -1], [0.88, 1], [0.35, -1], [0.35, 1],
  [-0.3, -1], [-0.3, 1], [-0.9, -1], [-0.9, 1], [-0.99, -0.8], [-0.99, 0.8], [-1, 0],
];

/** Solve a single contact. Normal points towards body A. Returns the normal impulse. */
function solve(a, b, x, y, z, nx, nz, e, mu, ang) {
  const ax = x - a.px, az = z - a.pz;
  let rvx = a.vx + a.wy * az, rvz = a.vz - a.wy * ax;
  let bx = 0, bz = 0;
  if (b) {
    bx = x - b.px; bz = z - b.pz;
    rvx -= b.vx + b.wy * bz; rvz -= b.vz - b.wy * bx;
  }
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return 0;
  const can = ax * nz - az * nx, cbn = b ? bx * nz - bz * nx : 0;
  const k = a.invMass + (can * can * ang) / a.Iy + (b ? b.invMass + (cbn * cbn * ang) / b.Iy : 0);
  const j = (-(1 + (vn < -2.5 ? e : 0)) * vn) / k;
  const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz;
  const jt = clamp(-vt / k, -mu * j, mu * j);
  const ix = nx * j + tx * jt, iz = nz * j + tz * jt;
  a.impulse(x, y, z, ix, 0, iz, ang);
  if (b) b.impulse(x, y, z, -ix, 0, -iz, ang);
  return j;
}

/** Cars against static one-sided walls. */
export function collideWalls(v, hash, emit) {
  const r = v.hl + 1.2;
  hash.query(v.px - r, v.pz - r, v.px + r, v.pz + r, near);
  if (!near.length) return;
  // Flattened body axes keep the footprint sensible when the car pitches.
  for (let i = 0; i < near.length; i++) {
    const w = near[i];
    if (v.py < w.y0 || v.py > w.y1) continue;
    const cx = v.px - w.x0, cz = v.pz - w.z0;
    const sc = cx * w.nx + cz * w.nz;
    if (sc > r || sc < -2.2) continue;
    let deepest = 0, px = 0, pz = 0, n = 0, sx = 0, sz = 0;
    for (let k = 0; k < RIM.length; k++) {
      const lx = RIM[k][0] * v.hl, lz = RIM[k][1] * v.hw;
      const x = v.px + v.fx * lx + v.rx * lz, z = v.pz + v.fz * lx + v.rz * lz;
      const dx = x - w.x0, dz = z - w.z0, t = dx * w.tx + dz * w.tz;
      if (t < -0.05 || t > w.len + 0.05) continue;
      const d = dx * w.nx + dz * w.nz;
      if (d < 0.04) { n++; sx += x; sz += z; if (d < deepest) { deepest = d; px = x; pz = z; } }
    }
    if (!n) continue;
    px = sx / n; pz = sz / n;
    const into = -(v.vx * w.nx + v.vz * w.nz), along = Math.abs(v.vx * w.tx + v.vz * w.tz);
    const j = solve(v, null, px, v.py - 0.02, pz, w.nx, w.nz, 0.24, 0.16, 0.5);
    if (deepest < 0) { v.px -= w.nx * deepest * 0.9; v.pz -= w.nz * deepest * 0.9; }
    if (j > 0 && emit) emit('wall', v, null, px, v.py - 0.1, pz, w.nx, w.nz, j, into, along, w.kind);
  }
}

const ca = new Float64Array(8), cb = new Float64Array(8);
function corners(v, out) {
  for (let i = 0; i < 4; i++) {
    const lx = (i & 1 ? 1 : -1) * v.hl, lz = (i & 2 ? 1 : -1) * v.hw;
    out[i * 2] = v.px + v.fx * lx + v.rx * lz; out[i * 2 + 1] = v.pz + v.fz * lx + v.rz * lz;
  }
}

/** Oriented box against oriented box in the ground plane. */
export function collideCars(a, b, emit) {
  const dx = a.px - b.px, dz = a.pz - b.pz, R = a.hl + b.hl;
  if (dx * dx + dz * dz > R * R || Math.abs(a.py - b.py) > 1.5) return 0;
  if (a.ghost > 0 || b.ghost > 0) return 0;
  let best = 1e9, nx = 0, nz = 0;
  for (let i = 0; i < 4; i++) {
    const o = i < 2 ? a : b;
    let ax = i & 1 ? o.rx : o.fx, az = i & 1 ? o.rz : o.fz;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    const ra = a.hl * Math.abs(a.fx * ax + a.fz * az) + a.hw * Math.abs(a.rx * ax + a.rz * az);
    const rb = b.hl * Math.abs(b.fx * ax + b.fz * az) + b.hw * Math.abs(b.rx * ax + b.rz * az);
    const d = dx * ax + dz * az, pen = ra + rb - Math.abs(d);
    if (pen <= 0) return 0;
    if (pen < best) { best = pen; const s = d < 0 ? -1 : 1; nx = ax * s; nz = az * s; }
  }
  // Contact point: average of corners inside the other box, else midpoint of the centres.
  corners(a, ca); corners(b, cb);
  let n = 0, x = 0, z = 0;
  for (let i = 0; i < 4; i++) {
    let ox = ca[i * 2] - b.px, oz = ca[i * 2 + 1] - b.pz;
    if (Math.abs(ox * b.fx + oz * b.fz) < b.hl + 0.05 && Math.abs(ox * b.rx + oz * b.rz) < b.hw + 0.05) { x += ca[i * 2]; z += ca[i * 2 + 1]; n++; }
    ox = cb[i * 2] - a.px; oz = cb[i * 2 + 1] - a.pz;
    if (Math.abs(ox * a.fx + oz * a.fz) < a.hl + 0.05 && Math.abs(ox * a.rx + oz * a.rz) < a.hw + 0.05) { x += cb[i * 2]; z += cb[i * 2 + 1]; n++; }
  }
  if (n) { x /= n; z /= n; } else { x = (a.px + b.px) / 2; z = (a.pz + b.pz) / 2; }
  const im = a.invMass + b.invMass, corr = Math.min(best, 0.6) * 0.55;
  a.px += (nx * corr * a.invMass) / im; a.pz += (nz * corr * a.invMass) / im;
  b.px -= (nx * corr * b.invMass) / im; b.pz -= (nz * corr * b.invMass) / im;
  const rel = -((a.vx - b.vx) * nx + (a.vz - b.vz) * nz);
  const y = Math.min(a.py, b.py) + 0.04;
  const j = solve(a, b, x, y, z, nx, nz, 0.16, 0.22, 0.62);
  if (j > 0 && emit) emit('car', a, b, x, y, z, nx, nz, j, rel, 0, '');
  return j;
}

/** Breakable street furniture: a light mass that is swept along and slows the car a little. */
export class PropField {
  constructor() { this.hash = new SpatialHash(24); this.list = []; this.flying = []; }
  add(p) {
    p._q = 0; p.hit = false; p.t = 0; this.list.push(p);
    this.hash.insertBox(p, p.x - p.r, p.z - p.r, p.x + p.r, p.z + p.r);
  }
  collide(v, emit) {
    const r = v.hl + 0.6;
    this.hash.query(v.px - r, v.pz - r, v.px + r, v.pz + r, near);
    for (let i = 0; i < near.length; i++) {
      const p = near[i];
      if (p.hit || Math.abs(p.y - (v.py - v.spec.cg)) > 1.6) continue;
      const ox = p.x - v.px, oz = p.z - v.pz;
      if (Math.abs(ox * v.fx + oz * v.fz) > v.hl + p.r || Math.abs(ox * v.rx + oz * v.rz) > v.hw + p.r) continue;
      if (v.speed < 2) continue;
      const k = p.m / (p.m + v.mass);
      p.hit = true; p.t = 0;
      p.vx = v.vx * 1.05 + (Math.random() - 0.5) * 2; p.vz = v.vz * 1.05 + (Math.random() - 0.5) * 2;
      p.vy = 1.5 + v.speed * 0.1 * Math.random(); p.ox = 0; p.oy = 0; p.oz = 0; p.ax = 0; p.az = 0;
      const l = Math.hypot(p.vx, p.vz) || 1;
      p.spin = clamp(v.speed * 0.28, 1, 9); p.axx = -p.vz / l; p.axz = p.vx / l; p.ang = 0;
      v.vx *= 1 - k; v.vz *= 1 - k;
      this.flying.push(p);
      if (emit) emit('prop', v, null, p.x, p.y + 0.6, p.z, -p.vx / l, -p.vz / l, p.m * v.speed, v.speed, 0, p.type);
    }
  }
  step(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const p = this.flying[i];
      p.t += dt;
      p.vy -= 9.81 * dt; p.ox += p.vx * dt; p.oy += p.vy * dt; p.oz += p.vz * dt;
      p.ang += p.spin * dt;
      if (p.oy < 0) { p.oy = 0; p.vy = Math.abs(p.vy) > 1.2 ? -p.vy * 0.35 : 0; p.vx *= 0.72; p.vz *= 0.72; p.spin *= 0.5; if (p.vy === 0) p.ang += (Math.PI / 2 - (p.ang % Math.PI)) * 0.2; }
      if (p.t > 14) { p.hit = false; p.ox = p.oy = p.oz = p.ang = 0; this.flying.splice(i, 1); }
    }
  }
  reset() { for (const p of this.flying) { p.hit = false; p.ox = p.oy = p.oz = p.ang = 0; } this.flying.length = 0; }
}
