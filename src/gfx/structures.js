// One merged static mesh for everything built of concrete and steel: barriers, railings, fences, decks,
// the tunnel, the suspension bridge, cranes, the broadcast tower and the harbour wheel.
import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { clamp, lerp, smoothstep, fbm } from '../core/math.js';
import { district } from '../world/citygen.js';
import { chunk } from './mesh.js';

// Surface kinds understood by the shader.
const S = { CONCRETE: 0, METAL: 1, RAIL: 2, TUNNEL: 3, GLOW: 4, FENCE: 5, HEDGE: 6, CHASE: 7, ROCK: 8, JERSEY: 9, WIRE: 10 };

class Build {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.lights = []; }
  v(p, n, c, k, u, v, e) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); this.k.push(k, u, v, e); return this.p.length / 3 - 1; }
  quad(a, b, c, d, col, kind = 0, uv = null, em = 0, n = null, two = false) {
    if (!n) { const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; const l = Math.hypot(...n) || 1; n = n.map((q) => q / l); }
    const t = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    const A = this.v(a, n, col, kind, t[0], t[1], em), B = this.v(b, n, col, kind, t[2], t[3], em), C = this.v(c, n, col, kind, t[4], t[5], em), D = this.v(d, n, col, kind, t[6], t[7], em);
    this.i.push(A, B, C, A, C, D);
    if (two) this.quad(d, c, b, a, col, kind, [t[6], t[7], t[4], t[5], t[2], t[3], t[0], t[1]], em, n.map((q) => -q));
  }
  box(x, y, z, w, h, d, rot, col, kind = 0, em = 0) { // y is the base; w along the rotated x axis
    const c = Math.cos(rot), s = Math.sin(rot), P = (i, j, k) => [x + c * i * w / 2 - s * k * d / 2, y + j * h, z + s * i * w / 2 + c * k * d / 2];
    const f = [[[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1], w], [[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1], w], [[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 1, 1], d], [[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1], d], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], w], [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], w]];
    for (const q of f) this.quad(P(...q[0]), P(...q[1]), P(...q[2]), P(...q[3]), col, kind, [0, 0, q[4], 0, q[4], h, 0, h], em);
  }
  /** Thin beam between two points. */
  beam(a, b, t, col, kind = 1, em = 0) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map((q) => q / L);
    let s = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let r = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]]; const l = Math.hypot(...r); r = r.map((q) => (q / l) * t / 2); const w = [u[1] * r[2] - u[2] * r[1], u[2] * r[0] - u[0] * r[2], u[0] * r[1] - u[1] * r[0]];
    const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]], P = (o, [i, k]) => [o[0] + r[0] * i + w[0] * k, o[1] + r[1] * i + w[1] * k, o[2] + r[2] * i + w[2] * k];
    for (let i = 0; i < 4; i++) this.quad(P(a, C[i]), P(b, C[i]), P(b, C[(i + 1) % 4]), P(a, C[(i + 1) % 4]), col, kind, [0, 0, L, 0, L, 1, 0, 1], em);
  }
  /** Sweep an open cross-section [[lateral, up], ...] along points with right-hand normals. */
  sweep(path, sec, col, kind, em = 0, flip = false) {
    const acc = [0]; for (let j = 1; j < sec.length; j++) acc.push(acc[j - 1] + Math.hypot(sec[j][0] - sec[j - 1][0], sec[j][1] - sec[j - 1][1]));
    let s = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i], b = path[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.02) continue;
      for (let j = 0; j + 1 < sec.length; j++) {
        const P = (o, q) => [o.x + o.nx * q[0], o.h + q[1], o.z + o.nz * q[0]], uv = [s, acc[j], s + L, acc[j], s + L, acc[j + 1], s, acc[j + 1]];
        if (flip) this.quad(P(b, sec[j]), P(a, sec[j]), P(a, sec[j + 1]), P(b, sec[j + 1]), col, kind, [uv[2], uv[3], uv[0], uv[1], uv[6], uv[7], uv[4], uv[5]], em); else this.quad(P(a, sec[j]), P(b, sec[j]), P(b, sec[j + 1]), P(a, sec[j + 1]), col, kind, uv, em);
      }
      s += L;
    }
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 4)); g.setIndex(new THREE.Uint32BufferAttribute(this.i, 1)); return g;
  }
}
const CON = [0.09, 0.088, 0.084], STEEL = [0.06, 0.064, 0.07], DARK = [0.03, 0.031, 0.034];

