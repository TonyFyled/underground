// Small, allocation-free math helpers shared by the simulation and the renderer.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const KMH = 3.6;

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (x - a) / (b - a);
export const remap = (x, a, b, c, d) => c + (d - c) * clamp01((x - a) / (b - a));
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. */
export const damp = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);
/** Move towards a target with a maximum step. */
export const approach = (from, to, step) =>
  from < to ? Math.min(from + step, to) : Math.max(from - step, to);
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const sign = (x) => (x < 0 ? -1 : 1);
export const sq = (x) => x * x;

/** Cubic Hermite interpolation; m0/m1 are derivatives with respect to t. */
export function hermite(p0, m0, p1, m1, t) {
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
}
export function hermiteSlope(p0, m0, p1, m1, t) {
  const t2 = t * t;
  return (6 * t2 - 6 * t) * p0 + (3 * t2 - 4 * t + 1) * m0 + (-6 * t2 + 6 * t) * p1 + (3 * t2 - 2 * t) * m1;
}

/** Seeded random generator (mulberry32) with convenience helpers. */
export class RNG {
  constructor(seed = 1) { this.s = seed >>> 0; }
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  gauss() {
    const u = Math.max(1e-9, this.next()), v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  }
}

/** Stable hash to [0,1) for integer lattice coordinates. */
export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(
    lerp(hash2(xi, yi), hash2(xi + 1, yi), u),
    lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
export function fbm(x, y, oct = 4) {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * valueNoise(x, y); n += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7;
  }
  return s / n;
}

/** 1D curve defined by [x, y] knots with monotone-ish Catmull-Rom interpolation. */
export function makeCurve(knots) {
  const n = knots.length;
  const xs = knots.map((k) => k[0]), ys = knots.map((k) => k[1]);
  const m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else {
      const d0 = (ys[i] - ys[i - 1]) / (xs[i] - xs[i - 1]);
      const d1 = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
      m[i] = d0 * d1 <= 0 ? 0 : 2 / (1 / d0 + 1 / d1); // harmonic mean keeps it monotone
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const h = xs[hi] - xs[lo];
    return hermite(ys[lo], m[lo] * h, ys[hi], m[hi] * h, (x - xs[lo]) / h);
  };
}

/** Centripetal-ish Catmull-Rom through 2D points, resampled at roughly even spacing. */
export function smoothPolyline(points, spacing) {
  const n = points.length;
  if (n === 2) {
    const [a, b] = points;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(2, Math.round(len / spacing) + 1);
    return Array.from({ length: k }, (_, i) => [lerp(a[0], b[0], i / (k - 1)), lerp(a[1], b[1], i / (k - 1))]);
  }
  const dense = [];
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i], p2 = points[i + 1];
    const p0 = i > 0 ? points[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3 = i < n - 2 ? points[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const d01 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) || 1e-3;
    const d12 = Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) || 1e-3;
    const d23 = Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1])) || 1e-3;
    const tan = (k) => {
      const m1 = d12 * ((p1[k] - p0[k]) / d01 - (p2[k] - p0[k]) / (d01 + d12) + (p2[k] - p1[k]) / d12);
      const m2 = d12 * ((p2[k] - p1[k]) / d12 - (p3[k] - p1[k]) / (d12 + d23) + (p3[k] - p2[k]) / d23);
      return [m1, m2];
    };
    const tx = tan(0), ty = tan(1);
    const steps = 24;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([hermite(p1[0], tx[0], p2[0], tx[1], t), hermite(p1[1], ty[0], p2[1], ty[1], t)]);
    }
  }
  dense.push(points[n - 1].slice());
  return resample(dense, spacing);
}

export function resample(poly, spacing) {
  const cum = [0];
  for (let i = 1; i < poly.length; i++)
    cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = cum[cum.length - 1];
  const k = Math.max(2, Math.round(total / spacing) + 1);
  const out = [];
  let j = 0;
  for (let i = 0; i < k; i++) {
    const s = (total * i) / (k - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = clamp01((s - cum[j]) / (cum[j + 1] - cum[j] || 1));
    out.push([lerp(poly[j][0], poly[j + 1][0], t), lerp(poly[j][1], poly[j + 1][1], t)]);
  }
  return out;
}

export function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Uniform 2D hash grid storing arbitrary items; used for every broad-phase in the game. */
export class SpatialHash {
  constructor(cell = 32) { this.cell = cell; this.map = new Map(); }
  key(ix, iz) { return (ix + 4096) * 8192 + (iz + 4096); }
  insertBox(item, x0, z0, x1, z1) {
    const c = this.cell;
    for (let ix = Math.floor(x0 / c); ix <= Math.floor(x1 / c); ix++)
      for (let iz = Math.floor(z0 / c); iz <= Math.floor(z1 / c); iz++) {
        const k = this.key(ix, iz);
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(item);
      }
  }
  cellAt(x, z) { return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))); }
  /** Collect unique items around a box into `out`; items need a numeric `_q` stamp field. */
  query(x0, z0, x1, z1, out) {
    const c = this.cell, stamp = ++SpatialHash.stamp;
    out.length = 0;
    for (let ix = Math.floor(x0 / c); ix <= Math.floor(x1 / c); ix++)
      for (let iz = Math.floor(z0 / c); iz <= Math.floor(z1 / c); iz++) {
        const list = this.map.get(this.key(ix, iz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          if (it._q !== stamp) { it._q = stamp; out.push(it); }
        }
      }
    return out;
  }
  clear() { this.map.clear(); }
}
SpatialHash.stamp = 0;
