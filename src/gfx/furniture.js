// Repeated street objects: lamps, trees, signals, bins, hydrants, containers, light halos and cones.
// Each type keeps a full list in a grid and uploads only the instances near the camera.
import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { Soup } from './mesh.js';
import { mat, pill } from './carbuild.js';

const VERT = /* glsl */`
attribute vec3 aCol; attribute float aEm; attribute vec4 iD; varying vec3 vP, vN, vC; varying float vE; varying vec4 vD; varying vec3 vL;
void main(){ vec4 w = instanceMatrix * vec4(position, 1.0);
  #ifdef SWAY
  w.xz += vec2(sin(uTimeV * 1.1 + w.x * 0.3), cos(uTimeV * 0.9 + w.z * 0.3)) * 0.02 * max(0.0, position.y - 2.0);
  #endif
  vP = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); vC = aCol; vE = aEm; vD = iD; vL = position; gl_Position = projectionMatrix * viewMatrix * w; }`.replace('uTimeV', 'uTime').replace('uTimeV', 'uTime').replace('void main', 'uniform float uTime;\nvoid main');
const FRAG = /* glsl */`precision highp float; varying vec3 vP, vN, vC, vL; varying float vE; varying vec4 vD; ${GLSL_LIGHT}
int sig(float ph, float g){ float T = 17.0, u = mod(uTime + ph, T), k = g > 0.5 ? mod(u + T * 0.5, T) : u; return k < 6.2 ? 0 : k < 7.6 ? 1 : 2; }
#ifdef LEAF
uniform sampler2D uLeaf;
#endif
void main(){
  #ifdef LEAF
  vec4 lf = vec4(1.0); if (vE > 0.5) { lf = texture2D(uLeaf, vC.xy); if (lf.a < 0.3 + 0.15 * fract(vD.y * 7.0)) discard; }
  #endif
  if (uPass > 1.5) { gl_FragColor = vec4(1.0); return; } vec3 N = normalize(vN); vec3 alb = vC; vec3 em = vec3(0.0);
  #ifdef LEAF
  if (vE > 0.5) { vec3 tint = vD.x > 0.5 ? vec3(0.30, 0.125, 0.16) : mix(vec3(0.030, 0.062, 0.017), vec3(0.062, 0.072, 0.016), fract(vD.y * 13.0)); alb = tint * lf.r * 1.35 * vC.z; em = tint * lf.r * uSunC * 0.22 * vC.z * max(0.0, dot(normalize(vP - cameraPosition), uSunD)); }
  #endif
  #ifdef SIGNAL
  if (vE > 0.5) { int s = sig(vD.x, vD.y); int me = int(vE + 0.5); vec3 c = me == 1 ? vec3(1.0, 0.06, 0.03) : me == 2 ? vec3(1.0, 0.5, 0.04) : vec3(0.08, 1.0, 0.5); float on = (me == 1 && s == 2) || (me == 2 && s == 1) || (me == 3 && s == 0) ? 1.0 : 0.02; em = c * on * 9.0; alb = vec3(0.01); }
  #elif !defined(LEAF)
  em = vD.rgb * vE * uEmi;
  #endif
  #ifdef CONTAINER
  alb = vD.rgb * (0.75 + 0.35 * step(0.5, fract((vL.x + vL.z) * 3.4))); 
  #endif
  vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) + lampLit(vP, N) * 1.1 + headlight(vP, N) + pointLights(vP, N);
  gl_FragColor = vec4(applyFog(alb * ir + em, vP), 1.0); }`;

/** A sprig of leaves with soft alpha, drawn once. */
function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); let sd = 7; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 150; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 98, l = 13 + R() * 11, v = Math.round(120 + (i / 150) * 110 + R() * 25); g.save(); g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.rotate(a + (R() - 0.5) * 2); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.62, l, 0); g.quadraticCurveTo(0, l * 0.62, -l, 0); g.fill(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}
const material = (defs = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: lightUniforms(), defines: defs });

/** Colour + emission per part, merged into one geometry. */
class Kit {
  constructor() { this.s = new Soup(); this.c = []; this.e = []; }
  add(g, m, col, em = 0) { const n0 = this.s.count; this.s.addGeometry(g, m); for (let i = n0; i < this.s.count; i++) { this.c.push(...col); this.e.push(em); } return this; }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.s.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.s.n, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aEm', new THREE.Float32BufferAttribute(this.e, 1)); return g; }
}

