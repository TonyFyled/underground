// Tiny triangle-soup toolkit used by the procedural modellers: build, clip by a field, merge, export.
import * as THREE from 'three';

/** Non-indexed triangles. Each vertex: pos(3) nor(3) uv(2) + one free channel. */
export class Soup {
  constructor() { this.p = []; this.n = []; this.t = []; this.a = []; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, u = 0, v = 0, a = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.t.push(u, v); this.a.push(a); }
  copyVert(s, i) {
    this.p.push(s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]); this.n.push(s.n[i * 3], s.n[i * 3 + 1], s.n[i * 3 + 2]);
    this.t.push(s.t[i * 2], s.t[i * 2 + 1]); this.a.push(s.a[i]);
  }
  append(s) { for (const k of ['p', 'n', 't', 'a']) { const A = this[k], B = s[k]; for (let i = 0; i < B.length; i++) A.push(B[i]); } return this; }
  /** Flat or given-normal triangle. */
  tri(a, b, c, n = null, tag = 0) {
    if (!n) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    }
    this.vert(...a, ...n, 0, 0, tag); this.vert(...b, ...n, 1, 0, tag); this.vert(...c, ...n, 0, 1, tag);
  }
  quad(a, b, c, d, n = null, tag = 0) { this.tri(a, b, c, n, tag); this.tri(a, c, d, n, tag); }
  mirrorZ() {
    const o = new Soup(), n = this.count;
    for (let i = 0; i < n; i += 3) for (const k of [0, 2, 1]) {
      const j = i + k;
      o.vert(this.p[j * 3], this.p[j * 3 + 1], -this.p[j * 3 + 2], this.n[j * 3], this.n[j * 3 + 1], -this.n[j * 3 + 2], this.t[j * 2], this.t[j * 2 + 1], this.a[j]);
    }
    return o;
  }
  withMirror() { const m = this.mirrorZ(); return this.append(m); }
  transform(m) {
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < this.p.length; i += 3) {
      v.set(this.p[i], this.p[i + 1], this.p[i + 2]).applyMatrix4(m); this.p[i] = v.x; this.p[i + 1] = v.y; this.p[i + 2] = v.z;
      v.set(this.n[i], this.n[i + 1], this.n[i + 2]).applyMatrix3(nm).normalize(); this.n[i] = v.x; this.n[i + 1] = v.y; this.n[i + 2] = v.z;
    }
    return this;
  }
  tag(v) { this.a.fill(v); return this; }
  addGeometry(g, m = null, tag = 0) {
    const q = g.index ? g.toNonIndexed() : g, s = new Soup();
    s.p = Array.from(q.attributes.position.array); s.n = Array.from(q.attributes.normal.array);
    s.t = q.attributes.uv ? Array.from(q.attributes.uv.array) : new Array((s.p.length / 3) * 2).fill(0);
    s.a = new Array(s.p.length / 3).fill(tag);
    if (m) { s.transform(m); if (m.determinant() < 0) s.flip(); }
    return this.append(s);
  }
  flip() {
    for (let i = 0; i < this.count; i += 3) for (const [k, w] of [['p', 3], ['n', 3], ['t', 2], ['a', 1]]) for (let c = 0; c < w; c++) { const A = this[k], x = A[(i + 1) * w + c]; A[(i + 1) * w + c] = A[(i + 2) * w + c]; A[(i + 2) * w + c] = x; }
    return this;
  }
  /**
   * Split along f = 0. Returns { inside (f<0), outside (f>=0), rim } where rim is a list of boundary
   * segments [ax,ay,az, bx,by,bz, nx,ny,nz] oriented with the outside surface on the left.
   */
  split(f) {
    const ins = new Soup(), out = new Soup(), rim = [], n = this.count;
    const mix = (S, i, j, t) => {
      const P = this.p, N = this.n, T = this.t, A = this.a;
      let nx = N[i * 3] + (N[j * 3] - N[i * 3]) * t, ny = N[i * 3 + 1] + (N[j * 3 + 1] - N[i * 3 + 1]) * t, nz = N[i * 3 + 2] + (N[j * 3 + 2] - N[i * 3 + 2]) * t;
      const l = Math.hypot(nx, ny, nz) || 1;
      S.vert(P[i * 3] + (P[j * 3] - P[i * 3]) * t, P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * t, P[i * 3 + 2] + (P[j * 3 + 2] - P[i * 3 + 2]) * t, nx / l, ny / l, nz / l,
        T[i * 2] + (T[j * 2] - T[i * 2]) * t, T[i * 2 + 1] + (T[j * 2 + 1] - T[i * 2 + 1]) * t, A[i] + (A[j] - A[i]) * t);
    };
    const val = (i) => f(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], this.t[i * 2], this.t[i * 2 + 1], i, this);
    for (let i = 0; i < n; i += 3) {
      const d = [val(i), val(i + 1), val(i + 2)], neg = (d[0] < 0) + (d[1] < 0) + (d[2] < 0);
      if (neg === 0 || neg === 3) { const S = neg ? ins : out; S.copyVert(this, i); S.copyVert(this, i + 1); S.copyVert(this, i + 2); continue; }
      let k = 0; // rotate so vertex k is alone on its side
      const lone = neg === 1; for (; k < 3; k++) if ((d[k] < 0) === lone) break;
      const a = i + k, b = i + ((k + 1) % 3), c = i + ((k + 2) % 3), da = d[k], db = d[(k + 1) % 3], dc = d[(k + 2) % 3];
      const tb = da / (da - db), tc = da / (da - dc);
      const S1 = lone ? ins : out, S2 = lone ? out : ins;
      S1.copyVert(this, a); mix(S1, a, b, tb); mix(S1, a, c, tc);
      mix(S2, a, b, tb); S2.copyVert(this, b); S2.copyVert(this, c);
      mix(S2, a, b, tb); S2.copyVert(this, c); mix(S2, a, c, tc);
      const q = S1.count - 2, P = S1.p, N = S1.n;
      const s = [P[q * 3], P[q * 3 + 1], P[q * 3 + 2], P[q * 3 + 3], P[q * 3 + 4], P[q * 3 + 5]];
      const nn = [N[q * 3], N[q * 3 + 1], N[q * 3 + 2]];
      rim.push(lone ? [...s, ...nn] : [s[3], s[4], s[5], s[0], s[1], s[2], ...nn]);
    }
    return { inside: ins, outside: out, rim };
  }
  /** Midpoint-subdivide triangles for which test(cx,cy,cz,u,v) is true. */
  refine(test, levels = 1) {
    let cur = this;
    for (let l = 0; l < levels; l++) {
      const o = new Soup(), n = cur.count;
      for (let i = 0; i < n; i += 3) {
        const m = (A, w, c) => (A[i * w + c] + A[(i + 1) * w + c] + A[(i + 2) * w + c]) / 3;
        if (!test(m(cur.p, 3, 0), m(cur.p, 3, 1), m(cur.p, 3, 2), m(cur.t, 2, 0), m(cur.t, 2, 1))) { o.copyVert(cur, i); o.copyVert(cur, i + 1); o.copyVert(cur, i + 2); continue; }
        const mid = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => k < 3 ? (cur.p[a * 3 + k] + cur.p[b * 3 + k]) / 2 : k < 6 ? (cur.n[a * 3 + k - 3] + cur.n[b * 3 + k - 3]) / 2 : k < 8 ? (cur.t[a * 2 + k - 6] + cur.t[b * 2 + k - 6]) / 2 : (cur.a[a] + cur.a[b]) / 2);
        const ab = mid(i, i + 1), bc = mid(i + 1, i + 2), ca = mid(i + 2, i);
        o.copyVert(cur, i); o.vert(...ab); o.vert(...ca); o.vert(...ab); o.copyVert(cur, i + 1); o.vert(...bc);
        o.vert(...ca); o.vert(...bc); o.copyVert(cur, i + 2); o.vert(...ab); o.vert(...bc); o.vert(...ca);
      }
      cur = o;
    }
    return cur;
  }
  /** Push every vertex along its normal (or a fixed direction). */
  offset(d, dir = null) {
    for (let i = 0; i < this.p.length; i += 3) for (let k = 0; k < 3; k++) this.p[i + k] += (dir ? dir[k] : this.n[i + k]) * d;
    return this;
  }
  toGeometry(merge = true) {
    const g = new THREE.BufferGeometry();
    if (!merge) {
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2)); g.setAttribute('aTag', new THREE.Float32BufferAttribute(this.a, 1));
      return g;
    }
    // Weld vertices with an open-addressing hash of their quantised attributes.
    const n = this.count, S = this, idx = new Uint32Array(n), P = [], N = [], T = [], A = [];
    let cap = 1; while (cap < n * 2) cap <<= 1;
    const table = new Int32Array(cap), first = [], Q = new Int32Array(n * 9), mask = cap - 1;
    for (let i = 0; i < n; i++) {
      const o = i * 9;
      Q[o] = Math.round(S.p[i * 3] * 4000); Q[o + 1] = Math.round(S.p[i * 3 + 1] * 4000); Q[o + 2] = Math.round(S.p[i * 3 + 2] * 4000);
      Q[o + 3] = Math.round(S.n[i * 3] * 40); Q[o + 4] = Math.round(S.n[i * 3 + 1] * 40); Q[o + 5] = Math.round(S.n[i * 3 + 2] * 40);
      Q[o + 6] = Math.round(S.t[i * 2] * 2000); Q[o + 7] = Math.round(S.t[i * 2 + 1] * 2000); Q[o + 8] = Math.round(S.a[i] * 20);
      let h = 17; for (let k = 0; k < 9; k++) h = (Math.imul(h, 31) + Q[o + k]) | 0;
      h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
      let s = h & mask;
      for (;;) {
        const j = table[s];
        if (!j) { table[s] = i + 1; first[i] = P.length / 3; idx[i] = P.length / 3; P.push(S.p[i * 3], S.p[i * 3 + 1], S.p[i * 3 + 2]); N.push(S.n[i * 3], S.n[i * 3 + 1], S.n[i * 3 + 2]); T.push(S.t[i * 2], S.t[i * 2 + 1]); A.push(S.a[i]); break; }
        const q = (j - 1) * 9; let same = true;
        for (let k = 0; k < 9; k++) if (Q[q + k] !== Q[o + k]) { same = false; break; }
        if (same) { idx[i] = first[j - 1]; break; }
        s = (s + 1) & mask;
      }
    }
    const I = []; for (let i = 0; i < n; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) I.push(idx[i], idx[i + 1], idx[i + 2]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setAttribute('aTag', new THREE.Float32BufferAttribute(A, 1));
    g.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    return g;
  }
}

