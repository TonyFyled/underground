// Roads, pavements and block interiors in one mesh with one shader; also bakes the street-light maps.
import * as THREE from 'three';
import { GLSL_SURF } from './surfaces.js';
import { GLSL_LIGHT, lightUniforms, pick, U } from './shared.js';
import { clamp, lerp } from '../core/math.js';

const K = { street: 0, avenue: 1, underway: 2, express: 3, deck: 4, alley: 5, junction: 6, walk: 10, curb: 11, lot: 12, grass: 13, plaza: 14, yard: 15 };

class Geo {
  constructor() { this.p = []; this.n = []; this.r = []; this.q = []; this.i = []; }
  v(x, y, z, nx, ny, nz, r, q) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.r.push(...r); this.q.push(...q); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aR', new THREE.Float32BufferAttribute(this.r, 4)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(this.q, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(this.i, 1)); return g;
  }
}

export function buildGround(net) {
  const G = new Geo(), UP = [0, 1, 0];
  for (const e of net.edges) { // road ribbons, five vertices across
    const P = e.pts, T = e.T, code = K[e.type], cols = [-1, -0.5, 0, 0.5, 1];
    const fine = [];
    for (let i = 0; i + 1 < P.length; i++) { const sub = Math.abs(P[i].m - P[i + 1].m) > 0.006 ? 2 : 1; for (let k = 0; k < sub; k++) { const t = k / sub; fine.push({ x: lerp(P[i].x, P[i + 1].x, t), z: lerp(P[i].z, P[i + 1].z, t), nx: lerp(P[i].nx, P[i + 1].nx, t), nz: lerp(P[i].nz, P[i + 1].nz, t), s: lerp(P[i].s, P[i + 1].s, t) }); } }
    fine.push(P[P.length - 1]);
    let prev = null;
    for (const p of fine) {
      const h = net.heightAt(e, p.s), sA = e.A.joint ? 99 : p.s - e.ta, sB = e.B.joint ? 99 : e.len - e.tb - p.s;
      const row = cols.map((c) => G.v(p.x + p.nx * e.hw * c, h, p.z + p.nz * e.hw * c, 0, 1, 0, [c * e.hw, sA, sB, code], [e.hw, T.lanes, T.laneW, T.median]));
      if (prev) for (let k = 0; k < 4; k++) G.quad(prev[k], prev[k + 1], row[k + 1], row[k]);
      prev = row;
    }
  }
  for (const n of net.nodes) {
    if (!n.poly) continue;
    const r = [0, 99, 99, K.junction], q = [20, 0, 0, 0], c = G.v(n.x, n.h, n.z, ...UP, r, q), ring = n.poly.map((p) => G.v(p.x, n.h, p.z, ...UP, r, q));
    for (let i = 0; i < ring.length; i++) G.tri(c, ring[i], ring[(i + 1) % ring.length]);
  }
  for (const L of net.loops) {
    const V = L.verts, n = V.length, q = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const a = V[i], b = V[(i + 1) % n];
      if (a.e.elevated && b.e.elevated) continue;
      const ka = [0, 0, 0, K.walk], kb = [a.w, 0, 0, K.walk], kc = [b.w, 0, 0, K.walk], u = a.s, w = b.s;
      const A = G.v(a.x, a.h + 0.14, a.z, ...UP, ka, q), B = G.v(b.x, b.h + 0.14, b.z, ...UP, ka, q), C = G.v(b.ix, b.h + 0.14, b.iz, ...UP, kc, q), D = G.v(a.ix, a.h + 0.14, a.iz, ...UP, kb, q);
      G.quad(A, B, C, D);
      const m = [-a.nx, 0, -a.nz], k = [0, 0, 0, K.curb];
      const A2 = G.v(a.x, a.h - 0.02, a.z, ...m, k, q), B2 = G.v(b.x, b.h - 0.02, b.z, ...m, k, q), C2 = G.v(b.x, b.h + 0.14, b.z, ...m, k, q), D2 = G.v(a.x, a.h + 0.14, a.z, ...m, k, q);
      G.quad(A2, B2, C2, D2);
    }
    if (L.kind === 'water') continue;
    const code = L.kind === 'park' ? K.grass : L.kind === 'plaza' ? K.plaza : L.cz > 400 || L.cx > 1000 ? K.yard : K.lot;
    if (L.kind === 'outer') { // apron beyond the expressway
      for (let i = 0; i < n; i++) {
        const a = V[i], b = V[(i + 1) % n];
        const sea = (v) => v.z > 1195 && v.x > -800 && v.x < 730;
        if (sea(a) || sea(b)) continue;
        const r = [0, 0, 0, K.yard], o = 620, ha = a.e.elevated ? 0 : a.h, hb = b.e.elevated ? 0 : b.h;
        const A = G.v(a.ix, ha + 0.14, a.iz, ...UP, r, q), B = G.v(b.ix, hb + 0.14, b.iz, ...UP, r, q), C = G.v(b.ix + b.nx * o, -2, b.iz + b.nz * o, ...UP, r, q), D = G.v(a.ix + a.nx * o, -2, a.iz + a.nz * o, ...UP, r, q);
        G.quad(A, B, C, D);
      }
      continue;
    }
    // Block interior: ear-clipped from the building line.
    const pts = V.map((v) => new THREE.Vector2(v.ix, v.iz)), faces = THREE.ShapeUtils.triangulateShape(THREE.ShapeUtils.isClockWise(pts) ? pts : pts, []);
    const ids = V.map((v) => G.v(v.ix, (v.e.elevated ? 0 : v.h) + 0.13, v.iz, ...UP, [0, 0, 0, code], q));
    for (const f of faces) G.tri(ids[f[0]], ids[f[1]], ids[f[2]]);
  }
  // Ground strip underneath raised roads.
  for (const e of net.edges) if (e.elevated && e.participates && !e.bridge) {
    let prev = null; const r = [0, 0, 0, K.yard], q = [0, 0, 0, 0];
    for (const p of e.pts) { const h = net.groundUnder(e, p) + 0.12, w = e.hw + 1, a = G.v(p.x - p.nx * w, h, p.z - p.nz * w, ...UP, r, q), b = G.v(p.x + p.nx * w, h, p.z + p.nz * w, ...UP, r, q); if (prev) G.quad(prev[0], prev[1], b, a); prev = [a, b]; }
  }
  // Face everything upwards regardless of authoring order.
  const p = G.p, I = G.i, N = G.n;
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * N[a] + ny * N[a + 1] + nz * N[a + 2] < 0) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
  }
  return G.build();
}

