// Turns the authored map into drivable geometry: trimmed road ribbons, junction polygons, curb
// loops (city blocks), collision walls and a fast multi-level ground query.
import { clamp, lerp, hermite, hermiteSlope, smoothPolyline, pointInPoly, SpatialHash, smoothstep, TAU } from '../core/math.js';
import { ROAD_TYPES } from './mapdata.js';
import { ShapeUtils, Vector2 } from 'three';

export const SURF = { ASPHALT: 0, WALK: 1, OFF: 2 };
const CURB = 0.14;

export class RoadNet {
  constructor(map) {
    this.map = map;
    this.nodes = [...map.nodes.values()].map((n, i) => ({ ...n, idx: i, out: [], poly: null, r: 0 }));
    this.nodeById = new Map(this.nodes.map((n) => [n.id, n]));
    this.edges = [];
    this.hash = new SpatialHash(24);
    this.buildEdges();
    this.buildJunctions();
    this.finishEdges();
    this.buildLoops();
    this.buildSurfaces();
    this.buildWalls();
    this.buildFloors();
  }

  // ---------------------------------------------------------------- edges
  buildEdges() {
    for (const e of this.map.edges) {
      const a = this.nodeById.get(e.a), b = this.nodeById.get(e.b);
      if (!a || !b) throw new Error(`bad edge ${e.a}-${e.b}`);
      const T = ROAD_TYPES[e.type];
      const raw = [[a.x, a.z], ...(e.ctrl || []), [b.x, b.z]];
      const poly = smoothPolyline(raw, 5);
      const cum = [0];
      for (let i = 1; i < poly.length; i++)
        cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
      const edge = {
        ...e, idx: this.edges.length, A: a, B: b, T, hw: T.hw, poly, cum, len: cum[cum.length - 1],
        ta: 0, tb: 0, participates: (e.level || 0) === 0,
      };
      edge.dirA = this.endDir(edge, 0); edge.dirB = this.endDir(edge, 1);
      this.edges.push(edge);
      a.out.push({ e: edge, end: 0 }); b.out.push({ e: edge, end: 1 });
    }
  }
  endDir(edge, end) {
    const { poly, cum, len } = edge;
    const s = Math.min(14, len * 0.3);
    const [px, pz] = this.polyAt(edge, end ? len - s : s);
    const o = end ? poly[poly.length - 1] : poly[0];
    const l = Math.hypot(px - o[0], pz - o[1]);
    return [(px - o[0]) / l, (pz - o[1]) / l];
  }
  polyAt(edge, s) {
    const { poly, cum } = edge;
    s = clamp(s, 0, edge.len);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [lerp(poly[lo][0], poly[hi][0], t), lerp(poly[lo][1], poly[hi][1], t)];
  }