/** Distance-culled instancing over a static list; `dynamic` items (knocked over) refresh every frame. */
export class Field {
  constructor(geo, mtl, items, range, matrixOf, dataOf = null, cap = 4096) {
    this.items = items; this.range = range; this.matrixOf = matrixOf; this.cell = 64; this.map = new Map(); this.cap = Math.min(cap, items.length) || 1;
    items.forEach((it, i) => { const k = this.key(Math.floor(it.x / 64), Math.floor(it.z / 64)); let l = this.map.get(k); if (!l) this.map.set(k, (l = [])); l.push(i); });
    this.mats = new Float32Array(items.length * 16); this.data = new Float32Array(items.length * 4); const m = new THREE.Matrix4();
    items.forEach((it, i) => { matrixOf(it, m); this.mats.set(m.elements, i * 16); if (dataOf) this.data.set(dataOf(it), i * 4); });
    this.mesh = new THREE.InstancedMesh(geo, mtl, this.cap); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.iD = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4); this.iD.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iD', this.iD); this.mesh.count = 0; this.slot = new Int32Array(items.length).fill(-1); this.last = new THREE.Vector3(1e9, 0, 0); this.lastF = new THREE.Vector3();
  }
  key(a, b) { return (a + 2048) * 4096 + b + 2048; }
  update(cam, fwd, force = false) {
    if (!force && this.last.distanceToSquared(cam) < 64 && this.lastF.dot(fwd) > 0.965) return;
    this.last.copy(cam); this.lastF.copy(fwd); const R = this.range, c0 = Math.floor((cam.x - R) / 64), c1 = Math.floor((cam.x + R) / 64), d0 = Math.floor((cam.z - R) / 64), d1 = Math.floor((cam.z + R) / 64); let n = 0; const out = this.mesh.instanceMatrix.array, dt = this.iD.array; this.slot.fill(-1);
    for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) {
      const cx = a * 64 + 32 - cam.x, cz = b * 64 + 32 - cam.z, d2 = cx * cx + cz * cz; if (d2 > (R + 46) ** 2) continue; if (d2 > 9000 && cx * fwd.x + cz * fwd.z < -0.25 * Math.sqrt(d2)) continue;
      const l = this.map.get(this.key(a, b)); if (!l) continue;
      for (const i of l) { if (n >= this.cap) break; for (let k = 0; k < 16; k++) out[n * 16 + k] = this.mats[i * 16 + k]; for (let k = 0; k < 4; k++) dt[n * 4 + k] = this.data[i * 4 + k]; this.slot[i] = n++; }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.iD.needsUpdate = true;
  }
  /** Overwrite one instance (props flying through the air). */
  poke(i, m) { this.mats.set(m.elements, i * 16); const s = this.slot[i]; if (s >= 0) { this.mesh.instanceMatrix.array.set(m.elements, s * 16); this.mesh.instanceMatrix.needsUpdate = true; } }
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), ax = new THREE.Vector3(), q2 = new THREE.Quaternion();
const place = (o, m, sy = 1, sxz = sy) => m.compose(tmpP.set(o.x, o.y, o.z), tmpQ.setFromEuler(tmpE.set(0, -(o.rot || 0), 0)), tmpS.set(sxz, sy, sxz));

