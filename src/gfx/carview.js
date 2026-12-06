// Visual side of a simulated vehicle: level of detail, wheels, lamps, damage, plus the shared instanced
// layers that sit on the road under every car (contact shadows, lamp shadows, headlight pools, underglow).
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, makeCurve, smoothstep } from '../core/math.js';
import { buildCar, buildWheel, WHEELS } from './carbuild.js';
import { makeCarMaterials, FINISH, makePlateTexture } from './carmaterial.js';
import { designOf } from './cardesigns.js';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { L_REFL, L_SHADOW } from './pipeline.js';

const cache = new Map();
export function carGeometry(id, lod, kit = null) {
  const k = keyOf(id, lod, kit);
  if (!cache.has(k)) cache.set(k, buildCar(designOf(id), lod, kit || {}));
  return cache.get(k);
}
const keyOf = (id, lod, kit) => `${id}:${lod}:${kit ? JSON.stringify(kit) : ''}`;
export const hasGeometry = (id, lod, kit = null) => cache.has(keyOf(id, lod, kit));
const wheelCache = new Map();
export function wheelGeometry(id, style, lod) {
  const D = designOf(id), k = `${D.wheelR}:${style || D.wheel}:${lod}`;
  if (!wheelCache.has(k)) wheelCache.set(k, buildWheel(WHEELS[style || D.wheel], D.wheelR, D.wheelR > 0.37 ? 0.3 : 0.265, lod));
  return wheelCache.get(k);
}