export function buildStructures(net, city) {
  const B = new Build();
  const jersey = [[0.34, 0], [0.34, 0.1], [0.14, 0.34], [0.09, 0.86], [-0.09, 0.86]], back = [[-0.09, 0.86], [-0.3, 0]];
  // --- edges of city blocks
  for (const L of net.loops) {
    const V = L.verts, n = V.length;
    for (let i = 0; i < n; i++) {
      const a = V[i], b = V[(i + 1) % n]; if (a.e.elevated && b.e.elevated) continue;
      const w = Math.min(a.w, b.w), T = a.e.T, A = { x: a.ix, z: a.iz, h: a.h + 0.12, nx: -a.nx, nz: -a.nz }, C = { x: b.ix, z: b.iz, h: b.h + 0.12, nx: -b.nx, nz: -b.nz };
      if (w < 2.6 && T !== undefined && a.e.type !== 'alley') { B.sweep([A, C], jersey, CON, S.JERSEY, 0, true); if (L.kind === 'water' || L.kind === 'outer') B.sweep([A, C], back, CON, S.CONCRETE, 0, true); }
      else if (L.kind === 'water') { // quay railing and wall
        B.sweep([A, C], [[0, 0], [0, 1.1]], STEEL, S.RAIL, 0, true); B.sweep([A, C], [[0, 1.1], [0, 0]], STEEL, S.RAIL, 0, true);
        if (!a.e.bridge && !b.e.bridge) B.sweep([A, C], [[0, -7], [0, 0]], CON, S.CONCRETE, 0, false);
      } else if (L.kind === 'park') B.sweep([A, C], [[-0.2, 0], [-0.2, 0.9], [-0.8, 0.95]], [0.02, 0.034, 0.014], S.HEDGE, 0, true);
      else { const D = district(a.x, a.z), h = D === 'docks' ? 2.6 : 2.1; const o = -0.45; B.sweep([{ ...A }, { ...C }], [[o, 0], [o, h], [o - 0.2, h]], D === 'docks' ? [0.06, 0.064, 0.07] : [0.075, 0.066, 0.058], S.FENCE, 0, true); }
    }
  }
  // --- medians and raised roads
  for (const e of net.edges) {
    const P = e.pts, T = e.T, raised = e.elevated || !e.participates;
    if (T.median > 0 && e.type !== 'underway') for (const k of [1, -1]) B.sweep(P.map((p) => ({ ...p, nx: p.nx * k, nz: p.nz * k })), jersey.map(([x, y]) => [x * 0.85, y]), CON, S.JERSEY, 0, k > 0);
    if (e.type === 'underway') for (const k of [1, -1]) B.sweep(P.map((p) => ({ ...p, nx: p.nx * k, nz: p.nz * k })), [[1.35, 0], [1.35, 0.28], [0, 0.3]], CON, S.JERSEY, 0, k > 0);
    if (raised) for (const k of [1, -1]) {
      const path = P.map((p) => ({ x: p.x + p.nx * e.hw * k, z: p.z + p.nz * e.hw * k, h: p.h, nx: -p.nx * k, nz: -p.nz * k }));
      B.sweep(path, [[0, 0], [-0.18, 0.2], [-0.24, 1.0], [-0.5, 1.0]], CON, S.JERSEY, 0, k < 0); B.sweep(path, [[-0.5, 1.0], [-0.5, -1.5], [1.6, -1.9]], CON, S.CONCRETE, 0, k < 0);
      B.sweep(path, [[-0.515, -0.5], [-0.515, -0.38]], k > 0 ? [0.1, 0.5, 1] : [1, 0.18, 0.4], S.GLOW, 1.3, k < 0);
    }
    if (raised || e.bridge) { const w = e.hw + (raised ? -1.4 : T.walk + 0.1); B.sweep(P, [[w, -1.7], [-w, -1.7]], CON, S.CONCRETE, 0, false); }
    if (e.bridge && !raised && e.type !== 'express') for (const k of [1, -1]) B.sweep(P.map((p) => ({ x: p.x + p.nx * (e.hw + T.walk) * k, z: p.z + p.nz * (e.hw + T.walk) * k, h: p.h, nx: p.nx * k, nz: p.nz * k })), [[0, 0.14], [0.06, -1.7], [-0.4, -1.72]], CON, S.CONCRETE, 0, k < 0);
    if (e.elevated) for (const k of [1, -1]) for (let i = 0; i + 1 < P.length; i++) { // retaining walls on the low part of ramps
      const a = P[i], b = P[i + 1], g0 = net.groundUnder(e, a), g1 = net.groundUnder(e, b); if (a.h - g0 > 5.2 && b.h - g1 > 5.2) continue;
      const w = (e.hw + 0.3) * k, q = [[a.x + a.nx * w, g0 - 0.5, a.z + a.nz * w], [b.x + b.nx * w, g1 - 0.5, b.z + b.nz * w], [b.x + b.nx * w, b.h - 1, b.z + b.nz * w], [a.x + a.nx * w, a.h - 1, a.z + a.nz * w]]; B.quad(...(k > 0 ? q : [q[1], q[0], q[3], q[2]]), CON, S.CONCRETE, [a.s, 0, b.s, 0, b.s, a.h, a.s, a.h], 0, null, true);
    }
    if (e.tunnel) tunnel(B, net, e);
    if (e.name === 'Harbor Bridge') suspension(B, e);
  }
  for (const p of city.pillars) { // T-piers
    B.box(p.x, p.y, p.z, 1.9, p.h - 0.6, 1.9, p.rot, CON, S.CONCRETE); B.box(p.x, p.y + p.h - 2.4, p.z, 2.1, 1.3, p.w * 0.82, p.rot, CON, S.CONCRETE);
    if (p.h > 8) B.box(p.x, p.y + 2.2, p.z, 1.94, 0.5, 1.94, p.rot, [1, 0.72, 0.05], S.GLOW, 0.14);
  }
  // --- docks
  for (const c of city.cranes) {
    const col = [0.16, 0.05, 0.03], Y = 0.2; for (const i of [-9, 9]) for (const k of [-11, 11]) B.beam([c.x + i, Y, c.z + k], [c.x + i * 0.85, Y + 34, c.z + k], 1.3, col);
    for (const k of [-11, 11]) { B.beam([c.x - 8, Y + 34, c.z + k], [c.x + 8, Y + 34, c.z + k], 1.4, col); B.beam([c.x - 9, Y + 12, c.z + k], [c.x + 9, Y + 12, c.z + k], 1, col); }
    for (const i of [-5, 5]) B.beam([c.x + i, Y + 36, c.z - 26], [c.x + i, Y + 36, c.z + 58], 1.5, col); B.beam([c.x, Y + 36, c.z], [c.x, Y + 56, c.z], 1.4, col); B.beam([c.x, Y + 56, c.z], [c.x, Y + 37, c.z + 56], 0.5, col); B.beam([c.x, Y + 56, c.z], [c.x, Y + 37, c.z - 24], 0.5, col); B.box(c.x, Y + 30, c.z + 24, 4, 4, 5, 0, [0.5, 0.5, 0.48], S.METAL);
    for (let z = -20; z <= 56; z += 15) { B.lights.push([c.x, Y + 35, c.z + z, 1, 0.92, 0.7, 2.2]); } B.lights.push([c.x, Y + 57, c.z, 1, 0.1, 0.05, 2.6, 1]);
  }
  { // broadcast tower on Signal Hill
    const t = city.tower, n = 12, R = (y) => 17 * Math.pow(1 - y, 2.1) + 1.2, A = [0.5, 0.11, 0.03], W = [0.4, 0.38, 0.34];
    for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, ya = t.y - 2 + a * t.h * 0.82, yb = t.y - 2 + b * t.h * 0.82, ra = R(a), rb = R(b), col = i % 2 ? W : A, e = 0.65; const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
      C.forEach(([x, z], k) => { const [x2, z2] = C[(k + 1) % 4]; B.beam([t.x + x * ra, ya, t.z + z * ra], [t.x + x * rb, yb, t.z + z * rb], 0.9, col, S.GLOW, e); B.beam([t.x + x * ra, ya, t.z + z * ra], [t.x + x2 * rb, yb, t.z + z2 * rb], 0.34, col, S.GLOW, e * 0.6); B.beam([t.x + x * rb, yb, t.z + z * rb], [t.x + x2 * rb, yb, t.z + z2 * rb], 0.4, col, S.GLOW, e * 0.8); }); }
    B.box(t.x, t.y + t.h * 0.36, t.z, 15, 6, 15, 0, [0.9, 0.85, 0.7], S.GLOW, 0.8); B.box(t.x, t.y + t.h * 0.66, t.z, 6.5, 4, 6.5, 0, [0.9, 0.85, 0.7], S.GLOW, 0.9); B.beam([t.x, t.y + t.h * 0.8, t.z], [t.x, t.y + t.h, t.z], 0.8, W, S.GLOW, 0.5);
  }
  { // harbour wheel
    const w = city.wheel, cy = w.r + 10, n = 48; const P = (a, r, z = 0) => [w.x + Math.cos(a) * r, cy + Math.sin(a) * r, w.z + z];
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; for (const z of [-2, 2]) { B.beam(P(a, w.r, z), P(b, w.r, z), 0.6, [1, 1, 1], S.CHASE, 1 + i / n); B.beam(P(a, w.r * 0.82, z), P(b, w.r * 0.82, z), 0.3, [1, 1, 1], S.CHASE, 1 + i / n); } if (i % 2 === 0) B.beam(P(a, 2), P(a, w.r), 0.34, [1, 1, 1], S.CHASE, 1 + i / n); if (i % 3 === 0) { const q = P(a, w.r + 1); B.box(q[0], q[1] - 2.6, q[2], 2.4, 2.6, 2.4, 0, [0.8, 0.85, 1], S.GLOW, 0.45); } }
    for (const z of [-7, 7]) for (const x of [-18, 18]) B.beam([w.x + x, 0, w.z + z], [w.x, cy, w.z + z * 0.4], 1.3, [0.5, 0.5, 0.55]); B.box(w.x, -6, w.z, 60, 6.1, 34, 0, CON, S.CONCRETE);
  }
  return { mesh: chunk(B.build(), makeStructureMaterial()), lights: B.lights };
}