  // ------------------------------------------------------------ junctions
  buildJunctions() {
    for (const n of this.nodes) {
      const spokes = n.out.filter((o) => o.e.participates).map((o) => {
        const d = o.end ? o.e.dirB : o.e.dirA;
        return { ...o, dx: d[0], dz: d[1], px: -d[1], pz: d[0], w: o.e.hw, ang: Math.atan2(d[1], d[0]), trim: 0 };
      }).sort((p, q) => p.ang - q.ang);
      n.spokes = spokes;
      n.corners = [];
      const k = spokes.length;
      if (!k) continue;
      if (n.joint) { // smooth continuation: no junction polygon, no trimming
        for (let i = 0; i < k; i++) n.corners.push({ pts: [], joint: true });
        if (k === 2) {
          const [p, q] = spokes;
          const tx = p.dx - q.dx, tz = p.dz - q.dz, l = Math.hypot(tx, tz);
          n.tangent = [tx / l, tz / l];
        } else {
          const all = n.out.map((o) => (o.end ? o.e.dirB : o.e.dirA));
          if (all.length === 2) {
            const tx = all[0][0] - all[1][0], tz = all[0][1] - all[1][1], l = Math.hypot(tx, tz);
            n.tangent = [tx / l, tz / l];
          }
        }
        continue;
      }
      for (let i = 0; i < k; i++) {
        const p = spokes[i], q = spokes[(i + 1) % k];
        let g = q.ang - p.ang;
        if (g <= 1e-6) g += TAU;
        const corner = { pts: [], tp: 0, tq: 0 };
        const ax = n.x + p.px * p.w, az = n.z + p.pz * p.w;
        const bx = n.x - q.px * q.w, bz = n.z - q.pz * q.w;
        if (g < Math.PI - 0.12) {
          const det = p.dx * -q.dz + q.dx * p.dz;
          const t = ((bx - ax) * -q.dz + q.dx * (bz - az)) / det;
          const u = (p.dx * (bz - az) - p.dz * (bx - ax)) / det;
          const big = p.e.type === 'express' || q.e.type === 'express';
          const small = p.e.type === 'alley' || q.e.type === 'alley';
          const r = big ? 30 : small ? 5 : g < 1.2 ? 8 : 15;
          const tl = r / Math.tan(g / 2);
          const cx = ax + p.dx * t, cz = az + p.dz * t;
          corner.tp = t + tl; corner.tq = u + tl;
          const bis = Math.hypot(p.dx + q.dx, p.dz + q.dz) || 1;
          const d = r / Math.sin(g / 2);
          const ox = cx + ((p.dx + q.dx) / bis) * d, oz = cz + ((p.dz + q.dz) / bis) * d;
          const s0 = Math.atan2(cz + p.dz * tl - oz, cx + p.dx * tl - ox);
          let s1 = Math.atan2(cz + q.dz * tl - oz, cx + q.dx * tl - ox);
          let ds = s1 - s0;
          while (ds > Math.PI) ds -= TAU;
          while (ds < -Math.PI) ds += TAU;
          const seg = big ? 14 : small ? 5 : 11;
          for (let m = 0; m <= seg; m++) {
            const a = s0 + (ds * m) / seg;
            corner.pts.push([ox + Math.cos(a) * r, oz + Math.sin(a) * r]);
          }
        } else if (g > Math.PI + 0.12 && k > 1) {
          const a0 = p.ang + Math.PI / 2, a1 = a0 + (g - Math.PI), seg = Math.max(2, Math.round((g - Math.PI) / 0.2));
          for (let m = 0; m <= seg; m++) {
            const a = lerp(a0, a1, m / seg), r = lerp(p.w, q.w, m / seg);
            corner.pts.push([n.x + Math.cos(a) * r, n.z + Math.sin(a) * r]);
          }
        }
        n.corners.push(corner);
        p.trim = Math.max(p.trim, corner.tp); q.trim = Math.max(q.trim, corner.tq);
      }
      for (const s of spokes) {
        const t = Math.max(s.trim + 1.2, 2);
        s.trim = t;
        if (s.end) s.e.tb = t; else s.e.ta = t;
      }
    }
    for (const e of this.edges)
      if (e.ta + e.tb > e.len - 12) console.warn('tight edge', e.a, e.b, e.len.toFixed(0), e.ta.toFixed(0), e.tb.toFixed(0));
  }

