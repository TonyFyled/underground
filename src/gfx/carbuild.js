// Assembles a finished car from a design: shell + cut-outs + lamps + aero + cabin + wheels.
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { Soup, sdPoly, roundPoly } from './mesh.js';
import { buildShell, seam, walls } from './carbody.js';

/** Surface ids consumed by the car shader. */
export const T = {
  PAINT: 0, ACCENT: 1, GLOSS: 2, PLASTIC: 3, RUBBER: 4, CHROME: 5, MESH: 6, HOUSING: 7,
  HEAD: 8, DRL: 9, TAIL: 10, BRAKE: 11, REV: 12, IND: 13, PLATE: 14, CABIN: 15, CARBON: 16, DISC: 17, CALIPER: 18, RIM: 19, SIREN_R: 20, SIREN_B: 21, STRIPE: 22,
};

const M4 = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3();
export const mat = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V1.set(x, y, z).clone(), Q.setFromEuler(E.set(rx, ry, rz)).clone(), V2.set(sx, sy, sz).clone());

/** Rounded box built from a subdivided cube pulled onto a superellipsoid. */
export function pill(w, h, d, p = 4, n = 6) {
  const g = new THREE.BoxGeometry(2, 2, 2, n, n, n), a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i), l = Math.pow(Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p, 1 / p);
    a.setXYZ(i, ((x / l) * w) / 2, ((y / l) * h) / 2, ((z / l) * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}
/** Extruded 2D outline with a given thickness along z. */
export function slab(points, thick, bevel = 0) {
  const s = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1, curveSegments: 8 });
  g.translate(0, 0, -thick / 2);
  return g;
}

