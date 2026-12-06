// A race route through the city: reference path, drivable corridor, racing line and barriers.
import { clamp, lerp, smoothPolyline, resample, hermite } from '../core/math.js';

const DS = 4;

export class Track {
  /** def: { id, name, nodes: [ids], loop, laps, start } */
  constructor(net, def) {
    this.net = net; this.def = def; this.id = def.id; this.name = def.name; this.loop = !!def.loop;
    this.buildPath();
    this.buildGates();
    this.measure();
    this.optimise();
    this.profile();
    if (def.cuts) this.cutPaths = def.cuts.map((c, i) => this.buildCut(c, i)).filter(Boolean);
  }

  /** A short alternative route between two points of the main loop. */
  buildCut(c, id) {
    const N = this.def.nodes, i = N.indexOf(c.nodes[0]), j = N.indexOf(c.nodes[1]); if (i < 0 || j < 0) return null;
    const a = Math.min(i, j), b = Math.max(i, j), A = this.net.nodeById.get(N[a]), B = this.net.nodeById.get(N[b]), t = new Track(this.net, { id: `${this.id}-cut${id}`, name: 'cut', loop: false, nodes: [N[(a - 2 + N.length) % N.length], N[(a - 1 + N.length) % N.length], N[a], N[b], N[(b + 1) % N.length], N[(b + 2) % N.length]], open: this.def.open });
    const o = this.project(A.x, A.z, -1, {}), q = t.project(B.x, B.z, -1, {}); return { id, track: t, sIn: o.s, run: t.project(A.x, A.z, -1, {}).s, len: q.s + 34 };
  }

  /** Fill in intermediate intersections with the shortest street route. */
  expand(ids) {
    const out = [ids[0]], n = this.loop ? ids.length : ids.length - 1;
    for (let i = 0; i < n; i++) {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      const direct = this.net.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      const path = direct ? [a, b] : shortestPath(this.net, a, b, (e) => e.type === 'alley');
      out.push(...path.slice(1));
    }
    if (this.loop) out.pop();
    return out;
  }
  findEdge(a, b) {
    const e = this.net.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    if (!e) throw new Error(`track ${this.id}: no road ${a}-${b}`);
    return { e, rev: e.a !== a };
  }