  finishEdges() {
    const slopeAt = (n) => {
      // Joints keep a continuous grade; real junctions are flat pads.
      if (!n.joint || n.out.length !== 2) return null;
      const [p, q] = n.out;
      const other = (o) => (o.end ? o.e.A : o.e.B);
      return { from: p.e, g: (other(q).h - other(p).h) / (p.e.len + q.e.len) * 1.0 };
    };
    for (const e of this.edges) {
      const ga = slopeAt(e.A), gb = slopeAt(e.B);
      const l = e.len - e.ta - e.tb;
      // Sign convention: slopes are along a->b of this edge.
      e.mA = ga ? (ga.from === e ? -ga.g : ga.g) : 0;
      e.mB = gb ? (gb.from === e ? gb.g : -gb.g) : 0;
      if (ga && e.A.out[0].e === e) e.mA = -ga.g; // edge leaves the joint backwards
      if (gb && e.B.out[0].e !== e) e.mB = -gb.g;
      e.run = l;
      const n = Math.max(2, Math.round(l / (e.ctrl || e.arch || Math.abs(e.A.h - e.B.h) > 0.5 ? 8 : 14)) + 1);
      const P = [];
      for (let i = 0; i < n; i++) {
        const s = e.ta + (l * i) / (n - 1);
        const [x, z] = this.polyAt(e, s);
        P.push({ x, z, s, h: this.heightAt(e, s), m: this.slopeAt(e, s), nx: 0, nz: 0 });
      }
      for (let i = 0; i < n; i++) {
        const [x0, z0] = this.polyAt(e, P[i].s - 3), [x1, z1] = this.polyAt(e, P[i].s + 3);
        const L = Math.hypot(x1 - x0, z1 - z0) || 1;
        P[i].nx = -(z1 - z0) / L; P[i].nz = (x1 - x0) / L; // right-hand normal
      }
      const fix = (node, p, dir) => {
        if (!node.joint || !node.tangent) return;
        let [tx, tz] = node.tangent;
        if (tx * p.nz - tz * p.nx < 0) { tx = -tx; tz = -tz; }
        p.nx = -tz; p.nz = tx;
      };
      fix(e.A, P[0]); fix(e.B, P[n - 1]);
      e.pts = P;
    }
  }
  heightAt(e, s) {
    const l = e.run ?? e.len, t = clamp((s - e.ta) / l, 0, 1);
    const a = Math.sin(Math.PI * t);
    return hermite(e.A.h, e.mA * l, e.B.h, e.mB * l, t) + (e.arch || 0) * a * a;
  }
  slopeAt(e, s) {
    const l = e.run, t = clamp((s - e.ta) / l, 0, 1);
    return hermiteSlope(e.A.h, e.mA * l, e.B.h, e.mB * l, t) / l + ((e.arch || 0) * Math.PI * Math.sin(TAU * t)) / l;
  }