function tunnel(B, net, e) {
  const P = e.pts, w = e.hw + 0.55, ceil = (d) => 6.9 - 1.9 * Math.pow(Math.abs(d) / w, 4), sec = []; sec.push([-w, 0]); for (let i = 0; i <= 12; i++) { const d = -w + (2 * w * i) / 12; sec.push([d, ceil(d)]); } sec.push([w, 0]);
  B.sweep(P, sec, [0.2, 0.19, 0.17], S.TUNNEL, 0, false);
  // Hill over the top with closed portal faces.
  const n = 34, span = 78, prof = (d, H, s) => { const a = Math.abs(d); return a < w + 2 ? H : lerp(H, 0.1, smoothstep(w + 2, span, a)) + (a > w + 6 ? (fbm(s * 0.03 + 5, d * 0.05) - 0.5) * 5 * smoothstep(0, 12, H - 8) : 0); };
  const rows = P.map((p) => { const t = Math.min(p.s, e.len - p.s), H = 9.2 + 15 * smoothstep(0, 110, t); return Array.from({ length: n + 1 }, (_, i) => { const d = -span + (2 * span * i) / n; return [p.x + p.nx * d, p.h + prof(d, H, p.s), p.z + p.nz * d]; }); });
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < n; j++) B.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1], [0.028, 0.034, 0.018], S.ROCK, [P[i].s, j, P[i + 1].s, j, P[i + 1].s, j + 1, P[i].s, j + 1], 0, null, true);
  for (const end of [0, 1]) {
    const p = end ? P[P.length - 1] : P[0], m = 44, q = []; for (let i = 0; i <= m; i++) { const d = lerp(-34, 34, i / m); q.push(d); } q.push(-w, w, -w - 0.01, w + 0.01); q.sort((a, b) => a - b);
    for (let i = 0; i + 1 < q.length; i++) { const a = q[i], b = q[i + 1], mid = (a + b) / 2, In = Math.abs(mid) < w, y0 = (d) => (In ? ceil(clamp(d, -w, w)) : -1), top = (d) => Math.max(prof(d, 10.6, p.s), 0.3); const X = (d, y) => [p.x + p.nx * d, p.h + y, p.z + p.nz * d]; B.quad(X(a, y0(a)), X(b, y0(b)), X(b, top(b)), X(a, top(a)), CON, S.CONCRETE, [a, y0(a), b, y0(b), b, top(b), a, top(a)], 0, null, true); }
    for (let i = 0; i < 24; i++) { const a = -w + (2 * w * i) / 24, b = -w + (2 * w * (i + 1)) / 24, X = (d, o) => [p.x + p.nx * d + (end ? 1 : -1) * p.nz * 0.12, p.h + ceil(d) + o, p.z + p.nz * d - (end ? 1 : -1) * p.nx * 0.12]; B.quad(X(a, 0.15), X(b, 0.15), X(b, 0.5), X(a, 0.5), [1, 0.62, 0.2], S.GLOW, null, 1.8, null, true); }
  }
}