export function buildFurniture(city) {
  const group = new THREE.Group(), fields = {}, B = THREE.BoxGeometry, C = THREE.CylinderGeometry, steel = [0.05, 0.052, 0.056];
  const reg = (name, f) => { fields[name] = f; group.add(f.mesh); return f; };
  // Lamps: arm points along +x.
  const lampGeo = (arm, two) => { const k = new Kit(); k.add(new C(0.055, 0.1, 1, 7), mat(0, 0.5, 0), steel); k.add(new B(0.26, 0.02, 0.26), mat(0, 0.01, 0), steel); for (const s of two ? [1, -1] : [1]) { k.add(new B(arm, 0.011, 0.07), mat((arm / 2) * s, 0.99, 0, 0, 0, 0), steel); k.add(new B(0.8, 0.014, 0.28), mat(arm * s, 0.992, 0), steel); k.add(new B(0.66, 0.006, 0.2), mat(arm * s, 0.9835, 0), [0, 0, 0], 26); } return k.build(); };
  const lm = material(), types = { std: city.lamps.filter((l) => !l.two && l.arm > 1), two: city.lamps.filter((l) => l.two), alley: city.lamps.filter((l) => l.arm <= 1) };
  for (const t in types) reg('lamp_' + t, new Field(lampGeo(t === 'two' ? 3.2 : t === 'alley' ? 0.5 : 2.4, t === 'two'), lm, types[t], 290, (l, m) => place(l, m, l.h, 1), (l) => [...l.c, 0], 900));
  // Trees.
  { // Leafy branches on cards, lit as one rounded crown. One tree in six is a cherry in blossom.
    const k = new Kit(), bark = [0.04, 0.03, 0.021]; k.add(new C(0.075, 0.15, 3.0, 7), mat(0, 1.5, 0), bark); for (let i = 0; i < 5; i++) { const a = i * 1.257, h = 2.6 + (i % 3) * 0.35; k.add(new C(0.025, 0.06, 1.9, 5), new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.55, h + 0.65, Math.sin(a) * 0.55).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75))), bark); }
    const s = k.s, R = (i, n) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5; return v - Math.floor(v); };
    for (let i = 0; i < 54; i++) {
      const u = R(i, 1) * 2 - 1, a = i * 2.39996, r = Math.sqrt(1 - u * u), rad = 0.62 + 0.4 * R(i, 2), n = new THREE.Vector3(Math.cos(a) * r, u, Math.sin(a) * r), c = new THREE.Vector3(n.x * 1.55 * rad, 4.35 + n.y * 1.35 * rad, n.z * 1.55 * rad), z = 0.62 + 0.3 * R(i, 3), up = new THREE.Vector3(R(i, 4) - 0.5, 1, R(i, 5) - 0.5).normalize(), face = n.clone().add(new THREE.Vector3(R(i, 6) - 0.5, R(i, 7) - 0.5, R(i, 8) - 0.5).multiplyScalar(1.5)).normalize(), x = up.clone().cross(face).normalize(), y = face.clone().cross(x), sh = 0.45 + 0.55 * rad * (0.6 + 0.4 * n.y);
      for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const v = c.clone().addScaledVector(x, p * z).addScaledVector(y, q * z), m = v.clone().sub(new THREE.Vector3(0, 4, 0)).normalize(); s.p.push(v.x, v.y, v.z); s.n.push(m.x, m.y, m.z); k.c.push(p * 0.5 + 0.5, q * 0.5 + 0.5, sh); k.e.push(1); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(s.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(s.n, 3)); geo.setAttribute('aCol', new THREE.Float32BufferAttribute(k.c, 3)); geo.setAttribute('aEm', new THREE.Float32BufferAttribute(k.e, 1));
    const mt = material({ LEAF: 1, SWAY: 1 }); mt.uniforms.uLeaf = { value: leafTexture() }; mt.side = THREE.DoubleSide;
    reg('tree', new Field(geo, mt, city.trees, 230, (t, m) => { t.rot = t.k * 6.28; place(t, m, t.s); }, (t) => [t.k > 0.83 ? 1 : 0, t.k, 0, 0], 700)); }
  // Signals.
  { const k = new Kit(); k.add(new C(0.07, 0.1, 6, 7), mat(0, 3, 0), steel); k.add(new B(6.4, 0.1, 0.1), mat(-3.2, 5.9, 0), steel); for (const [x, y] of [[-6.1, 5.9], [-0.28, 3.4]]) { k.add(new B(0.3, 1.0, 0.3), mat(x, y, 0), [0.012, 0.012, 0.012]); [1, 2, 3].forEach((s, i) => { k.add(new C(0.11, 0.11, 0.04, 10), mat(x, y + 0.3 - i * 0.3, 0.16, Math.PI / 2), [0, 0, 0], s); }); }
    // arm runs along -x (towards the road centre); lamps face +z.
    reg('signal', new Field(k.build(), material({ SIGNAL: 1 }), city.signals, 260, (s, m) => { s.k = 1; const a = s.in, right = { x: -Math.cos(a), z: -Math.sin(a) }, f = { x: Math.cos(s.rot), z: Math.sin(s.rot) }; m.set(right.x, 0, f.x, s.x, 0, 1, 0, s.y, right.z, 0, f.z, s.z, 0, 0, 0, 1); }, (s) => [s.phase, s.group, 0, 0], 120)); }
  // Breakables.
  const P = { bin: new Kit().add(new C(0.27, 0.24, 0.95, 10), mat(0, 0.48, 0), [0.035, 0.06, 0.045]).add(new C(0.3, 0.3, 0.06, 10), mat(0, 0.97, 0), [0.02, 0.02, 0.02]), hydrant: new Kit().add(new C(0.13, 0.16, 0.62, 8), mat(0, 0.31, 0), [0.32, 0.02, 0.015]).add(new THREE.SphereGeometry(0.14, 8, 6), mat(0, 0.64, 0), [0.32, 0.02, 0.015]).add(new C(0.06, 0.06, 0.44, 6), mat(0, 0.44, 0, Math.PI / 2), [0.3, 0.3, 0.3]), box: new Kit().add(new B(0.5, 1.15, 0.5), mat(0, 0.58, 0), [0.04, 0.06, 0.16]).add(new B(0.02, 0.4, 0.4), mat(0.26, 0.85, 0), [0.1, 0.1, 0.1], 0.25), bollard: new Kit().add(new C(0.09, 0.1, 0.95, 8), mat(0, 0.48, 0), [0.08, 0.08, 0.085]).add(new C(0.095, 0.095, 0.09, 8), mat(0, 0.8, 0), [0.5, 0.45, 0.1], 0.2), cone: new Kit().add(new C(0.05, 0.2, 0.7, 10), mat(0, 0.36, 0), [0.55, 0.1, 0.01]).add(new C(0.115, 0.15, 0.14, 10), mat(0, 0.42, 0), [0.6, 0.6, 0.6]).add(new B(0.46, 0.03, 0.46), mat(0, 0.015, 0), [0.03, 0.03, 0.03]), barrel: new Kit().add(new C(0.29, 0.29, 0.88, 12), mat(0, 0.44, 0), [0.03, 0.07, 0.14]).add(new C(0.3, 0.3, 0.04, 12), mat(0, 0.3, 0), [0.1, 0.1, 0.1]).add(new C(0.3, 0.3, 0.04, 12), mat(0, 0.6, 0), [0.1, 0.1, 0.1]), crate: new Kit().add(new B(0.75, 0.62, 0.75), mat(0, 0.31, 0), [0.13, 0.085, 0.045]), bag: new Kit().add(pill(0.6, 0.5, 0.5, 2.4, 4), mat(0, 0.24, 0), [0.012, 0.012, 0.014]), sign: new Kit().add(new C(0.035, 0.035, 2.5, 6), mat(0, 1.25, 0), [0.1, 0.1, 0.1]).add(new B(0.03, 0.6, 0.6), mat(0.04, 2.3, 0, Math.PI / 4), [0.5, 0.36, 0.03], 0.08) };
  const pm = material();
  for (const t in P) { const items = city.props.filter((p) => p.type === t); if (!items.length) continue; const f = reg('prop_' + t, new Field(P[t].build(), pm, items, 130, (p, m) => place(p, m), () => [1, 0.9, 0.7, 0], 260)); items.forEach((p, i) => { p.field = f; p.idx = i; }); }
  for (const p of city.props) if (p.ref) { for (const n in fields) { const i = fields[n].items.indexOf(p.ref); if (i >= 0) { p.field = fields[n]; p.idx = i; break; } } }
  // Lantern strings.
  { const g = new THREE.SphereGeometry(0.27, 7, 5); g.scale(1, 0.86, 1); const k = new Kit().add(g, mat(0, -0.36, 0), [0.1, 0.03, 0.02], 1.9).add(new B(1, 0.018, 0.018), mat(0.5, 0, 0), [0.01, 0.01, 0.01]).add(new C(0.1, 0.1, 0.05, 6), mat(0, -0.1, 0), [0.02, 0.02, 0.02]);
    reg('lantern', new Field(k.build(), material(), city.lanterns, 210, (l, m) => m.compose(tmpP.set(l.x, l.y, l.z), tmpQ.setFromEuler(tmpE.set(0, -l.rot, l.tilt, 'YXZ')), tmpS.set(1, 1, 1)).multiply(new THREE.Matrix4().makeScale(1, 1, 1)), (l) => [...l.c, 0], 700)); }
  // Containers.
  reg('container', new Field(new Kit().add(new B(12.2, 2.55, 2.44), mat(0, 1.28, 0), [0.1, 0.1, 0.1]).build(), material({ CONTAINER: 1 }), city.containers, 520, (c, m) => place(c, m), (c) => { const k = Math.floor(c.c * 6); return [[0.16, 0.035, 0.02, 0], [0.025, 0.06, 0.12, 0], [0.13, 0.085, 0.02, 0], [0.03, 0.085, 0.055, 0], [0.12, 0.12, 0.115, 0], [0.14, 0.05, 0.015, 0]][k]; }, 600));
  return { group, fields };
}