export function buildCar(D, lod = 0, kit = {}) {
  const q = [0.74, 0.36, 0.2][lod];
  const shell = buildShell(D, q);
  const body = new Soup(), glass = new Soup(), half = new Soup();
  const total = shell.total, HY = D.wheelR;
  let S = shell;
  const keepMeta = (n) => { n.total = total; n.evalAt = shell.evalAt; n.colAt = shell.colAt; return n; };

  /** Point on the fascia/flank at outline distance s and height y (front or rear measured from centre). */
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0];
  const surf = (end, s, y) => {
    const f = shell.colAt(end === 'rear' ? total - Math.abs(s) : Math.abs(s));
    let lo = 0, hi = 1.6;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; shell.evalAt(f, m, tmp); if (tmp[1] < y) lo = m; else hi = m; }
    shell.evalAt(f, lo, tmp); shell.evalAt(f + 0.04, lo, tmp2);
    const tx = tmp2[0] - tmp[0], tz = tmp2[2] - tmp[2], l = Math.hypot(tx, tz) || 1;
    return { x: tmp[0], y: tmp[1], z: tmp[2], nx: tz / l, nz: -tx / l };
  };

  // ------------------------------------------------------------ wheel arches
  for (const wx of [D.wb / 2, -D.wb / 2]) {
    const ra = D.archR + (wx < 0 ? D.archRear || 0 : 0);
    const r = S.split((x, y, z, s, v) => (v < 1.02 && z > 0.35 ? Math.hypot(x - wx, (y - HY) * (D.archSquash || 1)) - ra : 1));
    S = keepMeta(r.outside);
    walls(r.rim, 0.028, half, [0, 0, -1], T.PAINT);
    for (const k of r.rim) { k[2] -= 0.028; k[5] -= 0.028; }
    walls(r.rim, 0.3, half, [0, 0, -1], T.RUBBER);
    half.addGeometry(new THREE.CircleGeometry(ra + 0.03, lod ? 14 : 28), mat(wx, HY, 0.52), T.RUBBER);
  }

  // ------------------------------------------------------------------- glass
  const G = D.glass;
  const cutGlass = (f, depth = 0.008) => {
    const r = S.split(f);
    S = keepMeta(r.outside);
    if (lod < 2) { r.inside.offset(-depth); walls(r.rim, depth + 0.004, half, null, T.RUBBER); }
    glass.append(r.inside.tag(0));
  };
  const K = D.stations.length - 1;
  const sOf = (f) => { let a = 0, b = total; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (shell.colAt(m) < f) a = m; else b = m; } return (a + b) / 2; };
  const s1 = sOf(G.a), s2 = sOf(G.c);
  const rbox = (x, y, hx, hy, r) => { const dx = Math.abs(x) - hx + r, dy = Math.abs(y) - hy + r; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r; };
  const hs = G.h || 0.55;
  cutGlass((x, y, z, s, v) => (v > 2 && v < 3.02 && s < s1 + 0.2 ? rbox(s, (v - 2 - 0.5) * hs, s1, 0.462 * hs, 0.06) : 1)); // windscreen
  cutGlass((x, y, z, s, v) => (v > 2 && v < 3.02 && s > s2 - 0.2 ? rbox(total - s, (v - 2 - 0.5) * hs, total - s2, (G.rearV || 0.45) * hs, 0.07) : 1)); // rear screen
  for (const w of G.side) { // side windows drawn in profile
    const f2 = roundPoly(w, 0.035);
    cutGlass((x, y, z, s, v) => (v > 1.9 && v < 3.1 && z > 0.3 ? f2(x, y) : 1));
  }

  // ------------------------------------------------- recessed panels and lamps
  const region = (end) => end === 'rear' ? (f) => (x, y, z, s, v) => (x < 0 && v < 1.6 ? f(total - s, y) : 1) : end === 'front' ? (f) => (x, y, z, s, v) => (x > 0 && v < 1.6 ? f(s, y) : 1)
    : end === 'top' ? (f) => (x, y, z, s, v) => (v >= 1 && v < 2 ? f(x, z) : 1) : (f) => (x, y, z, s, v) => (v < 1.2 && z > 0.45 ? f(x, y) : 1);
  const dirs = { front: [-1, 0, 0], rear: [1, 0, 0], side: [0, 0, -1], top: [0, -1, 0] };
  for (const p of D.panels || []) {
    const f2 = roundPoly(p.poly, p.r ?? 0.02);
    const r = S.split(region(p.end)(f2));
    S = keepMeta(r.outside);
    const dir = p.dir || dirs[p.end], depth = lod === 2 ? 0.01 : p.depth ?? 0.04;
    if (lod < 2) walls(r.rim, depth, half, dir, p.wall ?? T.GLOSS);
    const fl = new Soup().append(r.inside).offset(depth, dir).tag(p.floor ?? T.MESH);
    half.append(fl);
    if (p.lens && lod === 0) glass.append(new Soup().append(r.inside).offset(0.001).tag(1));
  }
  // Lamp elements: discs, bars and rings sitting on (or just inside) the bodywork.
  for (const e of D.lamps || []) {
    if (lod === 2 && e.minor) continue;
    const p = surf(e.end, e.s, e.y), off = e.off ?? -0.02, yaw = Math.atan2(-p.nz, p.nx), ly = e.flat ? (e.end === 'rear' ? Math.PI : 0) : yaw;
    const nx = Math.cos(ly), nz = -Math.sin(ly), base = mat(p.x + nx * off, e.y, p.z + nz * off, 0, ly, e.tilt || 0);
    const put = (g, m, tag) => half.addGeometry(g, base.clone().multiply(m), tag);
    const seg = lod ? 12 : 26;
    if (e.type === 'round') {
      put(new THREE.CylinderGeometry(e.r, e.r * 1.02, 0.02, seg), mat(0, 0, 0, 0, 0, -Math.PI / 2), e.tag);
      if (lod < 2) put(new THREE.TorusGeometry(e.r * 1.06, e.r * 0.1, 6, seg), mat(0.01, 0, 0, 0, Math.PI / 2, 0), e.ring ?? T.CHROME);
      if (e.core !== undefined && lod < 2) put(new THREE.CylinderGeometry(e.r * 0.45, e.r * 0.45, 0.02, seg), mat(0.006, 0, 0, 0, 0, -Math.PI / 2), e.core);
    } else if (e.type === 'proj') {
      put(new THREE.CylinderGeometry(e.r * 1.15, e.r * 1.3, 0.05, seg, 1, true), mat(0, 0, 0, 0, 0, -Math.PI / 2), T.CHROME);
      put(new THREE.SphereGeometry(e.r, seg, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(-0.004, 0, 0, 0, 0, -Math.PI / 2, 1, 0.55, 1), e.tag ?? T.HEAD);
    } else if (e.type === 'bar') put(new THREE.BoxGeometry(e.d || 0.018, e.h, e.w), mat(0, 0, 0, e.skew || 0, 0, 0), e.tag);
    else if (e.type === 'pill') put(pill(e.d || 0.03, e.h, e.w, e.p || 5, lod ? 3 : 6), mat(0, 0, 0, e.skew || 0, 0, 0), e.tag);
  }
  // Curved light strips that follow the bodywork.
  const sweep = (end, pts, h, d, off, tag, out = half) => {
    const n = lod ? 6 : 16; let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(t)), u = t - k;
      const s = lerp(pts[k][0], pts[k + 1][0], u), y = lerp(pts[k][1], pts[k + 1][1], u), hh = h * lerp(pts[k][2] ?? 1, pts[k + 1][2] ?? 1, u), p = surf(end, s, y);
      const a = [p.x + p.nx * (off + d), y - hh / 2, p.z + p.nz * (off + d)], b = [p.x + p.nx * (off + d), y + hh / 2, p.z + p.nz * (off + d)];
      const c = [p.x + p.nx * off, y - hh / 2, p.z + p.nz * off], e = [p.x + p.nx * off, y + hh / 2, p.z + p.nz * off];
      const cur = { a, b, c, e, n: [p.nx, 0, p.nz] };
      if (prev) {
        const fl = end === 'rear';
        const Z = (p1, p2, p3, p4, nn) => (fl ? out.quad(p4, p3, p2, p1, nn, tag) : out.quad(p1, p2, p3, p4, nn, tag));
        Z(prev.a, cur.a, cur.b, prev.b, cur.n); out.quad(prev.a, prev.b, cur.b, cur.a, cur.n, tag);
        Z(prev.b, cur.b, cur.e, prev.e, [0, 1, 0]); out.quad(prev.b, prev.e, cur.e, cur.b, [0, 1, 0], tag);
        Z(prev.c, cur.c, cur.a, prev.a, [0, -1, 0]); out.quad(prev.c, prev.a, cur.a, cur.c, [0, -1, 0], tag);
      }
      prev = cur;
    }
  };
  for (const w of D.strips || []) sweep(w.end, w.pts, w.h, w.d ?? 0.012, w.off ?? 0.002, w.tag);

  // Lips, skirts and ducktails: a section swept along the outline.
  for (const l of D.lips || []) {
    if (lod === 2 && !l.big) continue;
    if (l.kit && !kit[l.kit]) continue;
    const n = lod ? 14 : 40; let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = lerp(l.s0, l.s1, i / n), e = l.end === 'rear', p = surf(l.end || 'front', s, l.y + 0.02);
      const ease = Math.min(1, Math.min(i, n - i) / (n * (l.taper ?? 0.12)) + (i === 0 && l.s0 === 0 ? 1 : 0)), out = l.out * Math.min(1, ease), up = l.up || 0;
      const A = [p.x - p.nx * 0.05, l.y, p.z - p.nz * 0.05], B = [p.x + p.nx * out, l.y + up, p.z + p.nz * out], C = [B[0], B[1] + l.t, B[2]], G2 = [A[0], A[1] + l.t + 0.015, A[2]];
      const cur = [A, B, C, G2];
      if (prev) for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; half.quad(prev[k], cur[k], cur[m], prev[m], null, l.tag ?? T.CARBON); half.quad(prev[k], prev[m], cur[m], cur[k], null, l.tag ?? T.CARBON); }
      prev = cur;
    }
  }

  // ---------------------------------------------------------------- shut lines
  if (lod === 0) {
    const lines = new Soup();
    for (const c of D.seams || []) {
      const poly = c.poly, fn = c.end === 'top' ? (x, y, z, s, v) => (v >= 1.0 && v < 2 ? sdPoly(poly, x, z) : 1)
        : c.end === 'rear' ? (x, y, z, s, v) => (x < -1 && v < 1.1 ? sdPoly(poly, z, y) : 1) : c.end === 'front' ? (x, y, z, s, v) => (x > 1 && v < 1.1 ? sdPoly(poly, z, y) : 1)
        : (x, y, z, s, v) => (z > 0.4 && v < (c.vmax || 2.0) ? sdPoly(poly, x, y) : 1);
      seam(S, fn, c.w || 0.0032, lines, 0.0014, T.RUBBER);
    }
    half.append(lines);
  }
  // Accent areas (two-tone, stripes) are just re-tagged paint.
  S.tag(T.PAINT);
  for (const s of D.accents || []) {
    const r = S.split(region(s.end)(roundPoly(s.poly, s.r ?? 0.01)));
    S = keepMeta(r.outside); half.append(r.inside.tag(s.tag ?? T.GLOSS));
  }
  half.append(S);

  // --------------------------------------------------------------- underbody
  {
    const n = 40, ring = [];
    for (let i = 0; i <= n; i++) { shell.evalAt((i / n) * K, 0, tmp); ring.push([tmp[0] * 0.985, tmp[1] + 0.012, tmp[2] * 0.97]); }
    for (let i = 0; i < n; i++) { const a = ring[i], b = ring[i + 1]; half.quad([a[0], a[1], 0], a, b, [b[0], b[1], 0], [0, -1, 0], T.RUBBER); half.quad([a[0], a[1], 0], [b[0], b[1], 0], b, a, [0, -1, 0], T.RUBBER); }
  }
  // ----------------------------------------------------------- bolted-on parts
  const add = (g, m, tag) => half.addGeometry(g, m, tag);
  const mr = D.mirror;
  if (mr) {
    add(pill(0.13, 0.125, 0.2, 3.4, lod ? 3 : 7), mat(mr.x, mr.y, mr.z, 0, 0.1, 0), mr.tag ?? T.PAINT);
    if (lod < 2) { add(new THREE.BoxGeometry(0.005, 0.09, 0.155), mat(mr.x - 0.062, mr.y, mr.z, 0, 0.1, 0), T.CHROME); add(pill(0.06, 0.035, 0.18, 4, 3), mat(mr.x + 0.01, mr.y - 0.06, mr.z - 0.11, 0.35, 0, 0), T.GLOSS); }
  }
  if (lod < 2) {
    for (const h of D.handles || []) add(pill(0.16, 0.024, 0.03, 4, 4), mat(h[0], h[1], h[2]), T.PAINT);
    for (const e of D.exhaust || []) {
      const R0 = e.r, sq = e.sq || 1;
      add(new THREE.CylinderGeometry(R0, R0, 0.14, lod ? 10 : 22, 1, true), mat(e.x, e.y, e.z, 0, 0, Math.PI / 2, 1, 1, sq), T.CHROME);
      add(new THREE.CylinderGeometry(R0 * 0.82, R0 * 0.82, 0.14, lod ? 10 : 22, 1, true).scale(1, 1, -1), mat(e.x, e.y, e.z, 0, 0, Math.PI / 2, 1, 1, sq), T.RUBBER);
      add(new THREE.RingGeometry(R0 * 0.82, R0, lod ? 10 : 22), mat(e.x - 0.07, e.y, e.z, 0, -Math.PI / 2, 0, sq, 1, 1), T.CHROME);
      add(new THREE.CircleGeometry(R0 * 0.84, 14), mat(e.x - 0.01, e.y, e.z, 0, -Math.PI / 2, 0, sq, 1, 1), T.RUBBER);
    }
    for (const f of D.fins || []) add(slab(f.pts, 0.012), mat(f.x || 0, f.y || 0, f.z, 0, f.ry || 0, 0), f.tag ?? T.CARBON);
  }
  for (const b of D.boxes || []) { if (lod === 2 && !b.big) continue; add(b.p ? pill(b.s[0], b.s[1], b.s[2], b.p, lod ? 3 : 6) : new THREE.BoxGeometry(...b.s), mat(b.at[0], b.at[1], b.at[2], b.r?.[0] || 0, b.r?.[1] || 0, b.r?.[2] || 0), b.tag); }

  // Rear wing: aerofoil blade on pedestals.
  const wing = kit.spoiler === undefined ? D.wing : D.wings?.[kit.spoiler] ?? (kit.spoiler === 'stock' ? D.wing : null);
  if (wing && (lod < 2 || wing.y > 1.1)) {
    const foil = (c, t) => { const o = [], n = lod ? 5 : 10; for (let i = 0; i <= n; i++) { const x = i / n; o.push([-c * x, t * (1.48 * Math.sqrt(x) - 0.63 * x - 1.76 * x * x + 1.42 * x ** 3 - 0.5 * x ** 4) + t * 0.1]); } for (let i = n - 1; i > 0; i--) { const x = i / n; o.push([-c * x, -t * 0.28 * Math.sin(Math.PI * x)]); } return o; };
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(foil(wing.c, wing.t).map((p) => new THREE.Vector2(...p))), { depth: wing.hw, bevelEnabled: false, steps: lod ? 2 : 8 });
    if (wing.arch) { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const k = a.getZ(i) / wing.hw; a.setY(i, a.getY(i) - wing.arch * k ** 3.2); a.setX(i, a.getX(i) - (wing.sweep || 0) * k * k); } g.computeVertexNormals(); }
    add(g, mat(wing.x, wing.y, 0, 0, 0, wing.aoa || -0.12), wing.tag ?? T.PAINT);
    if (wing.plate) add(slab(wing.plate, 0.014), mat(wing.x, wing.y, wing.hw, 0, 0, 0), wing.plateTag ?? T.CARBON);
    for (const s of wing.stands || []) add(slab(s.pts, s.t || 0.022, 0.003), mat(0, 0, s.z), s.tag ?? T.GLOSS);
  }

  // ------------------------------------------------------------------- cabin
  if (lod === 0) {
    const c = D.cabin, seat = (z) => {
      add(pill(0.5, 0.16, 0.46, 4, 5), mat(c.x - 0.02, c.y, z), T.CABIN); add(pill(0.16, 0.62, 0.45, 4, 5), mat(c.x - 0.32, c.y + 0.32, z, 0, 0, 0.22), T.CABIN); add(pill(0.1, 0.17, 0.26, 3, 4), mat(c.x - 0.42, c.y + 0.7, z, 0, 0, 0.2), T.CABIN);
    };
    seat(0.37);
    add(pill(0.42, 0.2, 1.5, 5, 5), mat(c.x + 0.86, c.y + 0.3, 0), T.CABIN);
    add(new THREE.BoxGeometry(2.3, 0.05, 0.7), mat(c.x - 0.2, c.y - 0.14, 0.35), T.CABIN);
    add(new THREE.BoxGeometry(0.06, 0.62, 0.72), mat(c.x - 0.95, c.y + 0.12, 0.36), T.CABIN);
  }
  body.append(half.withMirror());
  if (lod === 0) { // driver sits on the left
    const c = D.cabin, z = -0.37;
    body.addGeometry(new THREE.TorusGeometry(0.17, 0.016, 8, 24), mat(c.x + 0.52, c.y + 0.36, z, 0, Math.PI / 2, 0).multiply(mat(0, 0, 0, 0.35, 0, 0)), T.CABIN);
    body.addGeometry(pill(0.24, 0.5, 0.42, 3, 5), mat(c.x - 0.14, c.y + 0.34, z, 0, 0, 0.2), T.CABIN);
    body.addGeometry(pill(0.28, 0.27, 0.25, 2.4, 7), mat(c.x - 0.14, c.y + 0.72, z), T.GLOSS);
    for (const s of [-1, 1]) body.addGeometry(pill(0.46, 0.09, 0.09, 3, 4), mat(c.x + 0.16, c.y + 0.36, z + s * 0.19, 0, -s * 0.12, -0.08), T.CABIN);
  }
  for (const p of D.plates || []) if (lod < 2) {
    const g = new THREE.PlaneGeometry(0.34, 0.17); body.addGeometry(g, mat(p.x, p.y, 0, 0, p.x > 0 ? Math.PI / 2 : -Math.PI / 2, 0).multiply(mat(0, 0, 0, p.tilt || 0)), T.PLATE);
  }
  const glassAll = glass.withMirror();
  const bg = body.toGeometry(), gg = glassAll.count ? glassAll.toGeometry() : null;
  return { body: bg, glass: gg, total };
}