function suspension(B, e) {
  const P = e.pts, L = e.len, at = (s) => { const k = clamp((s - e.ta) / e.run, 0, 1) * (P.length - 1), i = Math.min(P.length - 2, Math.floor(k)), t = k - i, a = P[i], b = P[i + 1]; return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), h: lerp(a.h, b.h, t), nx: lerp(a.nx, b.nx, t), nz: lerp(a.nz, b.nz, t) }; };
  const t1 = L * 0.27, t2 = L * 0.73, TH = 74, w = e.hw + 1.7, RED = [0.2, 0.2, 0.215];
  for (const s of [t1, t2]) {
    const p = at(s), rot = Math.atan2(p.nz, p.nx);
    for (const k of [-1, 1]) { B.box(p.x + p.nx * w * k, -8, p.z + p.nz * w * k, 3.2, p.h + TH + 8, 4.4, rot, RED, S.CONCRETE); B.box(p.x + p.nx * (w - 1.75) * k, p.h + 3, p.z + p.nz * (w - 1.75) * k, 0.12, TH - 8, 0.6, rot, [0.35, 0.7, 1], S.GLOW, 1.8); B.lights.push([p.x + p.nx * w * k, p.h + TH + 2, p.z + p.nz * w * k, 1, 0.1, 0.05, 3, 1]); }
    for (const y of [12, 36, TH - 5]) B.box(p.x, p.h + y, p.z, w * 2, 3.6, 2.6, rot, RED, S.CONCRETE); B.box(p.x, -8, p.z, w * 2 + 10, 7, 16, rot, CON, S.CONCRETE);
  }
  const top = (s) => { // main cable height above the deck
    if (s < t1) return lerp(2, TH, Math.pow(s / t1, 1.35)); if (s > t2) return lerp(2, TH, Math.pow((L - s) / (L - t2), 1.35)); const u = (s - t1) / (t2 - t1) * 2 - 1; return 5 + (TH - 5) * u * u; };
  for (const k of [-1, 1]) {
    let prev = null;
    for (let s = e.ta; s <= L - e.tb; s += 15) {
      const p = at(s), y = p.h + top(s), c = [p.x + p.nx * w * k, y, p.z + p.nz * w * k]; if (prev) B.beam(prev, c, 0.55, [0.14, 0.14, 0.15]); if (top(s) > 3) B.beam([c[0], p.h, c[2]], c, 0.12, [0.1, 0.1, 0.11], S.WIRE); B.lights.push([c[0], y, c[2], 0.85, 0.93, 1, 1.5]); prev = c;
    }
    B.sweep(P.map((p) => ({ x: p.x + p.nx * w * k, z: p.z + p.nz * w * k, h: p.h, nx: -p.nx * k, nz: -p.nz * k })), [[0, 0.3], [-0.3, 0.3], [-0.3, -3.4], [4, -3.6]], RED, S.CONCRETE, 0, k < 0);
  }
}