export class CarView {
  constructor(scene, car, look = {}) {
    this.car = car; this.id = look.model || car.spec.id; this.D = designOf(this.id); this.scene = scene; this.look = look;
    this.group = new THREE.Group(); this.body = new THREE.Group(); this.group.add(this.body); scene.add(this.group);
    this.plate = makePlateTexture(look.plate || 'MC ' + (1000 + Math.floor(Math.random() * 8999)));
    this.m = makeCarMaterials({ deform: look.deform !== false, plate: this.plate }); this.setLook(look);
    this.meshes = [0, 1, 2].map(() => null); this.refl = null; this.wheels = []; this.lod = -1; this.kit = look.kit || null; this.hits = 0; this.headOn = 1; this.roll = 0; this.pitch = 0; this.heave = 0; this.lamp = new THREE.Color(); this.ind = 0;
    const s = car.spec; this.ox = car.cgToFront - this.D.wb / 2; this.oy = -s.cg;
    { const x = this.D.stations[0][2] - 0.06; car.hoodCam = [x + this.ox, makeCurve(this.D.centre)(x) + 0.17 + this.oy]; }
  }
  setLook(l) {
    { const D = this.D; this.m.u.uArch.value.set(D.wb / 2, 0.9, D.wheelR, D.archR || D.wheelR * 1.13); } // wheel-well shading and tyre detail
    const u = this.m.u; u.uPaint.value.set(l.color || '#8a1620'); u.uAccent.value.set(l.accent || '#111111'); u.uFinish.value.set(...FINISH[l.finish || 'gloss']);
    const r = new THREE.Color(l.rim || '#8d9095'); u.uRim.value.set(r.r, r.g, r.b, l.rim && r.r < 0.1 ? 0.3 : 0.22); this.glow = l.glow ? new THREE.Color(l.glow) : null; this.look = { ...this.look, ...l }; this.seed = Math.random();
  }
  ensure(lod) {
    if (!this.meshes[lod]) {
      const g = carGeometry(this.id, lod, lod < 2 ? this.kit : null), o = new THREE.Group(), b = new THREE.Mesh(g.body, this.m.body); b.frustumCulled = false; o.add(b);
      if (g.glass) { const q = new THREE.Mesh(g.glass, this.m.glass); q.frustumCulled = false; q.renderOrder = 3; o.add(q); }
      o.position.set(this.ox, this.oy, 0); o.visible = false; this.body.add(o); this.meshes[lod] = o;
      if (lod === (this.look.hero ? 1 : 2) && !this.refl) { this.refl = new THREE.Mesh(g.body, this.m.body); this.refl.frustumCulled = false; this.refl.layers.set(L_REFL); this.refl.layers.enable(L_SHADOW); this.refl.position.set(this.ox, this.oy, 0); this.body.add(this.refl); }
    }
    return this.meshes[lod];
  }
  setLod(lod) {
    if (lod === this.lod) return; this.ensure(lod); this.meshes.forEach((m, i) => m && (m.visible = i === lod));
    if (lod < 2) this.ensure(this.look.hero ? 1 : 2);
    for (const w of this.wheels) this.group.remove(w); this.wheels.length = 0; const g = wheelGeometry(this.id, this.look.wheel, lod);
    for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(g, this.m.body); w.frustumCulled = false; w.matrixAutoUpdate = false; w.layers.enable(L_SHADOW); this.group.add(w); this.wheels.push(w); }
    this.lod = lod;
  }
  dispose() { this.scene.remove(this.group); this.m.body.dispose(); this.m.glass.dispose(); this.plate.dispose(); }

  /** Map accumulated damage to crumple points, scratches and dead lamps. */
  syncDamage() {
    const d = this.car.damage; if (!d) return; const u = this.m.u, h = d.hits || [];
    u.uDmg.value.set(d.f, d.r, d.l, d.rt);
    if (h.length !== this.hits || d.stamp !== this.stamp) {
      this.hits = h.length; this.stamp = d.stamp; const L = this.car.hl, W = this.car.hw, top = h.slice(-6); u.uHits.value = top.length;
      for (let i = 0; i < 6; i++) { const q = top[i]; if (!q) { u.uHit.value[i].set(0, 0, 0, 0); continue; } u.uHit.value[i].set(q.f * L - this.ox, 0.58, q.r * W, clamp(q.amt, 0, 0.85)); const l = Math.hypot(q.f, q.r) || 1; u.uHitN.value[i].set((-q.f / l) * 1, -0.15, (-q.r / l) * 1); }
    }
    u.uBroken.value.set(d.f > 0.45 && d.l > 0.05 ? 1 : d.f > 0.8 ? 1 : 0, d.f > 0.45 && d.rt > 0.05 ? 1 : 0, d.r > 0.45 && d.l > 0.05 ? 1 : 0, d.r > 0.45 && d.rt > 0.05 ? 1 : d.r > 0.85 ? 1 : 0);
  }

  update(dt, cam, probe, opts = {}) {
    const c = this.car, dx = c.px - cam.x, dy = c.py - cam.y, dz = c.pz - cam.z, dist = Math.hypot(dx, dy, dz); this.dist = dist;
    this.setLod(opts.hero || (opts.close && hasGeometry(this.id, 0, this.kit)) ? 0 : dist < (this.lod === 1 ? 46 : 40) ? 1 : 2);
    const p = opts.lerp || c; this.group.position.set(p.px, p.py, p.pz); this.group.quaternion.set(p.qx, p.qy, p.qz, p.qw);
    // The shell leans a little more than the physics does; it reads as weight.
    this.roll = damp(this.roll, clamp(-c.gLat * 0.016, -0.035, 0.035), 9, dt); this.pitch = damp(this.pitch, clamp(c.gLong * 0.011, -0.022, 0.02), 9, dt); this.body.rotation.set(this.roll, 0, this.pitch);
    const hy = c.spec.wheelR - c.spec.cg + c.Ls;
    for (let i = 0; i < 4; i++) {
      const w = c.wheels[i], m = this.wheels[i].matrix, left = w.lz < 0, a = left ? w.angle : -w.angle, st = -w.steer + (left ? Math.PI : 0), cs = Math.cos(st), sn = Math.sin(st), ca = Math.cos(a), sa = Math.sin(a), camb = (left ? 1 : -1) * 0.02;
      m.set(cs * ca, -cs * sa, sn, w.lx, sa, ca, camb, hy - w.len, -sn * ca, sn * sa, cs, w.lz * 0.985, 0, 0, 0, 1); this.wheels[i].matrixWorldNeedsUpdate = true;
    }
    probe.at(c.px, c.py - 0.5, c.pz, this.lamp, c.edge); const u = this.m.u; u.uCarLamp.value.copy(this.lamp).multiplyScalar(1.9);
    const night = opts.night ?? 1; u.uLights.value.set(this.headOn * night, night, damp(u.uLights.value.z, c.brake > 0.08 && c.gear > 0 && !c.frozen || c.frozen || c.handbrake > 0 ? 1 : 0, 26, dt), c.gear < 0 ? 1 : 0);
    u.uDirt.value = 0.12 + 0.3 * (c.wet || 0); u.uSiren.value = c.siren ? 1 : 0;
    u.uFade.value = opts.sharp || dist < 70 ? 0.04 : 1; this.syncDamage();
  }
}