const VERT = /* glsl */`
attribute vec4 aR, aQ; varying vec3 vP, vN; varying vec4 vR; flat varying vec4 vQ; flat varying float vK; varying vec4 vRef;
uniform mat4 uReflM; uniform vec4 uReflP;
void main(){ vP = position; vN = normal; vR = aR; vQ = aQ; vK = aR.w;
  vec3 q = position; q.y = -(uReflP.x * q.x + uReflP.z * q.z + uReflP.w) / uReflP.y; vRef = uReflM * vec4(q, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vP, vN; varying vec4 vR; flat varying vec4 vQ; flat varying float vK; varying vec4 vRef;
uniform sampler2D uRefl; uniform vec4 uReflP; uniform float uReflOn;
${GLSL_LIGHT}
${GLSL_SURF}
float band(float x, float c, float w, float f){ return 1.0 - smoothstep(w - f, w + f, abs(x - c)); }
float dash(float s, float period, float on, float f){ float q = abs(fract(s / period) - 0.5) * period; return 1.0 - smoothstep(on * 0.5 - f, on * 0.5 + f, q); }
void main(){
  vec3 V = cameraPosition - vP; float L = length(V); V /= L;
  vec3 N = normalize(vN); int k = int(vK + 0.5);
  vec4 n0 = texture2D(uNoise, vP.xz * 0.021), n1 = texture2D(uNoise, vP.xz * 0.113 + 0.3), n2 = texture2D(uNoise, vP.xz * 0.83);
  float grain = mix(0.5, n2.g, smoothstep(45.0, 8.0, L));
  vec3 alb; float film = 0.0, pud = 0.0, rough = 0.9, road = k <= 6 ? 1.0 : 0.0;
  vec3 sf = vec3(0.0, 0.0, 1.0); if (uPass < 0.5 && L < 90.0) { sf = k <= 6 ? surf(vP.xz * 0.42, 0.0) : k == 10 || k == 11 ? surf(vP.xz * 0.36, 3.0) : surf(vP.xz * 0.3, 2.0); sf = mix(sf, vec3(0.0, 0.0, 1.0), smoothstep(45.0, 90.0, L)); }
  if (k <= 6) {
    float d = vR.x, hw = vQ.x, lw = vQ.z, med = vQ.w * 0.5, fx = fwidth(d) * 0.75 + 0.004, fs = fwidth(vR.y) * 0.75 + 0.01;
    alb = vec3(0.043, 0.043, 0.046) * (0.62 + 0.75 * n0.r) * (0.55 + 0.45 * sf.z);
    float patchy = smoothstep(0.60, 0.62, n0.b) * smoothstep(0.50, 0.46, n1.b); alb *= 1.0 - 0.28 * patchy;
    float crack = (1.0 - smoothstep(0.0, 0.009, abs(n1.r - 0.5))) * smoothstep(0.56, 0.68, n0.r) * smoothstep(40.0, 10.0, L); alb *= 1.0 - 0.6 * crack;
    if (k < 6) {
      float ad = abs(d), wear = 0.45 + 0.55 * smoothstep(0.28, 0.5, n1.r + 0.25 * n2.r), lane = (ad - med) / lw, m = 0.0, yel = 0.0;
      float tr = abs(abs(fract(lane) - 0.5) - 0.24); alb *= 1.0 - 0.16 * smoothstep(0.16, 0.02, tr) * step(lane, vQ.y);
      float nearA = min(vR.y, vR.z), open = smoothstep(4.6, 5.0, nearA);
      float per = k >= 3 && k < 5 ? 15.0 : 9.0;
      if (vQ.y > 1.5) for (float i = 1.0; i < 3.5; i += 1.0) if (i < vQ.y) m = max(m, band(ad, med + lw * i, 0.07, fx) * dash(vR.y, per, per * 0.36, fs));
      if (k < 2) yel = max(band(ad, 0.17, 0.06, fx), 0.0);
      if (k == 2 || k == 3 || k == 4) yel = band(ad, med + 0.32, 0.08, fx);
      if (k != 5) m = max(m, band(ad, hw - (k == 3 ? 0.7 : 0.42), 0.07, fx));
      m *= open; yel *= open;
      if (k < 3 && nearA < 20.0) { // crossings and stop lines
        float cw = smoothstep(0.7 - fs, 0.7 + fs, nearA) * (1.0 - smoothstep(3.5 - fs, 3.5 + fs, nearA)) * step(ad, hw - 0.5);
        m = max(m, cw * (1.0 - smoothstep(0.26 - fx, 0.26 + fx, abs(fract(d * 0.95) - 0.5))));
        float inbound = vR.y < vR.z ? -d : d; m = max(m, band(nearA, 4.5, 0.19, fs) * step(med, inbound) * step(ad, hw - 0.4));
      }
      // Lived-in lanes: tyre-polished wheel tracks, an oil line down the middle, and the odd iron cover.
      float lp = fract(lane), paths = smoothstep(0.1, 0.02, abs(abs(lp - 0.5) - 0.25)) * step(lane, vQ.y) * step(0.0, lane), oil = smoothstep(0.1, 0.0, abs(lp - 0.5)) * step(lane, vQ.y) * step(0.0, lane) * smoothstep(0.35, 0.7, n1.b + 0.25 * n2.r);
      alb *= 1.0 - 0.12 * paths - 0.3 * oil;
      vec2 mh = vec2(mod(vR.y + 13.0, 47.0) - 23.5, ad - (med + lw * 0.5)); float md = length(mh);
      if (md < 0.4 && lane < vQ.y) { float grid = step(0.5, fract((mh.x + mh.y) * 9.0)) * step(0.5, fract((mh.x - mh.y) * 9.0)); alb = mix(alb, vec3(0.03, 0.028, 0.026) * (0.7 + 0.6 * grid), smoothstep(0.4, 0.37, md)); alb *= 1.0 - 0.5 * smoothstep(0.02, 0.0, abs(md - 0.36)); m = 0.0; yel = 0.0; }
      alb = mix(alb, vec3(0.40, 0.40, 0.385), m * wear * 0.92); alb = mix(alb, vec3(0.42, 0.25, 0.04), yel * wear * 0.92);
    }
    film = min(1.0, uWet * 1.22); float gutter = k < 6 ? smoothstep(1.6, 0.0, hw - abs(d)) : 0.0;
    pud = smoothstep(0.60 - 0.17 * uWet, 0.72 - 0.1 * uWet, n0.b * 0.7 + n1.r * 0.28 + gutter * 0.22 + 0.06 * uRain) * smoothstep(0.1, 0.45, uWet);
  } else if (k == 10 || k == 11) {
    vec2 q = vP.xz / 0.62, f = abs(fract(q) - 0.5), fw = fwidth(q); float g = smoothstep(0.455 - fw.x, 0.5, max(f.x, f.y)) * smoothstep(30.0, 8.0, L);
    alb = vec3(0.086, 0.083, 0.079) * (0.65 + 0.5 * n0.r) * (0.3 + 0.7 * sf.z) * (1.0 - 0.1 * g);
    float kerb = k == 11 ? 1.0 : smoothstep(0.22, 0.18, vR.x); alb = mix(alb, vec3(0.125, 0.122, 0.115) * (0.7 + 0.4 * n1.r), kerb);
    film = uWet * 0.55; pud = smoothstep(0.70, 0.80, n0.b * 0.8 + n1.r * 0.25) * uWet;
  } else if (k == 13) { alb = mix(vec3(0.012, 0.021, 0.008), vec3(0.030, 0.038, 0.014), n1.r) * (0.6 + 0.6 * grain); }
  else if (k == 14) { vec2 q = vP.xz / 2.4; float c = mod(floor(q.x) + floor(q.y), 2.0); alb = mix(vec3(0.05, 0.048, 0.05), vec3(0.11, 0.10, 0.095), c) * (0.7 + 0.4 * n0.r); film = uWet * 0.8; pud = film * 0.35; }
  else { alb = (k == 15 ? vec3(0.052, 0.047, 0.041) : vec3(0.036, 0.036, 0.039)) * (0.55 + 0.8 * n0.r) * (0.8 + 0.4 * grain); film = uWet * 0.4; }

  if (N.y > 0.5) N = normalize(N + vec3(sf.x, 0.0, -sf.y) * 0.75 * (1.0 - 0.85 * pud));
  vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) + lampLit(vP, N) + headlight(vP, N) * 2.3 + pointLights(vP, N);
  alb *= 1.0 - 0.38 * film; vec3 col = alb * ir;
  if (uPass < 0.5 && N.y > 0.5 && film > 0.01) {
    // Wet film: planar reflection smeared vertically by asphalt roughness, sharp in puddles.
    float nv = max(dot(normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.7)), V), 0.015); float F = 0.035 + 0.965 * pow(max(1.0 - nv, 0.0), 4.2);
    vec2 micro = ((vec2(n2.g, n1.g) - 0.5) * 0.02 + sf.xy * 0.022) * (1.0 - pud) * smoothstep(60.0, 4.0, L);
    if (uRain > 0.0) { vec2 q = vP.xz * 2.2; vec2 id = floor(q); vec2 h = hash22(id); float t = fract(uTime * 1.5 + h.x); float r = length(fract(q) - 0.3 - 0.4 * h); float w = sin((r - t * 0.45) * 60.0) * smoothstep(0.1, 0.0, abs(r - t * 0.45)) * (1.0 - t); micro += (fract(q) - 0.3 - 0.4 * h) * w * 0.07 * smoothstep(25.0, 5.0, L) * uRain; }
    vec2 uv = vRef.xy / vRef.w + micro;
    float err = abs(vP.y + (uReflP.x * vP.x + uReflP.z * vP.z + uReflP.w) / uReflP.y), on = exp(-err * 0.45) * uReflOn;
    float rgh = mix(0.62, 0.06, pud), sp = rgh * 0.085, lod = rgh * 4.2; vec3 r = vec3(0.0);
    float j = hash12(gl_FragCoord.xy) - 0.5;
    for (int i = 0; i < 6; i++) { float o = (float(i) + j - 2.0) / 6.0; float w = 1.0 - abs(o) * 0.8; r += textureLod(uRefl, uv + vec2(0.0, o * sp * (1.0 + 10.0 / (L + 6.0))), lod).rgb * w; }
    r /= 4.5;
    vec3 fall = skyFog(reflect(-V, N)) * 1.2;
    r = mix(fall, r, on);
    float amt = min(1.0, film * mix(0.95, 1.5, pud));
    col = mix(col, r * 1.3, F * amt) + r * (0.06 + 0.12 * pud) * film * (1.0 - 0.8 * uDay);
  }
  col = applyFog(col, vP);
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeGroundMaterial() {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...lightUniforms(), ...pick('uMat', 'uRefl', 'uReflM', 'uReflP', 'uReflOn') } });
}

/** Splat every street lamp into two top-down light maps. */
export function bakeLamps(renderer, net, city) {
  const SIZE = 2048, X0 = -1560, Z0 = -1330, W = 3060, H = 2740;
  U.uLampXf.value.set(X0, Z0, 1 / W, 1 / H);
  const cam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  const mk = (list) => {
    const n = list.length, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new Float32Array(n * 4), c = new Float32Array(n * 3);
    list.forEach((l, i) => { a.set([l.x, l.z, l.r, l.h], i * 4); c.set(l.c, i * 3); });
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 3)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: `attribute vec4 iA; attribute vec3 iC; varying vec2 vQ; varying vec3 vC; varying float vH, vR; void main(){ vR = iA.z; vQ = position.xy * iA.z; vC = iC; vH = iA.w; vec2 p = (iA.xy + vQ - vec2(${X0}.0, ${Z0}.0)) / vec2(${W}.0, ${H}.0); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC; varying float vH, vR; void main(){ float r2 = dot(vQ, vQ), h2 = vH * vH; float k = pow(h2 / (h2 + r2), 1.6); k *= smoothstep(vR, vR * 0.5, sqrt(r2)); gl_FragColor = vec4(vC * k, 0.0); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
    })); m.frustumCulled = false; return m;
  };
  const heights = (edges, nodes) => { // ground elevation goes to alpha
    const p = [], a = [], idx = [];
    const quad = (pts) => { const b = p.length / 3; for (const q of pts) { p.push(q[0], q[1], 0); a.push(q[2] / 40); } for (let i = 1; i + 1 < pts.length; i++) idx.push(b, b + i, b + i + 1); };
    for (const e of edges) for (let i = 0; i + 1 < e.pts.length; i++) { const A = e.pts[i], B = e.pts[i + 1], w = e.hw + (e.participates ? 34 : 4); quad([[A.x - A.nx * w, A.z - A.nz * w, A.h], [A.x + A.nx * w, A.z + A.nz * w, A.h], [B.x + B.nx * w, B.z + B.nz * w, B.h], [B.x - B.nx * w, B.z - B.nz * w, B.h]]); }
    for (const n of nodes) if (n.poly) quad(Array.from({ length: 12 }, (_, i) => [n.x + Math.cos(i / 12 * 6.283) * (n.r + 14), n.z + Math.sin(i / 12 * 6.283) * (n.r + 14), n.h]));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('a', new THREE.Float32BufferAttribute(a, 1)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, vertexShader: `attribute float a; varying float vA; void main(){ vA = a; vec2 p = (position.xy - vec2(${X0}.0, ${Z0}.0)) / vec2(${W}.0, ${H}.0); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`, fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, vA); }' })); m.frustumCulled = false; return m;
  };
  const render = (hm, list) => {
    const hdr = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, depthBuffer: false });
    const s = new THREE.Scene(); hm.renderOrder = 0; s.add(hm); const l = mk(list); l.renderOrder = 1; s.add(l);
    const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(hdr); renderer.clear(); renderer.render(s, cam);
    // Square-root encode into 8 bits.
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { t: { value: hdr.texture } }, depthTest: false, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ vec4 c = texture2D(t, u); gl_FragColor = vec4(sqrt(min(c.rgb, 4.0) * 0.25), c.a); }' })); q.frustumCulled = false;
    const s2 = new THREE.Scene(); s2.add(q); renderer.setRenderTarget(rt); renderer.render(s2, cam); renderer.setRenderTarget(null); hdr.dispose();
    return rt.texture;
  };
  const ground = [], deck = [];
  for (const l of city.lamps) {
    const off = l.two ? 0 : l.arm, x = l.x + Math.cos(l.rot) * off, z = l.z + Math.sin(l.rot) * off, o = { x, z, r: l.two ? 42 : l.corner ? 34 : 31, h: l.h * 0.98, c: l.c.map((v) => v * (l.two ? 1.9 : l.raised ? 1.5 : 1.3)) };
    (l.raised ? deck : ground).push(o);
  }
  for (const e of net.edges) if (e.tunnel) for (let s = e.ta; s < e.len - e.tb; s += 11) { const [x, z] = net.polyAt(e, s); for (const k of [-1, 1]) { const i = Math.round((s / e.len) * (e.pts.length - 1)), p = e.pts[i]; ground.push({ x: x + p.nx * 7 * k, z: z + p.nz * 7 * k, r: 18, h: 5, c: [1.0, 0.78, 0.48] }); } }
  // Shop fronts and neon spill onto the pavement.
  const HUE = SIGN_COLORS;
  for (const s of city.signs) if (s.kind !== 'f') { const c = HUE[s.c], out = s.kind === 'v' ? 0.5 : 3.2, a = s.kind === 'v' ? s.rot - Math.PI / 2 : s.rot, q = s.kind === 'b' ? 0.42 : s.kind === 'v' ? 0.3 : 0.34; if (s.y - 0 < 34) ground.push({ x: s.x + Math.cos(a) * out, z: s.z + Math.sin(a) * out, r: 18, h: s.kind === 'b' ? 8 : 4.4, c: c.map((v) => v * q) }); }
  U.uLampTex.value = render(heights(net.edges.filter((e) => e.participates && !e.elevated), net.nodes), ground);
  U.uDeckTex.value = render(heights(net.edges.filter((e) => e.elevated || !e.participates), []), deck);
}
export const SIGN_COLORS = [[1, 0.12, 0.35], [0.1, 0.85, 1], [1, 0.5, 0.08], [0.25, 1, 0.5], [0.75, 0.25, 1], [1, 0.82, 0.3], [0.2, 0.42, 1], [1, 0.95, 0.88]];