  // ---------------------------------------------------- curb loops / blocks
  buildLoops() {
    // Half-edges: travelling along an edge with the block on the right-hand side.
    const used = new Set();
    this.loops = [];
    const key = (e, rev) => e.idx * 2 + (rev ? 1 : 0);
    for (const e0 of this.edges) {
      if (!e0.participates) continue;
      for (const r0 of [0, 1]) {
        if (used.has(key(e0, r0))) continue;
        const verts = [];
        let e = e0, rev = r0, guard = 0;
        while (!used.has(key(e, rev)) && guard++ < 4000) {
          used.add(key(e, rev));
          const P = e.pts, sgn = rev ? -1 : 1, T = e.T;
          for (let i = 0; i < P.length; i++) {
            const p = P[rev ? P.length - 1 - i : i];
            const ground = e.elevated ? this.groundUnder(e, p) : p.h;
            verts.push({ x: p.x + p.nx * e.hw * sgn, z: p.z + p.nz * e.hw * sgn, h: ground, e, side: sgn, w: T.walk, s: p.s, corner: false });
          }
          const node = rev ? e.A : e.B;
          const me = node.spokes.findIndex((s) => s.e === e && s.end === (rev ? 0 : 1));
          const k = node.spokes.length;
          const prev = (me - 1 + k) % k;
          const c = node.corners[prev];
          const nx = node.spokes[prev];
          if (c && c.pts.length) {
            for (let i = c.pts.length - 1; i >= 0; i--) {
              const t = 1 - i / Math.max(1, c.pts.length - 1);
              verts.push({ x: c.pts[i][0], z: c.pts[i][1], h: node.h, e: t < 0.5 ? e : nx.e, side: 0, w: lerp(T.walk, nx.e.T.walk, t), s: 0, corner: true, node });
            }
          }
          e = nx.e; rev = nx.end;
        }
        this.finishLoop(verts);
      }
    }
    let best = null;
    for (const L of this.loops) if (!best || Math.abs(L.area) > Math.abs(best.area)) best = L;
    best.kind = 'outer';
    const sgn = Math.sign(best.area);
    this.loops.forEach((L, i) => { L.idx = i; if (L !== best && Math.sign(L.area) === sgn) L.kind = 'sliver'; });
    for (const mk of this.map.marks)
      for (const L of this.loops)
        if (L.kind === 'block' && pointInPoly(mk.x, mk.z, L.verts)) { L.kind = mk.kind; L.name = mk.name; }
  }
  groundUnder(e, p) {
    // Terrain level below an elevated road: interpolate the two end pads.
    return lerp(e.A.joint ? 0 : e.A.h, e.B.joint ? 0 : e.B.h, clamp(p.s / e.len, 0, 1));
  }
  finishLoop(raw) {
    const verts = [];
    for (const v of raw) {
      const l = verts[verts.length - 1];
      if (!l || Math.hypot(v.x - l.x, v.z - l.z) > 0.25) verts.push(v);
    }
    while (verts.length > 2 && Math.hypot(verts[0].x - verts[verts.length - 1].x, verts[0].z - verts[verts.length - 1].z) < 0.25) verts.pop();
    const n = verts.length;
    if (n < 3) return;
    let area = 0, cx = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const a = verts[i], b = verts[(i + 1) % n], c = a.x * b.z - b.x * a.z;
      area += c; cx += (a.x + b.x) * c; cz += (a.z + b.z) * c;
    }
    area /= 2;
    for (let i = 0; i < n; i++) {
      const p = verts[(i - 1 + n) % n], v = verts[i], q = verts[(i + 1) % n];
      let ax = v.x - p.x, az = v.z - p.z, bx = q.x - v.x, bz = q.z - v.z;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      ax /= la; az /= la; bx /= lb; bz /= lb;
      let nx = -(az + bz), nz = ax + bx;
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      const c = Math.max(0.45, nx * -az + nz * ax);
      v.nx = nx; v.nz = nz; v.miter = 1 / c;
      v.ix = v.x + nx * v.w * v.miter; v.iz = v.z + nz * v.w * v.miter;
    }
    this.loops.push({ verts, area, cx: cx / (6 * area), cz: cz / (6 * area), kind: 'block', name: '' });
  }

  /** The same block floors the renderer draws, so a car that leaves the road lands on what you can see. */
  buildFloors() {
    const F = (this.floors = new SpatialHash(32));
    for (const L of this.loops) {
      if (L.kind === 'water' || L.kind === 'outer') continue; const V = L.verts, h = (v) => (v.e.elevated ? 0 : v.h) + 0.13;
      const tris = ShapeUtils.triangulateShape(V.map((v) => new Vector2(v.ix, v.iz)), []);
      for (const [a, b, c] of tris) { const A = V[a], B = V[b], C = V[c], t = { ax: A.ix, az: A.iz, ah: h(A), bx: B.ix, bz: B.iz, bh: h(B), cx: C.ix, cz: C.iz, ch: h(C) }; F.insertBox(t, Math.min(t.ax, t.bx, t.cx), Math.min(t.az, t.bz, t.cz), Math.max(t.ax, t.bx, t.cx), Math.max(t.az, t.bz, t.cz)); }
    }
  }
  /** Height of the block floor at x, z, or null outside every block. */
  floorAt(x, z) {
    const L = this.floors && this.floors.cellAt(x, z); if (!L) return null;
    for (const t of L) { const d = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz); if (Math.abs(d) < 1e-9) continue; const u = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / d, v = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / d, w = 1 - u - v; if (u >= -1e-4 && v >= -1e-4 && w >= -1e-4) return u * t.ah + v * t.bh + w * t.ch; }
    return null;
  }

  // ------------------------------------------------------- ground surfaces
  buildSurfaces() {
    for (const e of this.edges) {
      const P = e.pts;
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], b = P[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const seg = {
          _q: 0, poly: null, e, x: a.x, z: a.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, len, s0: a.s, sl: b.s - a.s,
          h0: a.h, h1: b.h, m0: a.m * (b.s - a.s), m1: b.m * (b.s - a.s), hw: e.hw, walk: e.T.walk,
          open: e.participates && !e.elevated,
        };
        const r = e.hw + 9;
        this.hash.insertBox(seg, Math.min(a.x, b.x) - r, Math.min(a.z, b.z) - r, Math.max(a.x, b.x) + r, Math.max(a.z, b.z) + r);
      }
    }
    for (const n of this.nodes) {
      if (n.joint || !n.spokes.length) continue;
      const poly = [];
      n.spokes.forEach((s, i) => {
        const P = s.e.pts, p = s.end ? P[P.length - 1] : P[0], sg = s.end ? -1 : 1;
        poly.push({ x: p.x - p.nx * s.w * sg, z: p.z - p.nz * s.w * sg });
        poly.push({ x: p.x + p.nx * s.w * sg, z: p.z + p.nz * s.w * sg });
        for (const c of n.corners[i].pts) poly.push({ x: c[0], z: c[1] });
      });
      n.poly = poly;
      n.r = Math.max(...poly.map((p) => Math.hypot(p.x - n.x, p.z - n.z)));
      const it = { _q: 0, poly, node: n, x: n.x, z: n.z, r2: n.r * n.r, rw2: (n.r + 2) * (n.r + 2), h: n.h };
      const r = n.r + 2;
      this.hash.insertBox(it, n.x - r, n.z - r, n.x + r, n.z + r);
    }
  }

  /**
   * Highest drivable surface at (x,z) that is not above yRef. Writes into `out`:
   * y, nx, ny, nz, kind, e (edge or null), node, d (signed lateral offset), s (along edge).
   */
  ground(x, z, yRef, out) {
    const cell = this.hash.cellAt(x, z);
    let best = -1e9, walkY = -1e9, walkSeg = null, under = -1e9;
    out.kind = SURF.OFF; out.e = null; out.node = null; out.nx = 0; out.ny = 1; out.nz = 0;
    if (cell) for (let i = 0; i < cell.length; i++) {
      const it = cell[i];
      const rx = x - it.x, rz = z - it.z;
      if (it.poly) {
        const d2 = rx * rx + rz * rz;
        if (d2 > it.rw2 || it.h > yRef) continue;
        if (d2 <= it.r2 && pointInPoly(x, z, it.poly)) {
          if (it.h > best) { best = it.h; out.kind = SURF.ASPHALT; out.node = it.node; out.e = null; out.nx = 0; out.ny = 1; out.nz = 0; }
        } else if (it.h + CURB > walkY) { walkY = it.h + CURB; walkSeg = null; }
        continue;
      }
      const t = rx * it.dx + rz * it.dz;
      if (t < -0.4 || t > it.len + 0.4) continue;
      const d = rz * it.dx - rx * it.dz, ad = d < 0 ? -d : d;
      if (ad > it.hw + it.walk + 4) continue;
      const u = t < 0 ? 0 : t > it.len ? 1 : t / it.len;
      const h = hermite(it.h0, it.m0, it.h1, it.m1, u);
      if (it.e.elevated && ad <= it.hw + 1.2) { const gu = this.groundUnder(it.e, { s: it.s0 + u * it.sl }) + 0.12; if (gu <= yRef + 0.6 && gu > under) under = gu; } // the strip of ground beneath a raised road
      if (h > yRef) continue;
      if (ad <= it.hw) {
        if (h > best) {
          best = h;
          const g = hermiteSlope(it.h0, it.m0, it.h1, it.m1, u) / it.sl, l = 1 / Math.sqrt(1 + g * g);
          out.kind = SURF.ASPHALT; out.e = it.e; out.node = null; out.d = d; out.s = it.s0 + u * it.sl;
          out.nx = -g * it.dx * l; out.ny = l; out.nz = -g * it.dz * l;
        }
      } else if (it.open) {
        const w = h + CURB * smoothstep(0, 0.4, ad - it.hw);
        if (w > walkY) { walkY = w; walkSeg = it; }
      }
    }
    if (best > -1e8) {
      if (walkY > best + 2.5) { /* standing under a raised sidewalk is impossible here */ }
      out.y = best;
      return out;
    }
    if (walkY > -1e8) { out.y = walkY; out.kind = SURF.WALK; return out; }
    // Off the paving: the block floor if there is one, otherwise level with the nearest road. Never a stale height.
    if (under > -1e8) { out.y = under; return out; }
    const f = this.floorAt(x, z); if (f !== null && f <= yRef + 0.6) { out.y = f; return out; }
    let near = 1e9, nh = 0; if (cell) for (let i = 0; i < cell.length; i++) { const it = cell[i], d = (x - it.x) ** 2 + (z - it.z) ** 2, h = it.poly ? it.h : Math.min(it.h0, it.h1); if (d < near && h <= yRef + 0.6) { near = d; nh = h; } }
    out.y = near < 1e9 ? nh : 0;
    return out;
  }

  // -------------------------------------------------------- collision walls
  buildWalls() {
    const walls = (this.walls = []);
    const add = (x0, z0, x1, z1, y0, y1, kind, two = false) => {
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 0.05) return;
      const tx = (x1 - x0) / l, tz = (z1 - z0) / l;
      walls.push({ _q: 0, x0, z0, x1, z1, tx, tz, len: l, nx: tz, nz: -tx, y0, y1, kind, two });
    };
    // Block fronts: normal must face the road, i.e. away from the block interior (right side of travel).
    for (const L of this.loops) {
      const V = L.verts, n = V.length;
      for (let i = 0; i < n; i++) {
        const a = V[i], b = V[(i + 1) % n];
        if (a.e.elevated && b.e.elevated) continue;
        add(a.ix, a.iz, b.ix, b.iz, Math.min(a.h, b.h) - 2, Math.max(a.h, b.h) + 7, a.e.type === 'express' || a.e.bridge ? 'barrier' : 'front');
      }
    }
    for (const e of this.edges) {
      const P = e.pts;
      if (e.elevated || !e.participates)
        for (const sg of [-1, 1])
          for (let i = 0; i + 1 < P.length; i++) {
            const a = P[sg > 0 ? i : P.length - 1 - i], b = P[sg > 0 ? i + 1 : P.length - 2 - i], w = e.hw + 0.15;
            add(a.x + a.nx * w * sg, a.z + a.nz * w * sg, b.x + b.nx * w * sg, b.z + b.nz * w * sg, Math.min(a.h, b.h) - 0.8, Math.max(a.h, b.h) + 1.6, 'barrier');
          }
      if (e.T.median > 0) // each face of the divider is its own one-sided wall
        for (const sg of [-1, 1])
          for (let i = 0; i + 1 < P.length; i++) {
            const a = P[sg > 0 ? P.length - 1 - i : i], b = P[sg > 0 ? P.length - 2 - i : i + 1], w = e.T.median * 0.5 - 0.05;
            add(a.x + a.nx * w * sg, a.z + a.nz * w * sg, b.x + b.nx * w * sg, b.z + b.nz * w * sg, Math.min(a.h, b.h) - 0.5, Math.max(a.h, b.h) + 1.2, 'median');
          }
    }
    // Soft drivable limits (kerbs, dividers, deck edges) used to measure racing corridors.
    this.limits = new SpatialHash(24);
    const lim = (x0, z0, x1, z1, y, e) => {
      const it = { _q: 0, x0, z0, x1, z1, y, e };
      this.limits.insertBox(it, Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1));
    };
    for (const L of this.loops)
      L.verts.forEach((a, i) => {
        const b = L.verts[(i + 1) % L.verts.length];
        if (!(a.e.elevated && b.e.elevated)) lim(a.x, a.z, b.x, b.z, a.h, a.e);
      });
    for (const w of walls) if (w.kind === 'median' || (w.kind === 'barrier' && w.y1 - w.y0 < 4)) lim(w.x0, w.z0, w.x1, w.z1, w.y0 + 0.7, null);
    this.wallHash = new SpatialHash(24);
    for (const w of walls)
      this.wallHash.insertBox(w, Math.min(w.x0, w.x1) - 1, Math.min(w.z0, w.z1) - 1, Math.max(w.x0, w.x1) + 1, Math.max(w.z0, w.z1) + 1);
  }
}