/** Put flying props where the simulation says they are. */
export function updateFlying(list) {
  for (const p of list) if (p.field) { const it = p.field.items[p.idx], h = it.h || 1; place({ ...it, x: it.x + p.ox, y: it.y + p.oy, z: it.z + p.oz }, tmpM, it.h ? it.h : it.s || 1, it.h ? 1 : it.s || 1); ax.set(p.axx, 0, p.axz); q2.setFromAxisAngle(ax, Math.min(p.ang, it.h ? 1.5 : 99)); const e = tmpM.elements, px = e[12], py = e[13], pz = e[14]; e[12] = e[13] = e[14] = 0; tmpM.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(q2)); tmpM.elements[12] = px; tmpM.elements[13] = py; tmpM.elements[14] = pz; p.field.poke(p.idx, tmpM); }
}
export function restoreProp(p) { if (p.field) { p.field.matrixOf(p.field.items[p.idx], tmpM); p.field.poke(p.idx, tmpM); } }

/** Soft glows at every light source, with a minimum on-screen size so distant lamps stay visible. */
export function buildHalos(list) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const n = list.length, A = new Float32Array(n * 4), C2 = new Float32Array(n * 4);
  list.forEach((l, i) => { A.set([l[0], l[1], l[2], l[6]], i * 4); C2.set([l[3], l[4], l[5], l[7] || 0], i * 4); }); g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C2, 4)); g.instanceCount = n;
  const m = new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */`attribute vec4 iA, iC; varying vec2 vQ; varying vec3 vC; uniform float uTime, uFogD, uEmi; void main(){ vec4 c = viewMatrix * vec4(iA.xyz, 1.0); float L = length(c.xyz); float r = iA.w * (0.6 + L * 0.006); c.xy += position.xy * r; c.z += 0.6; float blink = iC.w > 0.5 ? step(0.5, fract(uTime * 0.6 + iA.x * 0.01)) : 1.0; float fog = exp(-L * uFogD * 0.9); vC = iC.rgb * blink * fog * uEmi * mix(0.25, 1.0, smoothstep(15.0, 90.0, L)) * smoothstep(2200.0, 700.0, L); vQ = position.xy; gl_Position = projectionMatrix * c; }`,
    fragmentShader: /* glsl */`precision mediump float; varying vec2 vQ; varying vec3 vC; void main(){ float d = length(vQ); float k = exp(-d * d * 7.0) + 0.16 * exp(-d * 4.0); gl_FragColor = vec4(vC * k * smoothstep(1.0, 0.7, d) * 0.85, 0.0); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
}
/** Cones of lit mist under the lamps. */
export function buildCones(city) {
  const g = new THREE.CylinderGeometry(0.12, 1, 1, 14, 1, true); g.translate(0, -0.5, 0); const m = new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */`attribute vec4 iD; varying vec3 vP, vN, vC; varying float vH; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); vH = -position.y; vC = iD.rgb; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`precision highp float; varying vec3 vP, vN, vC; varying float vH; uniform float uRain, uFogD, uEmi; void main(){ vec3 V = cameraPosition - vP; float L = length(V); float e = abs(dot(normalize(vN), V / L)); float a = pow(e, 2.6) * pow(max(0.0, 1.0 - vH), 1.7) * smoothstep(3.0, 14.0, L) * smoothstep(110.0, 50.0, L); gl_FragColor = vec4(vC * a * (0.085 + 0.12 * uRain) * uEmi * uEmi, 0.0); }` });
  const items = city.lamps.filter((l) => l.arm > 1).flatMap((l) => (l.two ? [1, -1] : [1]).map((s) => ({ x: l.x + Math.cos(l.rot) * l.arm * s, z: l.z + Math.sin(l.rot) * l.arm * s, y: l.y + l.h * 0.98, h: l.h, c: l.c })));
  const f = new Field(g, m, items, 105, (o, M) => M.compose(tmpP.set(o.x, o.y, o.z), tmpQ.identity(), tmpS.set(o.h * 0.52, o.h * 0.96, o.h * 0.52)), (o) => [...o.c, 0], 160); f.mesh.renderOrder = 6; return f;
}