  buildPath() {
    this.def = { ...this.def, nodes: this.expand(this.def.nodes) };
    const ids = this.def.nodes, legs = [];
    const n = this.loop ? ids.length : ids.length - 1;
    for (let i = 0; i < n; i++) legs.push(this.findEdge(ids[i], ids[(i + 1) % ids.length]));
    this.legs = legs;
    const raw = []; // [x, z, y, edgeIdx]
    const legPts = legs.map(({ e, rev }) => {
      const off = e.T.median > 0 ? (e.hw + e.T.median / 2) / 2 : 0;
      const P = rev ? [...e.pts].reverse() : e.pts, s = rev ? -1 : 1;
      return P.map((p) => [p.x + p.nx * s * off, p.z + p.nz * s * off, p.h]);
    });
    legs.forEach((leg, i) => {
      const P = legPts[i];
      for (const p of P) raw.push([p[0], p[1], p[2], leg.e.idx]);
      const next = this.loop ? (i + 1) % legs.length : i + 1;
      if (next >= legs.length) return;
      // Sweep through the junction with a Hermite curve matched to both roads.
      const Q = legPts[next], a = P[P.length - 1], a0 = P[P.length - 2], b = Q[0], b1 = Q[1];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 3) return;
      const la = Math.hypot(a[0] - a0[0], a[1] - a0[1]), lb = Math.hypot(b1[0] - b[0], b1[1] - b[1]);
      const k = d * 1.25, steps = Math.max(2, Math.round(d / 3));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        raw.push([
          hermite(a[0], ((a[0] - a0[0]) / la) * k, b[0], ((b1[0] - b[0]) / lb) * k, t),
          hermite(a[1], ((a[1] - a0[1]) / la) * k, b[1], ((b1[1] - b[1]) / lb) * k, t),
          lerp(a[2], b[2], t), -1,
        ]);
      }
    });
    if (this.loop) raw.push(raw[0].slice());
    // Even resampling by arc length.
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    let total = cum[cum.length - 1];
    const N = Math.round(total / DS) + (this.loop ? 0 : 1);
    const ds = this.loop ? total / N : total / (N - 1);
    const arr = () => new Float32Array(N);
    Object.assign(this, { N, ds, length: total, x: arr(), z: arr(), y: arr(), nx: arr(), nz: arr(), L: arr(), R: arr(), line: arr(), k: arr(), v: arr(), road: new Int16Array(N) });
    // Rotate loops so that s = 0 sits part-way down the first leg.
    const shift = this.loop ? (this.def.start ?? 0.5) * (cum[legPts[0].length - 1] || 0) : 0;
    let j = 0;
    const sample = (s) => {
      if (this.loop) { s = ((s % total) + total) % total; }
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
      const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
      return [lerp(raw[lo][0], raw[hi][0], t), lerp(raw[lo][1], raw[hi][1], t), lerp(raw[lo][2], raw[hi][2], t), raw[lo][3]];
    };
    for (let i = 0; i < N; i++) { const p = sample(i * ds + shift); this.x[i] = p[0]; this.z[i] = p[1]; this.y[i] = p[2]; this.road[i] = p[3]; }
    // Light smoothing removes kinks at joints.
    for (let it = 0; it < 3; it++) {
      const X = this.x.slice(), Z = this.z.slice();
      for (let i = 0; i < N; i++) {
        const a = this.wrap(i - 1), b = this.wrap(i + 1);
        this.x[i] = X[i] * 0.5 + (X[a] + X[b]) * 0.25; this.z[i] = Z[i] * 0.5 + (Z[a] + Z[b]) * 0.25;
      }
    }
    for (let i = 0; i < N; i++) {
      const a = this.wrap(i - 1), b = this.wrap(i + 1);
      const tx = this.x[b] - this.x[a], tz = this.z[b] - this.z[a], l = Math.hypot(tx, tz) || 1;
      this.nx[i] = -tz / l; this.nz[i] = tx / l;
    }
  }
  wrap(i) { const N = this.N; return this.loop ? ((i % N) + N) % N : clamp(i, 0, N - 1); }

  /** Barriers across every side street that is not part of the route. */
  buildGates() {
    this.gates = [];
    const used = new Set(this.legs.map((l) => l.e.idx)), open = new Set((this.def.open || []).map((p) => this.findEdge(p[0], p[1]).e.idx));
    const ids = this.loop ? this.def.nodes : this.def.nodes.slice(1, -1);
    const seen = new Set();
    for (const id of ids) {
      const n = this.net.nodeById.get(id);
      for (const s of n.spokes) {
        if (n.joint || used.has(s.e.idx) || open.has(s.e.idx)) continue;
        const key = s.e.idx + ':' + s.end;
        if (seen.has(key)) continue;
        seen.add(key);
        const P = s.e.pts, p = s.end ? P[P.length - 1] : P[0], sg = s.end ? -1 : 1, w = s.e.hw + s.e.T.walk;
        const bx = p.x + s.dx * 1.5, bz = p.z + s.dz * 1.5;
        // Wall normal faces the junction.
        this.gates.push({ x0: bx - p.nx * w, z0: bz - p.nz * w, x1: bx + p.nx * w, z1: bz + p.nz * w, nx: -s.dx, nz: -s.dz, y: p.h, cx: n.x, cz: n.z, w: w * 2, node: n });
      }
    }
    if (!this.loop) {
      for (const end of [0, 1]) { // close the street behind the start and past the finish
        const id = this.def.nodes[end ? this.def.nodes.length - 1 : 0], n = this.net.nodeById.get(id);
        for (const s of n.spokes) {
          if (n.joint || used.has(s.e.idx)) continue;
          const P = s.e.pts, p = s.end ? P[P.length - 1] : P[0], w = s.e.hw + s.e.T.walk;
          const bx = p.x + s.dx * 1.5, bz = p.z + s.dz * 1.5;
          this.gates.push({ x0: bx - p.nx * w, z0: bz - p.nz * w, x1: bx + p.nx * w, z1: bz + p.nz * w, nx: -s.dx, nz: -s.dz, y: p.h, cx: n.x, cz: n.z, w: w * 2, node: n });
        }
      }
    }
    this.gateWalls = this.gates.map((g) => {
      let { x0, z0, x1, z1 } = g;
      const l = Math.hypot(x1 - x0, z1 - z0);
      let tx = (x1 - x0) / l, tz = (z1 - z0) / l;
      if (tz * g.nx - tx * g.nz < 0) { [x0, z0, x1, z1] = [x1, z1, x0, z0]; tx = -tx; tz = -tz; }
      return { _q: 0, x0, z0, x1, z1, tx, tz, len: l, nx: g.nx, nz: g.nz, y0: g.y - 1, y1: g.y + 5, kind: 'gate' };
    });
  }

  measure() {
    const near = [], gates = this.gateWalls;
    const cast = (x, z, y, dx, dz) => {
      let best = 22;
      this.net.limits.query(Math.min(x, x + dx * 22), Math.min(z, z + dz * 22), Math.max(x, x + dx * 22), Math.max(z, z + dz * 22), near);
      const test = (s, sy) => {
        if (Math.abs(sy - y) > 4) return;
        const ex = s.x1 - s.x0, ez = s.z1 - s.z0, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) return;
        const t = ((s.x0 - x) * ez - (s.z0 - z) * ex) / den, u = ((s.x0 - x) * dz - (s.z0 - z) * dx) / den;
        if (t > 0.05 && u >= -0.01 && u <= 1.01 && t < best) best = t;
      };
      for (const s of near) test(s, s.y);
      for (const g of gates) test(g, g.y0 + 1);
      return best;
    };
    for (let i = 0; i < this.N; i++) {
      this.R[i] = cast(this.x[i], this.z[i], this.y[i], this.nx[i], this.nz[i]);
      this.L[i] = cast(this.x[i], this.z[i], this.y[i], -this.nx[i], -this.nz[i]);
    }
    // Junction mouths read as huge gaps; keep the corridor from flaring suddenly.
    for (const W of [this.L, this.R]) {
      for (let pass = 0; pass < 2; pass++) {
        const step = 0.9;
        for (let i = 0; i < this.N * 2; i++) { const a = this.wrap(i), b = this.wrap(i - 1); W[a] = Math.min(W[a], W[b] + step); }
        for (let i = this.N * 2; i >= 0; i--) { const a = this.wrap(i), b = this.wrap(i + 1); W[a] = Math.min(W[a], W[b] + step); }
      }
      for (let i = 0; i < this.N; i++) W[i] = Math.max(2.2, W[i]);
    }
  }

  /** Minimum-curvature racing line: multi-resolution biharmonic relaxation on lateral offsets. */
  optimise() {
    const { N, line, x, z, nx, nz, L, R } = this, M = 1.7;
    const lo = new Float32Array(N), hi = new Float32Array(N);
    for (let i = 0; i < N; i++) { lo[i] = Math.min(0, -L[i] + M); hi[i] = Math.max(0, R[i] - M); line[i] = 0; }
    const px = (i) => x[i] + nx[i] * line[i], pz = (i) => z[i] + nz[i] * line[i];
    for (let h = 16; h >= 1; h >>= 1) {
      const iters = h >= 8 ? 500 : h >= 2 ? 260 : 120;
      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < N; i += h) {
          const a = this.wrap(i - h), b = this.wrap(i + h), c = this.wrap(i - 2 * h), d = this.wrap(i + 2 * h);
          if (!this.loop && (i - 2 * h < 0 || i + 2 * h >= N)) continue;
          // Blend of least curvature with a little shortest-path tension.
          const mx = (4 * (px(a) + px(b)) - px(c) - px(d)) / 6, mz = (4 * (pz(a) + pz(b)) - pz(c) - pz(d)) / 6;
          const sx = (px(a) + px(b)) / 2, sz = (pz(a) + pz(b)) / 2, w = 0.012;
          const t = (mx + (sx - mx) * w - x[i]) * nx[i] + (mz + (sz - mz) * w - z[i]) * nz[i];
          line[i] = clamp(line[i] + (t - line[i]) * 1.25, lo[i], hi[i]);
        }
      }
      if (h > 1) for (let i = 0; i < N; i += h) { // prolong to the next finer level
        const b = this.wrap(i + h), m = h >> 1, j = i + m;
        if (j < N) line[j] = clamp((line[i] + line[b]) / 2, lo[j], hi[j]);
      }
    }
  }

  /** Curvature of the racing line and a reference speed profile for a ~1.45 g car. */
  profile() {
    const { N, k, v } = this;
    for (let i = 0; i < N; i++) k[i] = this.curvature(i, 2);
    this.kMax = new Float32Array(N);
    for (let i = 0; i < N; i++) { let m = 0; for (let o = -2; o <= 2; o++) m = Math.max(m, Math.abs(k[this.wrap(i + o)]) * (Math.abs(o) === 2 ? 0.92 : 1)); this.kMax[i] = m; }
    for (let i = 0; i < N; i++) v[i] = Math.min(82, Math.sqrt(14 / Math.max(1e-4, Math.abs(k[i]))));
    for (let i = N * 2; i >= 0; i--) { const a = this.wrap(i), b = this.wrap(i + 1); v[a] = Math.min(v[a], Math.sqrt(v[b] * v[b] + 2 * 11.5 * this.ds)); }
    for (let i = 0; i < N * 2; i++) { const a = this.wrap(i), b = this.wrap(i - 1); const acc = Math.max(0.6, Math.min(9, 300 / Math.max(v[b], 8)) - v[b] * v[b] * 0.00045); v[a] = Math.min(v[a], Math.sqrt(v[b] * v[b] + 2 * acc * this.ds)); }
    let t = 0;
    for (let i = 0; i < N; i++) t += this.ds / v[i];
    this.refTime = t;
    this.findCorners();
  }
  /** Group tight stretches into named corners used by tactics, memory and callouts. */
  findCorners() {
    const { N, k } = this, lim = 1 / 95;
    this.corners = [];
    let cur = null;
    for (let i = 0; i < N; i++) {
      const c = Math.abs(k[i]) > lim ? Math.sign(k[i]) : 0;
      if (cur && (c === cur.dir || (!c && i - cur.last < 5))) { if (c) cur.last = i; if (Math.abs(k[i]) > cur.k) { cur.k = Math.abs(k[i]); cur.apex = i; } }
      else { if (cur && !c) { this.corners.push(cur); cur = null; } if (c) { if (cur) this.corners.push(cur); cur = { i0: i, last: i, apex: i, k: Math.abs(k[i]), dir: c }; } }
    }
    if (cur) this.corners.push(cur);
    this.corners = this.corners.filter((c) => (c.last - c.i0) * this.ds > 10);
    this.corners.forEach((c, n) => { c.id = n; c.s0 = c.i0 * this.ds; c.s1 = c.last * this.ds; c.sa = c.apex * this.ds; c.vmin = Math.sqrt(13.5 / c.k); });
    this.nextCorner = new Int16Array(N).fill(-1);
    if (!this.corners.length) return;
    for (let i = 0; i < N; i++) {
      let best = -1, bd = 1e9;
      for (const c of this.corners) { let d = c.last - i; if (d < 0) { if (!this.loop) continue; d += N; } if (d < bd) { bd = d; best = c.id; } }
      this.nextCorner[i] = best;
    }
  }
  curvature(i, h) {
    const a = this.wrap(i - h), b = this.wrap(i + h), { x, z, nx, nz, line } = this;
    return curv(x[a] + nx[a] * line[a], z[a] + nz[a] * line[a], x[i] + nx[i] * line[i], z[i] + nz[i] * line[i], x[b] + nx[b] * line[b], z[b] + nz[b] * line[b]);
  }

  /** Project a world position to track coordinates near a hint index. out: i, s, d */
  project(px, pz, hint, out, span = 14) {
    const { N, x, z, ds } = this;
    let best = 1e18, bi = 0;
    if (hint < 0) {
      for (let i = 0; i < N; i++) { const a = x[i] - px, b = z[i] - pz, q = a * a + b * b; if (q < best) { best = q; bi = i; } }
    } else {
      for (let o = -span; o <= span; o++) { const i = this.wrap(hint + o), a = x[i] - px, b = z[i] - pz, q = a * a + b * b; if (q < best) { best = q; bi = i; } }
    }
    const ox = px - x[bi], oz = pz - z[bi];
    const tx = this.nz[bi], tz = -this.nx[bi];
    const f = ox * tx + oz * tz;
    out.i = bi; out.s = bi * ds + f; out.d = ox * this.nx[bi] + oz * this.nz[bi]; out.dist = Math.sqrt(best);
    if (this.loop) { if (out.s < 0) out.s += this.length; else if (out.s >= this.length) out.s -= this.length; }
    return out;
  }
  /** Interpolated value of a per-sample array at distance s. */
  at(A, s) {
    let f = s / this.ds; const i = Math.floor(f); f -= i;
    const a = this.wrap(i), b = this.wrap(i + 1);
    return A[a] + (A[b] - A[a]) * f;
  }
  point(s, d, out) {
    out.x = this.at(this.x, s) + this.at(this.nx, s) * d; out.z = this.at(this.z, s) + this.at(this.nz, s) * d; out.y = this.at(this.y, s);
    return out;
  }
  headingAt(s) { const i = this.wrap(Math.floor(s / this.ds)); return Math.atan2(-this.nx[i], this.nz[i]); }
  /** Signed distance from a to b along the track. */
  gap(a, b) {
    let d = b - a;
    if (this.loop) { if (d > this.length / 2) d -= this.length; else if (d < -this.length / 2) d += this.length; }
    return d;
  }
}

