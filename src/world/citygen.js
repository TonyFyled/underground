// Fills the road network with a city: buildings, street lamps, signs, trees, signals and landmarks.
// Output is plain data; the renderer and the collision world both read from it.
import { SURF } from './roadnet.js';
import { RNG, clamp, lerp, smoothstep, pointInPoly, SpatialHash, fbm } from '../core/math.js';

export const LAMP = {
  core: [1.0, 0.86, 0.66], neon: [1.0, 0.55, 0.42], heights: [1.0, 0.66, 0.34], docks: [0.72, 1.0, 0.78], east: [0.74, 0.86, 1.0], west: [1.0, 0.7, 0.4], loop: [1.0, 0.74, 0.46], deck: [0.8, 0.9, 1.0],
};
export function district(x, z) {
  if (z > 400) return 'docks';
  if (z < -500) return 'heights';
  const r = Math.hypot((x - 80) / 1.15, z + 170);
  if (r < 400) return 'core';
  if (x < -230 && x > -960 && z > -190 && z < 400) return 'neon';
  return x > 380 ? 'east' : 'west';
}

export class City {
  constructor(net, seed = 77) {
    this.net = net; this.rng = new RNG(seed);
    this.buildings = []; this.lamps = []; this.signs = []; this.trees = []; this.signals = []; this.props = []; this.pillars = []; this.steam = []; this.containers = []; this.billboards = []; this.beacons = []; this.lanterns = [];
    for (const L of net.loops) if (L.kind !== 'outer' && L.kind !== 'water') this.fillBlock(L);
    this.outskirts();
    this.streetFurniture();
    this.deckPillars();
    this.landmarks();
  }

  // ----------------------------------------------------------- buildings
  fillBlock(L) {
    const R = this.rng, V = L.verts, n = V.length, poly = V.map((v) => ({ x: v.ix, z: v.iz }));
    const placed = [];
    const inside = (x, z) => pointInPoly(x, z, poly);
    const corners = (b) => { const c = Math.cos(b.rot), s = Math.sin(b.rot); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [b.x + c * i * b.w / 2 - s * k * b.d / 2, b.z + s * i * b.w / 2 + c * k * b.d / 2]); };
    const overlap = (a, b) => {
      const A = corners(a), B = corners(b);
      for (const r of [a.rot, a.rot + Math.PI / 2, b.rot, b.rot + Math.PI / 2]) {
        const ux = Math.cos(r), uz = Math.sin(r); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
        for (const p of A) { const q = p[0] * ux + p[1] * uz; a0 = Math.min(a0, q); a1 = Math.max(a1, q); }
        for (const p of B) { const q = p[0] * ux + p[1] * uz; b0 = Math.min(b0, q); b1 = Math.max(b1, q); }
        if (a1 < b0 + 0.05 || b1 < a0 + 0.05) return false;
      }
      return true;
    };
    const ok = (b) => {
      const C = corners(b);
      for (let i = 0; i < 4; i++) {
        const p = C[i], q = C[(i + 1) % 4], cx = b.x, cz = b.z;
        for (const t of [0, 0.25, 0.5, 0.75]) { const x = lerp(p[0], q[0], t), z = lerp(p[1], q[1], t); if (!inside(lerp(x, cx, 0.03), lerp(z, cz, 0.03))) return false; }
      }
      return !placed.some((o) => overlap(b, o));
    };
    if (L.kind === 'park' || L.kind === 'stadium') { this.openBlock(L, poly, inside); return; }