export function makeStructureMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: lightUniforms(),
    vertexShader: /* glsl */`attribute vec3 aC; attribute vec4 aK; varying vec3 vP, vN, vC; varying vec4 vK; flat varying float vT; void main(){ vP = position; vN = normal; vC = aC; vK = aK; vT = aK.x; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`precision highp float; varying vec3 vP, vN, vC; varying vec4 vK; flat varying float vT; ${GLSL_LIGHT}
      vec3 rainbow(float h){ return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      void main(){ if (uPass > 1.5) { if (int(vT + 0.5) == 2) discard; gl_FragColor = vec4(1.0); return; }
        int k = int(vT + 0.5); vec3 N = normalize(vN); float L = length(cameraPosition - vP); vec4 n = texture2D(uNoise, vec2(vP.x + vP.z, vP.y) * 0.09), n2 = texture2D(uNoise, vec2(vP.x - vP.z, vP.y) * 0.6);
        vec3 alb = vC * (0.55 + 0.7 * n.r) * (0.85 + 0.3 * n2.g), em = vec3(0.0);
        if (k == 2) { vec2 q = vec2(vK.y, vK.z); float fx = fwidth(q.x); float bar = step(abs(fract(q.x / 0.16) - 0.5), 0.12 + 0.0) , post = step(abs(fract(q.x / 2.4) - 0.5), 0.02), rail = step(0.98, q.y) + step(q.y, 0.1); if (L < 45.0) { if (bar + post + rail < 0.5) discard; } else if (rail + post < 0.5 && hash12(floor(gl_FragCoord.xy)) > 0.3) discard; }
        else if (k == 3) { // tunnel tiles, cable trays and running lights
          vec2 q = vec2(vK.y, vK.z); float W = 40.4; float sd = min(q.y, W - q.y); vec2 t = abs(fract(q / vec2(1.2, 0.6)) - 0.5); float g = smoothstep(0.46, 0.5, max(t.x, t.y)) * smoothstep(40.0, 10.0, L); alb = mix(vec3(0.26, 0.25, 0.23), vec3(0.11), step(6.0, sd) * 0.75) * (0.6 + 0.5 * n.r) * (1.0 - 0.4 * g); float y = vP.y; float low = 1.0 - smoothstep(0.95, 1.1, sd); alb = mix(alb, vec3(0.05), low);
          float lamp = (1.0 - smoothstep(0.14, 0.22, abs(sd - 7.2))); lamp *= step(abs(fract(q.x / 5.5) - 0.5), 0.33); em = vec3(1.0, 0.72, 0.38) * lamp * 9.0; float ln = (1.0 - smoothstep(0.04, 0.07, abs(sd - 1.25))); em += vec3(0.1, 0.75, 0.9) * ln * 1.4; float spread = exp(-abs(sd - 7.2) * 0.42);
          // Neon ribs every 22 m: mostly blue, every fourth one red.
          float rib = abs(mod(q.x + 11.0, 22.0) - 11.0), aa = max(0.17, fwidth(q.x)); vec3 neon = mix(vec3(0.035, 0.57, 1.0), vec3(1.0, 0.17, 0.035), step(3.0, mod(floor((q.x + 11.0) / 22.0), 4.0)));
          alb *= mix(0.28, 1.0, smoothstep(0.54, 0.73, rib)); em += neon * (max(0.0, 1.0 - rib / aa) * 0.43 / aa + 0.15 / (1.0 + rib * rib)) * smoothstep(1.6, 2.0, sd);
          em += alb * vec3(1.0, 0.72, 0.42) * spread * 1.5; }
        else if (k == 4) { em = vC * vK.w * 1.6 * (0.12 + 0.88 * uEmi); alb = vC * 0.16; }
        else if (k == 5) { float r = fract(vK.y / 3.0); float post = step(0.95, r); vec4 g = texture2D(uNoise, vec2(vK.y * 0.05, vK.z * 0.2)); alb *= 1.0 - 0.3 * post; vec3 tag = mix(vec3(0.16, 0.03, 0.07), vec3(0.03, 0.10, 0.14), step(0.5, g.b)); alb = mix(alb, tag, smoothstep(0.63, 0.66, g.r) * step(vK.z, 1.7) * 0.8); }
        else if (k == 6 || k == 8) alb = vC * (0.4 + 1.3 * n2.r * n.r * 2.0);
        else if (k == 7) { float h = vK.w - 1.0; float c = fract(h * 3.0 - uTime * 0.22); em = mix(rainbow(h + uTime * 0.05), vec3(1.0), 0.2) * (0.35 + 1.6 * c * c) * (0.15 + 0.85 * uEmi); alb = vec3(0.14); }
        else if (k == 9) { float r = step(abs(fract(vK.y / 6.0) - 0.5), 0.014) * step(0.62, vK.z) * step(vK.z, 0.76); em = vec3(1.0, 0.55, 0.1) * r * (0.25 + 3.0 * dot(headlight(vP, N), vec3(0.33))); alb *= 1.0 - 0.3 * smoothstep(0.35, 0.0, vK.z); alb *= 1.0 - 0.25 * step(0.992, fract(vK.y / 3.0)); }
        vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) + lampLit(vP, N) + headlight(vP, N) + pointLights(vP, N);
        gl_FragColor = vec4(applyFog(alb * ir + em, vP), 1.0);
      }`,
  });
}