export function shortestPath(net, from, to, avoid = null) {
  const dist = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
  while (open.size) {
    let u = null;
    for (const k of open) if (u === null || dist.get(k) < dist.get(u)) u = k;
    open.delete(u);
    if (u === to) break;
    const n = net.nodeById.get(u);
    for (const o of n.out) {
      if (avoid && avoid(o.e)) continue;
      const v = o.end ? o.e.a : o.e.b, d = dist.get(u) + o.e.len * (o.e.type === 'alley' ? 1.6 : 1);
      if (!dist.has(v) || d < dist.get(v)) { dist.set(v, d); prev.set(v, u); open.add(v); }
    }
  }
  if (!dist.has(to)) throw new Error(`no route ${from} -> ${to}`);
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}

/** Signed curvature of three points; positive bends right (towards +z from +x). */
export function curv(ax, az, bx, bz, cx, cz) {
  const abx = bx - ax, abz = bz - az, bcx = cx - bx, bcz = cz - bz, acx = cx - ax, acz = cz - az;
  const d = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(acx, acz);
  return d < 1e-6 ? 0 : (2 * (abx * bcz - abz * bcx)) / d;
}

export const TRACKS = [
  { id: 'kanto', name: 'Kanto Circuit', area: 'Lantern District', loop: true, laps: 3, nodes: ['c2r4', 'c4r4', 'c4r5', 'c2r5'], open: [['S1a', 'S1b']],
    cuts: [{ nodes: ['S1a', 'S1b'] }], blurb: 'Tight neon blocks, four hard corners and one alley nobody is supposed to use.' },
  { id: 'crown', name: 'Crown Circuit', area: 'Downtown', loop: true, laps: 2, nodes: ['c4r2', 'c6r1', 'c7r1', 'c7r3', 'c4r3'], open: [['S2a', 'S2b']],
    cuts: [{ nodes: ['S2a', 'S2b'] }], blurb: 'Up Broadway, down Quarry, home under the Skyway pillars.' },
  { id: 'heights', name: 'Heights Serpentine', area: 'The Heights', loop: true, laps: 3, nodes: ['c4r2', 'c4r1', 'c3r0', 'c2r0', 'c2r1', 'c3r1', 'c3r2'],
    blurb: 'Climb to Signal Hill, thread the serpentine, then fly back down the steps.' },
  { id: 'canal', name: 'Canal Run', area: 'The Quays', loop: true, laps: 2, nodes: ['c3r5', 'c4r5', 'c4r6', 'c6r6', 'c6r5', 'c5r4', 'c3r4'], open: [['S3a', 'S3b']],
    cuts: [{ nodes: ['S3a', 'S3b'] }], blurb: 'Two humpback bridges and a plaza diagonal that rewards commitment.' },
  { id: 'tunnel', name: 'Tunnel Vision', area: 'Signal Hill', loop: true, laps: 2, nodes: ['RN1', 'RN2', 'c5r0', 'c3r0', 'c1r0'],
    blurb: 'Flat out through the hill, then back along the ridge.' },
  { id: 'harbor', name: 'Harbor Grand', area: 'Port Halden', loop: true, laps: 2, nodes: ['RS1', 'RS2', 'c7r8', 'c4r8', 'c1r8'],
    blurb: 'A mile of suspension bridge with the whole skyline watching.' },
  { id: 'skyway', name: 'Skyway Express', area: 'City Centre', loop: true, laps: 1, nodes: ['RW2', 'SW1', 'RE2', 'RE3', 'c8r5', 'c0r5', 'RW3'],
    blurb: 'Six kilometres: elevated expressway out, canal quays back.' },
  { id: 'loop', name: 'The Loop', area: 'Expressway', loop: true, laps: 1, nodes: ['RW2', 'RW1', 'RN1', 'RN2', 'RN3', 'RE1', 'RE2', 'RE3', 'RS2', 'RS1', 'RW3'],
    blurb: 'One lap of everything. Slipstream or lose.' },
  { id: 'crosstown', name: 'Crosstown Sprint', area: 'Docks to Heights', loop: false, laps: 1, nodes: ['c2r8', 'c2r7', 'c3r6', 'c3r5', 'c3r4', 'c4r4', 'c4r2', 'c6r1', 'c7r1', 'c7r0', 'c8r0', 'RN3'],
    blurb: 'Point to point from the docks to the northern Loop.' },
];
