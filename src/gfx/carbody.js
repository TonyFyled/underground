// Procedural car body: a lofted shell (fascias + flanks, hood/deck, glasshouse, roof) which is then cut
// with exact outlines for wheel arches, glass, lights and grilles, and dressed with detail parts.
// Model space: x forward (0 = middle of the wheelbase), y up from the ground, z right.
import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep, makeCurve } from '../core/math.js';
import { Soup, sdPoly } from './mesh.js';

const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
};
/** Catmull-Rom over station rows; the first and last rows are mirrored across the centre line. */
function station(rows, f, col, odd) {
  const n = rows.length, i = clamp(Math.floor(f), 0, n - 2), t = f - i, s = odd ? -1 : 1;
  const g = (k) => (k < 0 ? rows[-k][col] * s : k >= n ? rows[2 * n - 2 - k][col] * s : rows[k][col]);
  return cr(g(i - 1), g(i), g(i + 1), g(i + 2), t);
}

export function buildShell(D, q = 1) {
  const R = D.stations, K = R.length;
  const B = makeCurve(D.bottom), S = makeCurve(D.shoulder), H = makeCurve(D.centre), RE = makeCurve(D.roofEdge), RC = makeCurve(D.roof);
  const pF = makeCurve(D.front), pS = makeCurve(D.side), pR = makeCurve(D.rear);
  const crown = D.crown || 2.4, Wc = D.crownW || 0.82;
  const top = (x, z) => {
    let y = lerp(H(x), S(x), Math.pow(clamp01(Math.abs(z) / Wc), crown));
    if (D.bulge) y += D.bulge(x, Math.abs(z));
    return y;
  };
  // Even spacing along the plan outline.
  const fine = [], cum = [0];
  for (let i = 0; i <= 600; i++) { const f = (i / 600) * (K - 1); fine.push([station(R, f, 0), station(R, f, 1, true), f]); if (i) cum.push(cum[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1])); }
  const total = cum[600], NU = Math.round(D.nu * q) || 130;
  const cols = [];
  for (let i = 0, j = 0; i <= NU; i++) {
    const s = (total * i) / NU; while (j < 599 && cum[j + 1] < s) j++;
    const t = clamp01((s - cum[j]) / (cum[j + 1] - cum[j] || 1));
    cols.push({ s, f: lerp(fine[j][2], fine[j + 1][2], t) });
  }
  const rowsV = [];
  const band = Math.round(26 * q), cap = Math.round(20 * q), gh = Math.round(16 * q), rf = Math.max(3, Math.round(8 * q));
  for (let j = 0; j <= band; j++) rowsV.push(j / band);
  for (let j = 1; j <= cap; j++) rowsV.push(1 + j / cap);
  for (let j = 1; j <= gh; j++) rowsV.push(2 + j / gh);
  for (let j = 1; j <= rf; j++) rowsV.push(3 + j / rf);
  const NV = rowsV.length;

  const evalAt = (f, v, out) => {
    const ox = station(R, f, 0), oz = station(R, f, 1, true);
    const e = 0.02, x0 = station(R, f - e, 0), x1 = station(R, f + e, 0), z0 = station(R, f - e, 1, true), z1 = station(R, f + e, 1, true);
    let tx = x1 - x0, tz = z1 - z0; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const nx = tz, nz = -tx; // outward normal of the outline (front -> side -> rear)
    const wF = smoothstep(0.3, 0.9, nx), wR = smoothstep(0.3, 0.9, -nx), wS = 1 - wF - wR;
    const inset = (t) => wF * pF(t) + wS * pS(t) + wR * pR(t);
    const put = (t) => {
      const i = inset(t); let x = ox - nx * i, z = oz - nz * i;
      return [x, z];
    };
    if (v <= 1) {
      const [sx, sz] = put(1), yT = top(sx, sz), yB = B(ox), y = lerp(yB, yT, v);
      let [x, z] = put(v);
      // Swollen arches around each wheel.
      for (const [wx, amt] of [[D.wb / 2, D.flareF], [-D.wb / 2, D.flareR]]) {
        const r = Math.hypot(x - wx, (y - D.wheelR) * 0.92), k = amt * Math.exp(-(((Math.max(0, r - D.archR)) / (D.flareW || 0.16)) ** 2)) * smoothstep(0.35, 0.8, Math.abs(nz));
        z += Math.sign(oz || 1) * k * smoothstep(1.02, 0.72, v * 1);
      }
      if (D.sculpt) { const d = D.sculpt(x, y, nz, nx); x -= nx * d; z -= nz * d; }
      out[0] = x; out[1] = y; out[2] = z; return out;
    }
    const [sx, sz] = put(1);
    const gx = station(R, f, 2), gz = station(R, f, 3, true), rx = station(R, f, 4), rz = station(R, f, 5, true);
    if (v <= 2) {
      const w = v - 1, x = lerp(sx, gx, w), z = lerp(sz, gz, w);
      let y = top(x, z);
      const edge = D.edge || 0.012; // soft radius where the flank rolls into the hood
      y += edge * (1 - Math.exp(-w * 14)) - edge * 0.2 * w;
      out[0] = x; out[1] = y; out[2] = z; return out;
    }
    // Glasshouse and roof as one spline from the belt line to the roof spine.
    const yG = top(gx, gz) + (D.edge || 0.012) * 0.8, yR = RE(rx);
    let inx = -rx + D.roofX, inz = -rz; const il = Math.hypot(inx, inz) || 1; inx /= il; inz /= il;
    const rail = D.rail || 0.06;
    const p = [
      [gx, yG, gz], [rx, yR, rz], [rx + inx * rail, yR + (RC(rx) - yR) * 0.52, rz + inz * rail],
      [lerp(rx, D.roofX, 0.42), RC(lerp(rx, D.roofX, 0.42)) - 0.01, rz * 0.5], [lerp(rx, D.roofX, 0.62), RC(lerp(rx, D.roofX, 0.62)), 0],
    ];
    if (v <= 3) {
      const t = v - 2, bow = D.bow ?? 0.022;
      const ghost = [p[0][0] * 2 - p[1][0], p[0][1] * 2 - p[1][1], p[0][2] * 2 - p[1][2]];
      let dx = gx - 0, dz = gz; const nl = Math.hypot(nx, nz) || 1; dx = nx / nl; dz = nz / nl;
      const b = bow * 4 * t * (1 - t);
      for (let k = 0; k < 3; k++) out[k] = lerp(lerp(p[0][k], p[1][k], t), cr(ghost[k], p[0][k], p[1][k], p[2][k], t), 0.5);
      out[0] += dx * b; out[2] += dz * b; out[1] += b * 0.35;
      return out;
    }
    const t = (v - 3) * 3, i = Math.min(2, Math.floor(t)), u = t - i;
    const g = (k) => p[clamp(k, 0, 4)];
    const last = [p[4][0], p[4][1], -p[3][2]];
    for (let k = 0; k < 3; k++) out[k] = cr(g(i)[k], g(i + 1)[k], g(i + 2)[k], i === 2 ? last[k] : g(i + 3)[k], u);
    return out;
  };

  const P = new Float32Array((NU + 1) * NV * 3), N = new Float32Array(P.length);
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], d = [0, 0, 0];
  for (let i = 0; i <= NU; i++) for (let j = 0; j < NV; j++) {
    const f = cols[i].f, v = rowsV[j], k = (i * NV + j) * 3;
    evalAt(f, v, a); P[k] = a[0]; P[k + 1] = a[1]; P[k + 2] = i === 0 || i === NU ? 0 : a[2];
    const ef = 0.03, ev = 0.012;
    evalAt(f - ef, v, a); evalAt(f + ef, v, b);
    const v0 = Math.max(0, v - ev), v1 = Math.min(4, v + ev);
    evalAt(f, v0, c); evalAt(f, v1, d);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - c[0], wy = d[1] - c[1], wz = d[2] - c[2];
    let nx = wy * uz - wz * uy, ny = wz * ux - wx * uz, nz = wx * uy - wy * ux;
    if (i === 0 || i === NU) nz = 0;
    let l = Math.hypot(nx, ny, nz); if (l < 1e-9) { nx = 0; ny = 1; nz = 0; l = 1; }
    N[k] = nx / l; N[k + 1] = ny / l; N[k + 2] = nz / l;
  }
  const out = new Soup();
  const put = (i, j) => { const k = (i * NV + j) * 3; out.vert(P[k], P[k + 1], P[k + 2], N[k], N[k + 1], N[k + 2], cols[i].s, rowsV[j], 0); };
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV - 1; j++) {
    put(i, j); put(i, j + 1); put(i + 1, j + 1); put(i, j); put(i + 1, j + 1); put(i + 1, j);
  }
  out.total = total; out.evalAt = evalAt; out.topY = top;
  out.colAt = (s) => { s = clamp(s, 0, total); const i = clamp((s / total) * NU, 0, NU), k = Math.floor(i); return lerp(cols[k].f, cols[Math.min(NU, k + 1)].f, i - k); };
  return out;
}