    // Straight runs of frontage.
    const runs = []; let cur = null;
    for (let i = 0; i <= n; i++) {
      const a = V[i % n], b = V[(i + 1) % n], dx = b.ix - a.ix, dz = b.iz - a.iz, l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const ang = Math.atan2(dz, dx), type = a.e.type;
      const same = cur && Math.abs(Math.atan2(Math.sin(ang - cur.ang), Math.cos(ang - cur.ang))) < 0.05 && cur.type === type && !a.corner;
      if (same) { cur.x1 = b.ix; cur.z1 = b.iz; cur.h = Math.min(cur.h, b.h); } else { if (cur) runs.push(cur); cur = { x0: a.ix, z0: a.iz, x1: b.ix, z1: b.iz, ang, type, h: Math.min(a.h, b.h), e: a.e }; }
    }
    if (cur) runs.push(cur);
    for (const r of runs) {
      const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      if (len < 9) continue;
      const tx = (r.x1 - r.x0) / len, tz = (r.z1 - r.z0) / len, nx = -tz, nz = tx; // inward
      const express = r.type === 'express' || r.type === 'deck';
      let s = express ? 12 : 0.6;
      while (s < len - 7) {
        const px = r.x0 + tx * (s + 8), pz = r.z0 + tz * (s + 8), D = district(px, pz), st = this.styleFor(D, px, pz, R);
        let w = Math.min(st.w(), len - s - 0.5); if (len - s - w < 8) w = len - s - 0.5;
        const set = express ? R.range(16, 40) : 0.25; let d = st.d(), done = false;
        for (let k = 0; k < 4 && !done; k++, d *= 0.68) {
          const b = { x: r.x0 + tx * (s + w / 2) + nx * (set + d / 2), z: r.z0 + tz * (s + w / 2) + nz * (set + d / 2), rot: r.ang, w, d, h: st.h(px, pz), base: r.h, style: st.style, D, front: express ? 0 : 1, street: r.type, nx: -nx, nz: -nz, seed: R.next() };
          if (ok(b)) { placed.push(b); done = true; this.raise(b); }
        }
        s += w + (R.chance(st.gap) ? R.range(1.5, 4) : 0.02) + (done ? 0 : 1);
        if (express) s += R.range(8, 30);
      }
    }
    // Second row and towers behind the frontage.
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const p of poly) { minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); minz = Math.min(minz, p.z); maxz = Math.max(maxz, p.z); }
    const area = Math.abs(L.area), tries = clamp(area / 900, 10, 150);
    for (let k = 0; k < tries; k++) {
      const x = R.range(minx, maxx), z = R.range(minz, maxz);
      if (!inside(x, z)) continue;
      const D = district(x, z), st = this.styleFor(D, x, z, R), rot = runs.length ? runs[Math.floor(R.next() * runs.length)].ang : 0;
      const b = { x, z, rot, w: st.w() * 0.95, d: st.d() * 1.05, h: st.h(x, z) * (D === 'core' ? 1.25 : D === 'docks' ? 0.9 : 1.1), base: L.verts[0].h, style: st.style, D, front: 0, seed: R.next(), nx: 0, nz: 1 };
      if (D === 'heights') b.base = this.net.map ? Math.min(...L.verts.map((v) => v.h)) : 0;
      if (ok(b)) { placed.push(b); this.raise(b); }
    }
    L.placed = placed.length;
  }

  styleFor(D, x, z, R) {
    const r = R.next();
    const H = (a, b, p = 1) => () => lerp(a, b, Math.pow(R.next(), p));
    if (D === 'core') {
      const c = 1 - smoothstep(60, 420, Math.hypot(x - 80, z + 170));
      return { w: H(22, 46), d: H(22, 38), h: () => lerp(26, 70, R.next()) + c * c * lerp(20, 170, Math.pow(R.next(), 1.5)), style: r < 0.5 ? 0 : r < 0.78 ? 1 : 6, gap: 0.12 };
    }
    if (D === 'neon') return { w: H(9, 22), d: H(14, 24), h: () => lerp(11, 42, Math.pow(R.next(), 1.7)), style: r < 0.62 ? 3 : r < 0.85 ? 2 : 1, gap: 0.06 };
    if (D === 'heights') return { w: H(13, 28), d: H(12, 20), h: () => (R.chance(0.12) ? lerp(40, 75, R.next()) : lerp(8, 22, R.next())), style: r < 0.55 ? 5 : r < 0.85 ? 2 : 6, gap: 0.4 };
    if (D === 'docks') return { w: H(24, 58), d: H(22, 44), h: () => lerp(8, 17, R.next()), style: r < 0.76 ? 4 : 2, gap: 0.35 };
    if (D === 'east') return { w: H(18, 40), d: H(18, 32), h: () => lerp(16, 64, Math.pow(R.next(), 1.4)), style: r < 0.45 ? 0 : r < 0.75 ? 1 : 6, gap: 0.16 };
    return { w: H(13, 30), d: H(14, 26), h: () => lerp(11, 36, Math.pow(R.next(), 1.5)), style: r < 0.5 ? 2 : r < 0.75 ? 1 : r < 0.9 ? 5 : 6, gap: 0.14 };
  }

  /** Turn one footprint into stacked volumes, roof clutter and signage. */
  raise(b) {
    const R = this.rng, push = (o) => this.buildings.push({ lit: R.range(0.18, 0.5), hue: R.next(), shop: 0, crown: 0, seed: R.next(), ...o });
    const c = Math.cos(b.rot), s = Math.sin(b.rot), at = (u, v) => [b.x + c * u - s * v, b.z + s * u + c * v];
    const shop = b.front && b.style !== 4 && b.D !== 'heights' ? 1 : b.front && R.chance(0.3) ? 1 : 0;
    const base = b.base - 2.5, common = { x: b.x, z: b.z, rot: b.rot, style: b.style, D: b.D };
    if (b.h > 58) {
      const ph = R.range(12, 22), k1 = R.range(0.72, 0.9), k2 = R.range(0.7, 0.88), m = R.range(0.5, 0.78);
      push({ ...common, y: base, w: b.w, d: b.d, h: ph + 2.5, shop, style: b.style });
      const crown = R.chance(0.55) ? R.range(0.3, 1) : 0;
      push({ ...common, y: b.base + ph, w: b.w * k1, d: b.d * k1, h: b.h * m - ph, lit: R.range(0.14, 0.32), crown: 0 });
      push({ ...common, y: b.base + b.h * m, w: b.w * k1 * k2, d: b.d * k1 * k2, h: b.h * (1 - m), lit: R.range(0.1, 0.3), crown });
      if (R.chance(0.6)) { const [x, z] = at(0, 0), mh = R.range(8, 26); push({ x, z, rot: b.rot, D: b.D, style: 7, y: b.base + b.h, w: 0.9, d: 0.9, h: mh }); this.beacons.push({ x, y: b.base + b.h + mh, z, r: 1 }); }
    } else {
      push({ ...common, y: base, w: b.w, d: b.d, h: b.h + 2.5, shop, crown: b.D === 'neon' && R.chance(0.3) ? R.range(0.4, 1) : 0, lit: b.style === 4 ? R.range(0.05, 0.25) : R.range(0.14, 0.42) });
    }
    const top = b.base + b.h, kk = b.h > 58 ? 0.5 : 0.8;
    const n = b.style === 4 ? 2 : R.int(1, 3);
    for (let i = 0; i < n; i++) { const [x, z] = at(R.range(-0.36, 0.36) * b.w * kk, R.range(-0.36, 0.36) * b.d * kk); push({ x, z, rot: b.rot, D: b.D, style: 7, y: top - 0.1, w: R.range(1.6, 5), d: R.range(1.6, 4), h: R.range(1.2, 3.6) }); }
    if (b.style === 2 && R.chance(0.2)) { const [x, z] = at(R.range(-0.25, 0.25) * b.w, R.range(-0.25, 0.25) * b.d); push({ x, z, rot: 0.3, D: b.D, style: 8, y: top + 1.5, w: 3.4, d: 3.4, h: 3.6 }); }
    this.dress(b, at);
  }

  /** Neon, blade signs and rooftop billboards. */
  dress(b, at) {
    if (!b.front) return;
    const R = this.rng, dens = { neon: 1, core: 0.5, east: 0.35, west: 0.3, docks: 0.1, heights: 0.08 }[b.D] * (b.street === 'alley' ? 0.7 : 1);
    const face = Math.atan2(b.nz, b.nx), tx = -b.nz, tz = b.nx; // facing direction, tangent
    const P = (u, out, y) => ({ x: b.x + b.nx * (b.d / 2 + out) + tx * u, z: b.z + b.nz * (b.d / 2 + out) + tz * u, y: b.base + y });
    const hue = () => R.pick([0, 1, 2, 3, 4, 5, 6, 7]);
    // Tall back-lit poster boxes on bigger corners.
    const key = Math.abs(Math.sin(b.x * 47.31 + b.z * 71.89) * 31719.53);
    if (b.h > 13 && b.w > 9 && key % 1 < Math.min(0.46, 0.2 + dens * 0.43)) { const height = Math.min(12, b.h - 6), width = height * 0.38; (this.lightBoxes ??= []).push({ ...P((Math.floor(key) % 2 ? -1 : 1) * (b.w / 2 - 0.55), width / 2 - 0.02, 6 + height / 2), rot: face + Math.PI / 2, w: width, h: height, c: 1, id: Math.floor(key / 3) % 8, kind: 'art' }); }
    // Fascia sign above the shop.
    if (R.chance(dens * 1.1 + 0.2)) this.signs.push({ ...P(0, 0.18, 4.55), rot: face, w: Math.min(b.w * 0.8, R.range(5, 10)), h: 1.15, kind: 'h', id: R.int(0, 23), c: hue(), k: R.chance(0.1) ? 1 : 0 });
    // Vertical blades sticking out over the pavement.
    const blades = R.chance(dens) ? R.int(1, b.D === 'neon' ? 3 : 1) : 0;
    for (let i = 0; i < blades; i++) { const h = Math.min(b.h * 0.62, R.range(4.5, 11)), u = (i - (blades - 1) / 2) * (b.w / (blades + 0.6)) + R.range(-1, 1); this.signs.push({ ...P(clamp(u, -b.w / 2 + 0.6, b.w / 2 - 0.6), 1.05, 5.8 + h / 2 + R.range(0, 1.5)), rot: face + Math.PI / 2, w: h / 4.2, h, kind: 'v', id: R.int(0, 15), c: hue(), k: R.chance(0.14) ? 1 : 0, two: 1 }); }
    if (b.h > 14 && R.chance(dens * 0.42)) { const w = Math.min(b.w * 0.85, R.range(8, 18)); this.signs.push({ ...P(0, 0.4, Math.min(b.h - w * 0.28, R.range(12, 26))), rot: face, w, h: w * 0.5, kind: 'b', id: R.int(0, 7), c: hue(), k: 0 }); }
    if (b.h < 34 && b.h > 9 && R.chance(dens * 0.3)) { const w = R.range(8, 15); this.signs.push({ ...P(0, -1.6, b.h + w * 0.28 + 1.4), rot: face, w, h: w * 0.5, kind: 'b', id: R.int(0, 7), c: hue(), k: 0, frame: 1, two: 0 }); this.buildings.push({ ...P(0, -1.9, b.h), rot: b.rot, style: 7, D: b.D, w: w * 0.9, d: 0.35, h: 1.6, lit: 0, hue: 0, shop: 0, crown: 0, seed: 0 }); }
  }

  openBlock(L, poly, inside) {
    const R = this.rng; let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const p of poly) { minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); minz = Math.min(minz, p.z); maxz = Math.max(maxz, p.z); }
    if (L.kind === 'park') {
      for (let i = 0; i < Math.abs(L.area) / 130; i++) { const x = R.range(minx, maxx), z = R.range(minz, maxz); if (inside(x, z) && fbm(x * 0.02, z * 0.02) > 0.42) this.trees.push({ x, z, y: this.heightNear(L, x, z), s: R.range(0.8, 1.6), k: R.next() }); }
    } else {
      const x = L.cx, z = L.cz; L.stadium = { x, z };
      const n = 30;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, rx = 92, rz = 70; this.buildings.push({ x: x + Math.cos(a) * rx, z: z + Math.sin(a) * rz, rot: Math.atan2(Math.cos(a) * rx, -Math.sin(a) * rz), w: 18.2, d: 18, h: 24, y: -2, style: 9, D: 'east', lit: 0.8, hue: 0.6, shop: 1, crown: 1, seed: i / n }); }
      for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { this.buildings.push({ x: x + i * 108, z: z + k * 84, rot: 0, w: 1.6, d: 1.6, h: 46, y: 0, style: 7, D: 'east', lit: 0, hue: 0, shop: 0, crown: 0, seed: 0 }); this.signs.push({ x: x + i * 107, z: z + k * 83, y: 45, rot: Math.atan2(-k, -i), w: 13, h: 7, kind: 'f', id: 0, c: 7, k: 0 }); }
    }
  }
  heightNear(L, x, z) { let b = 1e9, h = 0; for (const v of L.verts) { const d = (v.ix - x) ** 2 + (v.iz - z) ** 2; if (d < b) { b = d; h = v.h; } } return h; }

  /** Low-detail city continuing beyond the expressway ring. */
  outskirts() {
    const R = this.rng, outer = this.net.loops.find((l) => l.kind === 'outer'), poly = outer.verts;
    for (let i = 0; i < 2600; i++) {
      const a = R.next() * Math.PI * 2, r = R.range(1500, 3000), x = Math.cos(a) * r * 1.02, z = Math.sin(a) * r * 0.94 + 50;
      if (pointInPoly(x, z, poly)) continue;
      const south = z > 1180 && Math.abs(x) < 1500;
      let d = 1e9; for (let k = 0; k < poly.length; k += 3) d = Math.min(d, (poly[k].x - x) ** 2 + (poly[k].z - z) ** 2);
      d = Math.sqrt(d);
      if (d < 52 || (south && z < 2050) || (Math.abs(x) < 900 && z > 1180 && z < 2050)) continue;
      const tall = Math.pow(R.next(), 3), far = smoothstep(60, 500, d);
      this.buildings.push({ x, z, rot: R.pick([0, 0.4, -0.3]), w: R.range(22, 60), d: R.range(22, 50), h: lerp(12, 40, R.next()) + tall * 110 * far + 3, y: -3, style: R.pick([0, 1, 1, 2]), D: 'west', lit: R.range(0.15, 0.45), hue: R.next(), shop: 0, crown: tall > 0.5 ? 0.6 : 0, seed: R.next(), far: 1 });
      if (tall > 0.55) this.beacons.push({ x, y: 16 + tall * 110 * far + 30, z, r: 1 });
    }
  }

  // ------------------------------------------------------ street furniture
  streetFurniture() {
    const R = this.rng, net = this.net, g = {};
    for (const e of net.edges) {
      const T = e.T, run = e.run, gap = T.lampGap, D0 = district((e.A.x + e.B.x) / 2, (e.A.z + e.B.z) / 2);
      const at = (s, d) => { const k = clamp((s - e.ta) / run, 0, 1) * (e.pts.length - 1), i = Math.min(e.pts.length - 2, Math.floor(k)), t = k - i, a = e.pts[i], b = e.pts[i + 1]; const nx = lerp(a.nx, b.nx, t), nz = lerp(a.nz, b.nz, t); return { x: lerp(a.x, b.x, t) + nx * d, z: lerp(a.z, b.z, t) + nz * d, y: net.heightAt(e, s), nx, nz }; };
      const raised = e.elevated || !e.participates;
      if (!e.tunnel) {
        const mid = T.median > 0 && e.type === 'express', n = Math.max(1, Math.round(run / gap));
        for (let i = 0; i < n; i++) {
          const s = e.ta + run * ((i + 0.5) / n);
          const side = mid ? [0] : e.type === 'alley' ? [i % 2 ? 1 : -1] : T.hw > 10 ? [-1, 1] : [i % 2 ? 1 : -1];
          for (const sd of side) {
            const d = mid ? 0 : sd * (e.hw + (raised ? 0.25 : e.type === 'alley' ? 0.5 : 0.8)), p = at(s, d), D = raised ? 'deck' : e.type === 'express' ? 'loop' : D0, c = LAMP[D];
            if (e.type === 'underway' && sd === 0) continue;
            const H = e.type === 'express' ? 11.5 : e.type === 'alley' ? 5.2 : T.hw > 10 ? 9.6 : 8.4, arm = mid ? 3.2 : e.type === 'alley' ? 0.5 : 2.4;
            const lamp = { x: p.x, z: p.z, y: p.y + (raised || mid ? 0 : 0.14), rot: mid ? Math.atan2(p.nz, p.nx) : Math.atan2(-p.nz * sd, -p.nx * sd), h: H, arm, two: mid ? 1 : 0, c, raised, e, flick: R.chance(0.02) ? 1 : 0, D };
            this.lamps.push(lamp);
            if (!raised && !mid && e.type !== 'alley') this.props.push({ type: 'lamp', x: p.x, z: p.z, y: p.y, r: 0.14, m: 130, ref: lamp });
          }
        }
      }
      if (raised || e.tunnel || e.type === 'express' || e.bridge) continue;
      if (D0 === 'neon' && e.type === 'street') for (let s = e.ta + 16; s < e.len - e.tb - 12; s += 31) { // festival lanterns strung across the street
        const n = 9, hue = R.int(0, 2), w = e.hw + T.walk - 0.6; for (let i = 0; i < n; i++) { const u = (i / (n - 1)) * 2 - 1, p = at(s, u * w); this.lanterns.push({ x: p.x, z: p.z, y: p.y + 7.3 + 1.5 * u * u, rot: Math.atan2(p.nz, p.nx), tilt: Math.atan((3 * u) / w), len: (2 * w) / (n - 1), c: [[1, 0.16, 0.05], [1, 0.42, 0.08], [1, 0.1, 0.22]][hue] }); }
      }
      // Pavement clutter: trees, bins, hydrants, bollards, cones, newspaper boxes.
      const green = { core: 0.35, neon: 0.06, heights: 0.75, docks: 0.03, east: 0.5, west: 0.45 }[D0];
      for (let s = e.ta + 6; s < e.len - e.tb - 6; s += R.range(7, 13)) for (const sd of [-1, 1]) {
        if (e.type === 'alley') { if (R.chance(0.25)) { const p = at(s, sd * (e.hw + 0.5)); this.props.push({ type: R.pick(['bin', 'crate', 'bag']), x: p.x, z: p.z, y: p.y + 0.14, r: 0.35, m: 22, rot: R.range(0, 6) }); } continue; }
        const r = R.next();
        if (r < green * 0.62) { const p = at(s, sd * (e.hw + 1.25)); this.trees.push({ x: p.x, z: p.z, y: p.y + 0.1, s: R.range(0.75, 1.15), k: R.next(), street: 1 }); this.props.push({ type: 'tree', x: p.x, z: p.z, y: p.y, r: 0.16, m: 260, ref: this.trees[this.trees.length - 1] }); }
        else if (r < green * 0.62 + 0.2) { const p = at(s, sd * (e.hw + R.range(0.7, 2.6))); const type = D0 === 'docks' ? R.pick(['cone', 'barrel', 'crate']) : R.pick(['bin', 'hydrant', 'box', 'bollard', 'bin', 'sign']); this.props.push({ type, x: p.x, z: p.z, y: p.y + 0.14, r: 0.3, m: type === 'hydrant' ? 70 : type === 'barrel' ? 40 : 18, rot: Math.atan2(-p.nz * sd, -p.nx * sd) }); }
      }
      if ((D0 === 'neon' || D0 === 'core') && R.chance(0.6)) { const p = at(e.len * R.range(0.3, 0.7), R.range(-1, 1) * e.hw * 0.6); this.steam.push({ x: p.x, y: p.y + 0.05, z: p.z }); }
    }
    // Junction lighting: one lamp on each rounded corner, reaching over the crossing.
    for (const n of net.nodes) {
      if (n.joint || !n.poly || n.spokes.length < 3 || n.spokes.every((s) => s.e.elevated || !s.e.participates)) continue;
      const D = district(n.x, n.z), c = LAMP[n.spokes.some((s) => s.e.type === 'express') ? 'loop' : D];
      for (const k of n.corners) {
        if (!k.pts || k.pts.length < 5) continue; const m = k.pts[k.pts.length >> 1], l = Math.hypot(m[0] - n.x, m[1] - n.z) || 1; if (l > 46) continue;
        const ux = (m[0] - n.x) / l, uz = (m[1] - n.z) / l, lamp = { x: m[0] + ux * 0.95, z: m[1] + uz * 0.95, y: n.h + 0.14, rot: Math.atan2(-uz, -ux), h: 10.2, arm: 2.4, two: 0, c, raised: false, e: n.spokes[0].e, flick: 0, D, corner: 1 };
        this.lamps.push(lamp); this.props.push({ type: 'lamp', x: lamp.x, z: lamp.z, y: n.h, r: 0.14, m: 130, ref: lamp });
      }
    }
    // Traffic signals.
    for (const n of net.nodes) {
      if (n.joint || n.spokes.length < 3 || n.spokes.some((s) => s.e.type === 'alley') && n.spokes.length < 4) continue;
      n.signal = true;
      n.spokes.forEach((s, i) => {
        if (s.e.type === 'alley') return;
        const P = s.e.pts, p = s.end ? P[P.length - 1] : P[0], sg = s.end ? -1 : 1;
        // Right-hand kerb for traffic arriving at the junction, facing it.
        const side = -sg, x = p.x + p.nx * side * (s.w + 0.6), z = p.z + p.nz * side * (s.w + 0.6);
        this.signals.push({ x, z, y: n.h + 0.14, rot: Math.atan2(s.dz, s.dx), arm: Math.min(s.w * 0.75, 7), in: Math.atan2(-p.nz * side, -p.nx * side), node: n, group: this.axis(n, s), phase: n.idx * 3.7 });
        s.group = this.axis(n, s);
      });
    }
  }
  axis(n, s) { const a = n.spokes[0]; const d = Math.abs(a.dx * s.dx + a.dz * s.dz); return d > 0.6 ? 0 : 1; }

  deckPillars() {
    const g = {}, net = this.net;
    for (const e of net.edges) {
      if (!(e.elevated || !e.participates)) continue;
      const n = Math.floor(e.run / 33);
      for (let i = 0; i <= n; i++) {
        const s = e.ta + (e.run * (i + 0.5)) / (n + 1), [x, z] = net.polyAt(e, s), h = net.heightAt(e, s), [x1, z1] = net.polyAt(e, s + 2);
        const gr = net.ground(x, z, h - 4, g); const base = gr.kind === 2 ? 0 : gr.y;
        if (h - base < 4.6) continue;
        if (g.node && !e.participates) continue; // keep junctions below clear
        this.pillars.push({ x, z, y: base - 1, h: h - base - 0.4, w: e.hw * 2, rot: Math.atan2(z1 - z, x1 - x), solid: !e.participates });
      }
    }
  }

  landmarks() {
    const R = this.rng;
    // Container stacks and gantry cranes along the dockside.
    // Container yards: whole stacks on open ground, never on a road, a pavement, a building or the water.
    const net = this.net, g = {}, taken = new Set(), clearOf = (x, z) => { for (const b of this.buildings) { const c = Math.cos(b.rot || 0), sn = Math.sin(b.rot || 0), dx = x - b.x, dz = z - b.z, u = dx * c + dz * sn, v = -dx * sn + dz * c; if (Math.abs(u) < b.w / 2 + 1.5 && Math.abs(v) < b.d / 2 + 1.5) return false; } for (const L of net.loops) if (L.kind === 'water' && pointInPoly(x, z, L.verts.map((q) => ({ x: q.x, z: q.z })))) return false; return true; };
    const yard = (x0, x1, z0, z1, skip = () => false) => { for (let i = 0; i < 260; i++) {
      const x = Math.round(R.range(x0, x1) / 14) * 14, z = Math.round(R.range(z0, z1) / 4) * 4, key = x * 10000 + z; if (taken.has(key) || skip(x, z)) continue; let ok = true, y = 1e9;
      for (const [ox, oz] of [[0, 0], [-6.6, -1.7], [6.6, -1.7], [-6.6, 1.7], [6.6, 1.7]]) { net.ground(x + ox, z + oz, 60, g); if (g.kind !== SURF.OFF || !clearOf(x + ox, z + oz)) { ok = false; break; } y = Math.min(y, g.y); }
      if (!ok || y > 40) continue; taken.add(key); const n = 1 + Math.floor(R.next() * R.next() * 4), c = R.next(); for (let k = 0; k < n; k++) this.containers.push({ x, z, y: y + 0.02 + k * 2.6, rot: 0, c: (c + k * 0.37) % 1 }); } };
    yard(-1330, -960, 520, 1120, (x, z) => Math.hypot(x + 1000, z - 1200) < 170); yard(900, 1270, 540, 1080);
    this.cranes = [-560, -330, 60, 330, 560].map((x) => ({ x, z: 1010, rot: 0 }));
    this.tower = { x: -205, z: -735, y: 14, h: 190 }; // broadcast mast on Signal Hill
    this.wheel = { x: 20, z: 1048, y: 0, r: 46 }; // harbour ferris wheel
    this.beacons.push({ x: this.tower.x, y: this.tower.y + this.tower.h, z: this.tower.z, r: 2.2 });
  }
}
/** Shared by traffic logic and the signal shader: 0 green, 1 amber, 2 red. */
export function signalState(t, phase, group) {
  const T = 17, u = (((t + phase) % T) + T) % T, k = group ? (u + T / 2) % T : u;
  return k < 6.2 ? 0 : k < 7.6 ? 1 : 2;
}