/** Signed distance to a closed polygon [[x,y],...]; negative inside. */
export function sdPoly(poly, x, y) {
  let d = 1e9, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], ay = poly[j][1], bx = poly[i][0], by = poly[i][1];
    const ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
    const dx = wx - ex * t, dy = wy - ey * t; d = Math.min(d, dx * dx + dy * dy);
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -Math.sqrt(d) : Math.sqrt(d);
}
/** Rounded polygon: shrink then re-inflate. */
export const roundPoly = (poly, r) => { const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]); return (x, y) => sdPoly(poly, x, y) < -r ? -1 : sdPoly(shrink(poly, r, c), x, y) - r; };
const cache = new WeakMap();
function shrink(poly, r) {
  let m = cache.get(poly); if (!m) cache.set(poly, (m = new Map()));
  if (m.has(r)) return m.get(r);
  const n = poly.length; let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i - 1 + n) % n], v = poly[i], q = poly[(i + 1) % n];
    let ax = v[0] - p[0], ay = v[1] - p[1], bx = q[0] - v[0], by = q[1] - v[1]; const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    const nx = -(ay + by) * s, ny = (ax + bx) * s, l = Math.hypot(nx, ny) || 1, c = Math.max(0.3, (nx / l) * -ay * s + (ny / l) * ax * s);
    out.push([v[0] + (nx / l) * (r / c), v[1] + (ny / l) * (r / c)]);
  }
  m.set(r, out); return out;
}

/** Split one indexed geometry into frustum-cullable chunks that share its vertex buffers. */
export function chunk(geo, material, cell = 260) {
  const I = geo.index.array, P = geo.attributes.position.array, map = new Map(), group = new THREE.Group();
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3, k = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    let l = map.get(k); if (!l) map.set(k, (l = [])); l.push(I[i], I[i + 1], I[i + 2]);
  }
  for (const l of map.values()) {
    const g = new THREE.BufferGeometry(); for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]); g.setIndex(new THREE.BufferAttribute(new Uint32Array(l), 1));
    const bx = new THREE.Box3(), v = new THREE.Vector3(); for (const i of l) bx.expandByPoint(v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); g.boundingBox = bx; g.boundingSphere = bx.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, material); m.matrixAutoUpdate = false; group.add(m);
  }
  return group;
}