/** CPU copy of the light maps so cars can be lit (and the HUD can react) without reading the GPU. */
export class LampProbe {
  constructor(net, city) {
    this.cell = 8; this.map = new Map();
    for (const l of city.lamps) { const off = l.two ? 0 : l.arm, o = { x: l.x + Math.cos(l.rot) * off, z: l.z + Math.sin(l.rot) * off, y: l.y, h: l.h * 0.98, c: l.c, k: l.two ? 1.9 : l.raised ? 1.5 : 1.3 }; const ix = Math.floor(o.x / 32), iz = Math.floor(o.z / 32); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const key = (ix + a) * 4096 + iz + b; let L = this.map.get(key); if (!L) this.map.set(key, (L = [])); L.push(o); } }
    this.tunnels = net.edges.filter((e) => e.tunnel);
  }
  at(x, y, z, out, edge) {
    let r = 0, g = 0, b = 0;
    if (edge && edge.tunnel) { const k = 0.5 + 0.5 * Math.cos(x * 0.57); r = 1.1 * k; g = 0.86 * k; b = 0.52 * k; }
    const L = this.map.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32));
    if (L) for (const l of L) { if (Math.abs(l.y - y) > 4) continue; const d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 > 900) continue; const h2 = l.h * l.h, k = Math.pow(h2 / (h2 + d2), 1.6) * l.k * clamp((30 - Math.sqrt(d2)) / 14, 0, 1); r += l.c[0] * k; g += l.c[1] * k; b += l.c[2] * k; }
    out.setRGB(r, g, b); return out;
  }
}
