// Race dressing: LED chevron barricades across closed streets, the start gantry, free-roam beacons, ghost car.
import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { L_REFL, L_SHADOW } from './pipeline.js';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const VS = /* glsl */`attribute vec4 aU; varying vec4 vU; varying vec3 vP, vN; void main(){ vU = aU; vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FS = /* glsl */`precision highp float; varying vec4 vU; varying vec3 vP, vN; ${GLSL_LIGHT}
void main(){ vec3 alb = vec3(0.03), em = vec3(0.0); float k = vU.w;
  if (k < 0.5) alb = vec3(0.32, 0.31, 0.29) * (0.6 + 0.4 * texture2D(uNoise, vP.xy * 0.4 + vP.z).r);
  else if (k < 1.5) { float s = vU.z; float x = vU.x * s - uTime * 2.4, y = abs(vU.y - 0.5) * 1.5; float c = fract((x + y) / 1.5); float on = smoothstep(0.0, 0.05, c) * smoothstep(0.52, 0.47, c) * step(0.07, vU.y) * step(vU.y, 0.93); vec2 d = fract(vec2(vU.x, vU.y * 1.2) * 14.0) - 0.5; on *= mix(1.0, smoothstep(0.5, 0.25, length(d)), smoothstep(30.0, 8.0, length(cameraPosition - vP))); em = vec3(1.0, 0.22, 0.02) * on * 4.2; alb = vec3(0.01); }
  else if (k < 2.5) { vec2 q = floor(vU.xy * vec2(1.0, 2.0) * 1.7); em = vec3(0.9, 0.92, 0.95) * mod(q.x + q.y, 2.0) * 1.3 + 0.02; }
  else em = vec3(1.0, 0.62, 0.18) * 3.0;
  vec3 N = normalize(vN); vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) + lampLit(vP, N) + headlight(vP, N) + pointLights(vP, N); gl_FragColor = vec4(applyFog(alb * ir + em, vP), 1.0); }`;

export function buildRaceSet(track, net) {
  const p = [], n = [], u = [], I = [];
  const quad = (a, b, c, d, w, h, s, k) => { const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], m = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.hypot(...m) || 1, o = p.length / 3; for (const v of [a, b, c, d]) { p.push(...v); n.push(m[0] / l, m[1] / l, m[2] / l); } u.push(0, 0, s, k, w, 0, s, k, w, h, s, k, 0, h, s, k); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const box = (x, y, z, ax, az, w, h, d, k) => { const bx = -az, bz = ax, P = (i, j, q) => [x + ax * i * w / 2 + bx * q * d / 2, y + j * h, z + az * i * w / 2 + bz * q * d / 2]; quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), w, h, 1, k); quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), w, h, 1, k); quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), d, h, 1, k); quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), d, h, 1, k); quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), w, d, 1, k); };
  for (const w of track.gateWalls) {
    // Which way does the race leave this junction, seen along the barrier?
    const q = track.project(w.x0 + w.tx * w.len / 2 + w.nx * 8, w.z0 + w.tz * w.len / 2 + w.nz * 8, -1, {}), i = track.wrap(q.i + 7), j = track.wrap(q.i - 1), s = (track.x[i] - track.x[j]) * w.tx + (track.z[i] - track.z[j]) * w.tz, dir = s > 0 ? -1 : 1, y = w.y0 + 1, c = Math.max(1, Math.round(w.len / 2.6)), L = w.len / c;
    for (let k = 0; k < c; k++) { const t = (k + 0.5) * L, x = w.x0 + w.tx * t - w.nx * 0.35, z = w.z0 + w.tz * t - w.nz * 0.35; box(x, y, z, w.tx, w.tz, L * 0.96, 0.75, 0.6, 0); }
    const A = (t, h) => [w.x0 + w.tx * t + w.nx * 0.02 - w.nx * 0.3, y + h, w.z0 + w.tz * t + w.nz * 0.02 - w.nz * 0.3]; quad(A(0, 0.78), A(w.len, 0.78), A(w.len, 1.78), A(0, 1.78), w.len, 1, dir, 1); quad(A(w.len, 0.78), A(0, 0.78), A(0, 1.78), A(w.len, 1.78), w.len, 1, dir, 0);
  }
  for (const s0 of track.loop ? [0] : [10, track.length - 30]) { // gantry and painted line
    const i = track.wrap(Math.round(s0 / track.ds)), tx = track.nz[i], tz = -track.nx[i], nx = track.nx[i], nz = track.nz[i], x = track.x[i], z = track.z[i], y = track.y[i], a = -track.L[i] - 0.6, b = track.R[i] + 0.6, P = (d, h, f = 0) => [x + nx * d + tx * f, y + h, z + nz * d + tz * f];
    quad(P(b, 0.03, -0.7), P(a, 0.03, -0.7), P(a, 0.03, 0.7), P(b, 0.03, 0.7), b - a, 1.4, 1, 2); for (const d of [a, b]) box(...P(d, 0), nx, nz, 0.4, 6.6, 0.4, 0);
    for (const f of [-1, 1]) { const o = f * 0.22, q = f < 0 ? [a, b] : [b, a]; quad(P(q[1], 5.6, o), P(q[0], 5.6, o), P(q[0], 6.6, o), P(q[1], 6.6, o), b - a, 1, 1, 2); quad(P(q[1], 5.42, o), P(q[0], 5.42, o), P(q[0], 5.56, o), P(q[1], 5.56, o), b - a, 1, 1, 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(u, 4)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: lightUniforms(), side: THREE.DoubleSide })); m.frustumCulled = false; m.layers.enable(L_REFL); m.layers.enable(L_SHADOW); return m;
}

/** Light columns that mark places to start a race while cruising. */
export function buildBeacons(list) {
  const g = new THREE.CylinderGeometry(3.4, 3.4, 1, 28, 1, true); g.translate(0, 0.5, 0); const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: lightUniforms(), blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: 'varying float h; varying vec3 c; void main(){ h = position.y; c = instanceColor; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position.x, position.y * 26.0, position.z, 1.0); }', fragmentShader: 'varying float h; varying vec3 c; uniform float uTime; void main(){ float a = pow(1.0 - h, 3.0) * 0.5 + 0.25 * step(0.93, fract(h * 26.0 * 0.6 - uTime * 0.7)) * (1.0 - h); gl_FragColor = vec4(c * a, 0.0); }' }), list.length);
  const M = new THREE.Matrix4(), C = new THREE.Color(); list.forEach((q, i) => { M.makeTranslation(q.x, q.y, q.z); m.setMatrixAt(i, M); m.setColorAt(i, C.setRGB(1, 0.55, 0.12)); }); m.frustumCulled = false; m.renderOrder = 6; return m;
}
/** Hologram of your best run. */
export function ghostMaterial() {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: lightUniforms(), blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: 'varying vec3 n, v; varying float y; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); n = normalize(mat3(modelMatrix) * normal); v = normalize(cameraPosition - w.xyz); y = w.y; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: 'varying vec3 n, v; varying float y; uniform float uTime; void main(){ float f = pow(1.0 - abs(dot(normalize(n), v)), 2.0); float s = 0.75 + 0.25 * step(0.5, fract(y * 22.0 - uTime * 3.0)); gl_FragColor = vec4(vec3(0.15, 0.6, 1.0) * (f * 0.9 + 0.05) * s, 0.0); }' });
}

/** A glowing gate across the road: two light pillars, a scanning banner and a line on the tarmac. */
export function mkGate(r) {
  let t = new THREE.Group(), e = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...lightUniforms(), uCol: { value: new THREE.Color(...r) } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: "varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 q; uniform vec3 uCol; uniform float uTime; void main(){ float h = q.y; float pulse = 0.72 + 0.28 * sin(uTime * 5.0 - h * 14.0); float scan = 0.35 * step(0.88, fract(h * 12.0 - uTime * 1.6)) * (1.0 - h); float a = (pow(1.0 - h, 2.2) * 0.78 + scan) * pulse; gl_FragColor = vec4(uCol * a * 1.45, 0.0); }" }), n = new THREE.CylinderGeometry(0.75, 1.05, 22, 18, 1, true);
  n.translate(0, 11, 0);
  let i = new THREE.Mesh(n, e), s = new THREE.Mesh(n, e);
  i.frustumCulled = s.frustumCulled = false, i.renderOrder = s.renderOrder = 6;
  let a = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...lightUniforms(), uCol: { value: new THREE.Color(...r) } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: "varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 q; uniform vec3 uCol; uniform float uTime; void main(){ float bar = 0.55 + 0.45 * sin((abs(q.x - 0.5) * 14.0) - uTime * 7.0); float edge = smoothstep(0.0, 0.12, q.y) * smoothstep(1.0, 0.88, q.y); gl_FragColor = vec4(uCol * bar * edge * 1.3, 0.0); }" }), o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.1), a);
  o.rotation.y = Math.PI / 2, o.position.y = 6.2, o.frustumCulled = false, o.renderOrder = 6;
  let lg2 = new THREE.PlaneGeometry(1, 1.4);
  lg2.rotateX(-Math.PI / 2), lg2.rotateY(Math.PI / 2);
  let l = new THREE.Mesh(lg2, a);
  l.position.y = 0.08, l.frustumCulled = false, l.renderOrder = 6, t.add(i, s, o, l), t.placeAt = (h, c) => {
    let u = h.wrap(Math.round((c % h.length + h.length) % h.length / h.ds)), f = h.nx[u], d = h.nz[u], p = (h.R[u] - h.L[u]) * 0.5, g = clamp((h.L[u] + h.R[u]) * 0.5, 3.5, 14), m = Math.atan2(-f, d);
    t.position.set(h.x[u] + f * p, h.y[u], h.z[u] + d * p), t.rotation.set(0, -m, 0), i.position.set(0, 0, -g), s.position.set(0, 0, g), o.scale.set(g * 2, 1, 1), l.scale.set(1, 1, g * 2), t.visible = true;
  };
  return t.disposeAll = () => {
    n.dispose(), o.geometry.dispose(), lg2.dispose(), e.dispose(), a.dispose();
  }, t;
}