// ---------------------------------------------------------------------- wheels
/** Wheel centred at the origin, axle along z, outer face towards +z. */
export function buildWheel(style, R, width, lod = 0) {
  const s = new Soup(), seg = [36, 14, 10][lod], rr = R * style.rim, w = width / 2;
  const lathe = (pts, tag, n = seg) => { const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), n); s.addGeometry(g, mat(0, 0, 0, Math.PI / 2), tag); };
  // Tyre with a shouldered tread and bulged sidewall.
  lathe([[rr, -w * 0.9], [rr + (R - rr) * 0.45, -w * 1.02], [R - 0.012, -w * 0.88], [R, -w * 0.7], [R, w * 0.7], [R - 0.012, w * 0.88], [rr + (R - rr) * 0.45, w * 1.02], [rr, w * 0.9]], T.RUBBER);
  if (lod === 2) { s.addGeometry(new THREE.CircleGeometry(rr, 10), mat(0, 0, w * 0.82), T.RIM); return s.toGeometry(); }
  // Rim barrel and lip.
  lathe([[rr * 0.9, -w * 0.8], [rr * 0.9, w * 0.35], [rr * 0.95, w * 0.78], [rr * 1.005, w * 0.95], [rr * 1.02, w * 0.9]], style.lip ?? T.RIM);
  lathe([[rr * 1.0, w * 0.93], [rr * 0.94, w * 0.74], [rr * 0.91, w * 0.3], [rr * 0.91, -w * 0.8]], style.lip ?? T.RIM); // the side you see, looking in
  s.addGeometry(new THREE.TorusGeometry(rr * 0.985, lod ? 0.011 : 0.0125, lod ? 4 : 7, seg), mat(0, 0, w * 0.93), style.lip ?? T.RIM);
  // Brake disc sits behind the spokes.
  if (lod) s.addGeometry(new THREE.CircleGeometry(rr * 0.88, seg), mat(0, 0, w * 0.1), T.RUBBER); else s.addGeometry(new THREE.CylinderGeometry(rr * 0.74, rr * 0.74, 0.026, seg), mat(0, 0, 0.0, Math.PI / 2), T.DISC);
  const face = w * (style.dish ?? 0.62), n = style.n, sp = style.spoke;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const arm of sp) {
      const th = arm.th ?? 0.03, g = slab(arm.pts.map(([x, y]) => [x * rr, y * rr]), th, lod ? 0 : 0.004), p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { // spokes curve back towards the hub and out to the lip
        const r = Math.hypot(p.getX(k), p.getY(k)) / rr; p.setZ(k, p.getZ(k) + face + (arm.curve ?? 0.03) * Math.sin(r * Math.PI) - (arm.back ?? 0.02) * (1 - r) + (arm.out ?? 0.02) * r * r);
      }
      g.computeVertexNormals(); s.addGeometry(g, mat(0, 0, 0, 0, 0, a), arm.tag ?? T.RIM);
    }
  }
  s.addGeometry(new THREE.CylinderGeometry(rr * 0.17, rr * 0.2, 0.05, lod ? 7 : 18), mat(0, 0, face - 0.005, Math.PI / 2), T.RIM);
  if (!lod) s.addGeometry(new THREE.CylinderGeometry(rr * 0.11, rr * 0.11, 0.056, 16), mat(0, 0, face, Math.PI / 2), T.GLOSS);
  return s.toGeometry();
}
export const WHEELS = {
  six: { name: 'Kage 6', n: 6, rim: 0.76, dish: 0.6, spoke: [{ pts: [[0.12, -0.085], [0.6, -0.07], [0.97, -0.115], [0.97, 0.115], [0.6, 0.07], [0.12, 0.085]], curve: 0.02 }] },
  split5: { name: 'Vento Split', n: 5, rim: 0.78, dish: 0.66, spoke: [{ pts: [[0.1, -0.1], [0.98, -0.2], [0.98, -0.085], [0.34, -0.015], [0.34, 0.015], [0.98, 0.085], [0.98, 0.2], [0.1, 0.1]], curve: 0.028 }] },
  ten: { name: 'Corsa 10', n: 10, rim: 0.79, dish: 0.6, spoke: [{ pts: [[0.12, -0.04], [0.97, -0.042], [0.97, 0.042], [0.12, 0.04]], curve: 0.03, th: 0.034 }] },
  turbine: { name: 'Turbina', n: 14, rim: 0.78, dish: 0.58, spoke: [{ pts: [[0.16, -0.02], [0.6, 0.06], [0.97, 0.2], [0.97, 0.27], [0.56, 0.13], [0.16, 0.05]], curve: 0.02, th: 0.022 }] },
  five: { name: 'Brawler 5', n: 5, rim: 0.75, dish: 0.5, spoke: [{ pts: [[0.1, -0.15], [0.45, -0.12], [0.97, -0.17], [0.97, 0.17], [0.45, 0.12], [0.1, 0.15]], curve: 0.034, th: 0.04 }] },
  mesh: { name: 'Altmark M8', n: 10, rim: 0.78, dish: 0.6, spoke: [{ pts: [[0.12, -0.03], [0.55, -0.03], [0.97, -0.17], [0.97, -0.1], [0.6, 0.0], [0.97, 0.1], [0.97, 0.17], [0.55, 0.03], [0.12, 0.03]], curve: 0.02, th: 0.026 }] },
};