/** Thin dark ribbon following a level line of f on the surface (door gaps, hood shuts). */
export function seam(soup, f, w, out, lift = 0.0016, tag = 0) {
  const { rim } = soup.split(f);
  for (const r of rim) {
    const [ax, ay, az, bx, by, bz, nx, ny, nz] = r;
    let tx = bx - ax, ty = by - ay, tz = bz - az; const l = Math.hypot(tx, ty, tz); if (l < 1e-5) continue;
    tx /= l; ty /= l; tz /= l;
    const sx = (ny * tz - nz * ty) * w, sy = (nz * tx - nx * tz) * w, sz = (nx * ty - ny * tx) * w;
    const o = [nx * lift, ny * lift, nz * lift], e = 0.0012;
    // Wind so the ribbon faces along the surface normal.
    const A = [ax - sx + o[0] - tx * e, ay - sy + o[1] - ty * e, az - sz + o[2] - tz * e], C = [ax + sx + o[0] - tx * e, ay + sy + o[1] - ty * e, az + sz + o[2] - tz * e];
    const D = [bx + sx + o[0] + tx * e, by + sy + o[1] + ty * e, bz + sz + o[2] + tz * e], F = [bx - sx + o[0] + tx * e, by - sy + o[1] + ty * e, bz - sz + o[2] + tz * e];
    out.quad(A, F, D, C, [nx, ny, nz], tag);
  }
  return out;
}
/** Walls joining a cut edge to the same edge displaced by `dir * depth` (or along -normal). */
export function walls(rim, depth, out, dir = null, tag = 0) {
  for (const [ax, ay, az, bx, by, bz, nx, ny, nz] of rim) {
    const d = dir || [-nx, -ny, -nz];
    const a = [ax, ay, az], b = [bx, by, bz], a2 = [ax + d[0] * depth, ay + d[1] * depth, az + d[2] * depth], b2 = [bx + d[0] * depth, by + d[1] * depth, bz + d[2] * depth];
    out.quad(a, b, b2, a2, null, tag); out.quad(b, a, a2, b2, null, tag);
  }
  return out;
}
export { sdPoly };