/** Everything projected onto the asphalt by cars, in two instanced draws. */
export class RoadDecals {
  constructor(cap = 160) {
    const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); return g; };
    const make = (frag, blend, order) => {
      const g = quad(), at = {}; for (const n of ['iP', 'iX', 'iE', 'iC']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); at[n] = a; }
      const m = new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, blending: THREE.CustomBlending, ...blend, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        vertexShader: /* glsl */`attribute vec4 iP, iX, iE, iC; varying vec2 vQ; flat varying vec4 vE, vC; varying vec3 vP; void main(){ vec3 f = vec3(iP.w, 0.0, iX.w); f.y = iX.x; vec3 n = normalize(vec3(-iX.y, 1.0, -iX.z)); vec3 fx = normalize(vec3(iP.w, 0.0, iX.w)); fx = normalize(fx - n * dot(fx, n)); vec3 r = cross(fx, n); vec2 q = position.xz * iE.xy; vQ = q; vE = iE; vC = iC; vP = iP.xyz + fx * q.x + r * q.y + n * 0.035; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
        fragmentShader: `precision highp float; varying vec2 vQ; flat varying vec4 vE, vC; varying vec3 vP; ${GLSL_LIGHT}\n${frag}` });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = order; return { mesh, g, at, n: 0, cap };
    };
    this.dark = make(/* glsl */`float sdB(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
      void main(){ vec2 off = vC.xy, h = vec2(vE.z, vE.w); float l2 = dot(off, off); float t = l2 > 0.001 ? clamp(dot(vQ, off) / l2, 0.0, 1.0) : 0.0; float d = sdB(vQ - off * t, h - 0.25) - 0.25; float a = vC.z * smoothstep(0.10 + t * 0.7, -0.30 - t * 0.35, d); gl_FragColor = vec4(vec3(0.0), a * exp(-length(cameraPosition - vP) * 0.006)); }`, { blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor }, 1);
    this.light = make(/* glsl */`void main(){ float L = length(cameraPosition - vP); vec3 c; float k = vC.w;
      if (k < 0.5) { float x = (vQ.x + vE.x) / (2.0 * vE.x); float z = vQ.y; float w = 0.7 + x * 4.6; float q = (abs(z) - 0.55 - x) / w; float a = exp(-q * q * 2.2) * smoothstep(0.0, 0.10, x) * pow(clamp(1.0 - x, 0.0, 1.0), 1.35); c = vC.rgb * a * (0.10 + 0.35 * texture2D(uNoise, vP.xz * 0.4).r); }
      else if (k < 1.5) { float d = length(vQ / vE.xy); c = vC.rgb * pow(max(0.0, 1.0 - d), 2.0); }
      else { vec2 d = abs(vQ) - vE.zw; float s = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); c = vC.rgb * exp(-max(0.0, s + 0.12) * 2.3) * smoothstep(0.0, 0.4, vE.x - abs(vQ.x)) * smoothstep(0.0, 0.4, vE.y - abs(vQ.y)); }
      gl_FragColor = vec4(c * exp(-L * uFogD * 1.4), 0.0); }`, { blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }, 2);
    this.group = new THREE.Group(); this.group.add(this.dark.mesh, this.light.mesh); this.light.mesh.layers.enable(0);
  }
  begin() { this.dark.n = this.light.n = 0; }
  add(L, x, y, z, fx, fz, sx, sz, ex, ez, hx, hz, a, b, c, d) { if (L.n >= L.cap) return; const i = L.n++ * 4; L.at.iP.array.set([x, y, z, fx], i); L.at.iX.array.set([0, sx, sz, fz], i); L.at.iE.array.set([ex, ez, hx, hz], i); L.at.iC.array.set([a, b, c, d], i); }
  /** slope: ground gradient dh/dx, dh/dz under the car. */
  car(v, opts, lamps) {
    let gy = 0, n = 0, sx = 0, sz = 0; for (const w of v.wheels) if (w.contact) { gy += w.cy; sx += -w.nx / w.ny; sz += -w.nz / w.ny; n++; }
    if (!n) { gy = v.py - v.spec.cg - Math.min(1, v.airTime * 2); n = 1; } gy /= n; sx /= n; sz /= n; const l = Math.hypot(v.fx, v.fz) || 1, fx = v.fx / l, fz = v.fz / l, lift = clamp01(1 - v.airTime * 1.2);
    this.add(this.dark, v.px, gy, v.pz, fx, fz, sx, sz, v.hl + 0.7, v.hw + 0.7, v.hl * 0.97, v.hw * 0.98, 0, 0, 0.9 * lift, 0);
    if (opts.near && lamps) for (const q of lamps) { // shadow thrown by the closest street lamps
      const dx = v.px - q.x, dz = v.pz - q.z, d = Math.hypot(dx, dz); if (d > 24) continue; const k = 1.15 / (q.h - 1.15), ox = dx * k, oz = dz * k, lx = ox * fx + oz * fz, lz = -ox * fz + oz * fx, e = Math.hypot(lx, lz);
      this.add(this.dark, v.px, gy, v.pz, fx, fz, sx, sz, v.hl + e + 1, v.hw + e + 1, v.hl * 0.9, v.hw * 0.92, lx, lz, 0.5 * smoothstep(24, 8, d) * lift, 0);
    }
    if (opts.beam) this.add(this.light, v.px + fx * (v.hl + 9.5), gy + (sx * fx + sz * fz) * (v.hl + 9.5), v.pz + fz * (v.hl + 9.5), fx, fz, sx, sz, 9.5, 5.5, 0, 0, opts.beam * 1.0, opts.beam * 0.94, opts.beam * 0.82, 0);
    const br = v.brake > 0.1 && v.gear > 0 ? 1 : 0.22; if (opts.tail !== 0) this.add(this.light, v.px - fx * (v.hl + 0.9), gy, v.pz - fz * (v.hl + 0.9), fx, fz, sx, sz, 1.9, 1.7, 0, 0, 0.16 * br, 0.005 * br, 0.003 * br, 1);
    if (opts.glow) { const p = opts.glowI ?? 1; this.add(this.light, v.px, gy, v.pz, fx, fz, sx, sz, v.hl + 1.6, v.hw + 1.6, v.hl * 0.86, v.hw * 0.86, opts.glow.r * p, opts.glow.g * p, opts.glow.b * p, 2); }
  }
  end() { for (const L of [this.dark, this.light]) { L.g.instanceCount = L.n; for (const k in L.at) { L.at[k].needsUpdate = true; L.at[k].clearUpdateRanges(); L.at[k].addUpdateRange(0, L.n * 4); } } }
}

/** Camera-facing glare for head, tail and siren lamps: keeps distant traffic readable. */
export class Glare {
  constructor(cap = 420) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.a.setUsage(THREE.DynamicDrawUsage); this.c.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.a); g.setAttribute('iC', this.c);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec4 iA; attribute vec3 iC; varying vec2 q; varying vec3 c; uniform float uFogD; void main(){ vec4 v = viewMatrix * vec4(iA.xyz, 1.0); float L = length(v.xyz); v.xy += position.xy * iA.w * (0.55 + L * 0.012); v.z += 0.3; q = position.xy; c = iC * exp(-L * uFogD) * mix(0.12, 1.0, smoothstep(7.0, 42.0, L)); gl_Position = projectionMatrix * v; }',
      fragmentShader: 'precision mediump float; varying vec2 q; varying vec3 c; void main(){ float d = length(q); float k = exp(-d * d * 14.0) * 1.2 + 0.22 * exp(-d * 5.0) + 0.10 * exp(-abs(q.y) * 34.0) * exp(-abs(q.x) * 3.0); gl_FragColor = vec4(c * k * smoothstep(1.0, 0.6, d), 0.0); }' })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; this.mesh.layers.enable(L_REFL); this.g = g; this.n = 0; this.cap = cap;
  }
  begin() { this.n = 0; }
  put(x, y, z, r, R, G, B) { if (this.n >= this.cap) return; this.a.array.set([x, y, z, r], this.n * 4); this.c.array.set([R, G, B], this.n * 3); this.n++; }
  car(v, cam, _view, headY = 0.64, tailY = 0.78, on = 1) {
    const dx = cam.x - v.px, dz = cam.z - v.pz, d = Math.hypot(dx, dz) || 1, f = (dx * v.fx + dz * v.fz) / d, base = v.py - v.spec.cg, w = v.hw * 0.7, dm = v.damage || {};
    if (f > 0.1) { const k = on * f ** 2 * (0.9 + 1.8 * smoothstep(0.95, 1, f)); for (const s of [-1, 1]) if (!((s < 0 ? dm.l : dm.rt) > 0.05 && dm.f > 0.45)) this.put(v.px + v.fx * v.hl * 0.96 + v.rx * w * s, base + headY, v.pz + v.fz * v.hl * 0.96 + v.rz * w * s, 0.9, 1.0 * k, 0.95 * k, 0.84 * k); }
    else if (f < -0.1) { const k = -f * ((v.brake > 0.1 && v.gear > 0) || v.frozen ? 1.15 : 0.32); const t = v.hw * 0.56; for (const s of [-1, 1]) this.put(v.px - v.fx * v.hl * 0.98 + v.rx * t * s, base + tailY, v.pz - v.fz * v.hl * 0.98 + v.rz * t * s, 0.55, 1.0 * k, 0.03 * k, 0.012 * k); }
  }
  end() { this.g.instanceCount = this.n; this.a.needsUpdate = this.c.needsUpdate = true; }
}
