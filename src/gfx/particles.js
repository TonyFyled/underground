// Smoke, spray, sparks, debris, nitrous flame, skid marks and rain.
import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { clamp01, lerp } from '../core/math.js';

const CAP = 1600;
export class Particles {
  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.g = g; const A = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('iP', (this.iP = A(4))); g.setAttribute('iC', (this.iC = A(4))); g.setAttribute('iV', (this.iV = A(4)));
    this.s = new Float32Array(CAP * 16); this.n = 0; // x y z vx vy vz life max size grow r g b a type rot
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`attribute vec4 iP, iC, iV; varying vec2 q; varying vec4 c; varying vec3 vP; flat varying float t;
#define SUN_K 0.24
${GLSL_LIGHT}
 void main(){ vec4 v = viewMatrix * vec4(iP.xyz, 1.0); q = position.xy; t = iV.w; c = iC; vP = iP.xyz;
        if (t > 0.5 && t < 1.5) { vec3 d = (viewMatrix * vec4(iV.xyz, 0.0)).xyz; float l = length(d); vec2 u = l > 0.01 ? normalize(d.xy + vec2(1e-4)) : vec2(1.0, 0.0); v.xy += u * position.x * (iP.w * 0.6 + l) + vec2(-u.y, u.x) * position.y * iP.w * 0.2; }
        else { float a = iV.x, s = sin(a), k = cos(a); v.xy += mat2(k, s, -s, k) * position.xy * iP.w; } if (t < 0.5) c.rgb *= min(uAmb * 2.0, vec3(0.5)) + lampAt(vP) * 1.15 + pointLights(vP, vec3(0.0, 1.0, 0.0)) + headlight(vP, normalize(cameraPosition - vP)) * 0.16; else if (t > 2.5) c.rgb *= uAmb + lampAt(vP); gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */`precision mediump float; varying vec2 q; varying vec4 c; varying vec3 vP; flat varying float t; uniform sampler2D uNoise;
        void main(){ float d = length(q); if (d > 1.0) discard; if (t < 0.5) { vec4 n = texture2D(uNoise, q * 0.22 + vP.xz * 0.05); float a = c.a * smoothstep(1.0, 0.15, d + (n.r - 0.5) * 0.9); gl_FragColor = vec4(c.rgb * a, a); }
          else if (t < 1.5) gl_FragColor = vec4(c.rgb * c.a * (1.0 - abs(q.y)) * smoothstep(-1.0, 0.7, q.x) * smoothstep(1.0, 0.8, q.x), 0.0); else if (t < 2.5) { float k = exp(-d * d * 5.0) * c.a; gl_FragColor = vec4(c.rgb * k, 0.0); } else gl_FragColor = vec4(c.rgb, 1.0) * step(d, 0.8); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }
  add(x, y, z, vx, vy, vz, life, size, grow, r, g, b, a, type = 0) { let i; if (this.n < CAP) i = this.n++; else i = Math.floor(Math.random() * CAP); this.s.set([x, y, z, vx, vy, vz, life, life, size, grow, r, g, b, a, type, Math.random() * 6.28], i * 16); }
  smoke(x, y, z, vx, vz, k, tint = 0.75, size = 1) { this.add(x, y + 0.12, z, vx * 0.32 + (Math.random() - 0.5) * 1.5, 0.55 + Math.random() * 0.95, vz * 0.32 + (Math.random() - 0.5) * 1.5, (0.95 + Math.random() * 0.85) * (0.85 + size * 0.35), (0.36 + Math.random() * 0.24) * size, 2.45 * size, tint, tint * 0.99, tint * 0.97, Math.min(0.36, 0.24 * k), 0); }
  spray(x, y, z, vx, vz, k) { this.add(x, y + 0.1, z, vx * 0.55 + (Math.random() - 0.5) * 2, 1.1 + Math.random() * 1.4, vz * 0.55 + (Math.random() - 0.5) * 2, 0.34 + Math.random() * 0.2, 0.16, 1.9, 0.8, 0.86, 0.95, 0.05 * k, 0); }
  sparks(x, y, z, nx, nz, vx, vz, n, hot = 1) { for (let i = 0; i < n; i++) { const sp = 2.5 + Math.random() * 7.5, sz = 0.8 + Math.random() * 0.6; this.add(x + (Math.random() - 0.5) * 0.2, y + Math.random() * 0.32, z + (Math.random() - 0.5) * 0.2, vx * (0.45 + Math.random() * 0.55) + nx * sp + (Math.random() - 0.5) * 5, 1.2 + Math.random() * 5.8, vz * (0.45 + Math.random() * 0.55) + nz * sp + (Math.random() - 0.5) * 5, 0.28 + Math.random() * 0.56, 0.048 * sz, 0, 10.5 * hot, (4.5 + Math.random() * 3.2) * hot, (1.2 + Math.random() * 1.4) * hot, 1, 1); } }
  debris(x, y, z, vx, vz, n, r = 0.2, g = 0.2, b = 0.2) { for (let i = 0; i < n; i++) this.add(x, y + 0.2, z, vx * 0.5 + (Math.random() - 0.5) * 7, 2 + Math.random() * 4, vz * 0.5 + (Math.random() - 0.5) * 7, 0.9 + Math.random() * 0.7, 0.03 + Math.random() * 0.05, 0, r, g, b, 1, 3); }
  flame(x, y, z, vx, vy, vz, r, g, b, s = 0.16) { this.add(x, y, z, vx, vy, vz, 0.07 + Math.random() * 0.05, s, 1.2, r, g, b, 1, 2); }
  update(dt, hero = null) {
    const S = this.s, hx = hero ? hero.vx * 0.8 : 0, hy = hero ? hero.vy * 0.8 : 0, hz = hero ? hero.vz * 0.8 : 0; let n = this.n;
    for (let i = 0; i < n; i++) { const o = i * 16; S[o + 6] -= dt; if (S[o + 6] <= 0) { n--; if (i !== n) S.copyWithin(o, n * 16, n * 16 + 16); i--; continue; }
      const t = S[o + 14]; S[o] += S[o + 3] * dt; S[o + 1] += S[o + 4] * dt; S[o + 2] += S[o + 5] * dt; S[o + 8] += S[o + 9] * dt;
      if (t === 1 || t === 3) { S[o + 4] -= 12 * dt; } else if (t === 0) { const k = Math.exp(-1.6 * dt); S[o + 3] *= k; S[o + 4] *= k; S[o + 5] *= k; } S[o + 15] += dt * 0.6; }
    this.n = n; const P = this.iP.array, C = this.iC.array, V = this.iV.array;
    for (let i = 0; i < n; i++) { const o = i * 16, q = i * 4, t = S[o + 14], u = S[o + 6] / S[o + 7]; P[q] = S[o]; P[q + 1] = S[o + 1]; P[q + 2] = S[o + 2]; P[q + 3] = S[o + 8]; C[q] = S[o + 10]; C[q + 1] = S[o + 11]; C[q + 2] = S[o + 12]; C[q + 3] = S[o + 13] * (t === 0 ? Math.min(1, (1 - u) * 6) * u : Math.min(1, u * 2)); if (t === 1) { V[q] = (S[o + 3] - hx) * 0.013; V[q + 1] = (S[o + 4] - hy) * 0.013; V[q + 2] = (S[o + 5] - hz) * 0.013; } else V[q] = S[o + 15]; V[q + 3] = t; }
    this.g.instanceCount = n; for (const a of [this.iP, this.iC, this.iV]) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); }
  }
  clear() { this.n = 0; }
}

/** Ring buffer of rubber laid on the road. */
export class Skids {
  constructor(cap = 2600) {
    this.cap = cap; this.i = 0; this.last = new Map(); const g = new THREE.BufferGeometry(), idx = new Uint32Array(cap * 6); for (let i = 0; i < cap; i++) idx.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.p = new THREE.BufferAttribute(new Float32Array(cap * 12), 3); this.a = new THREE.BufferAttribute(new Float32Array(cap * 8), 2); this.p.setUsage(THREE.DynamicDrawUsage); this.a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.p); g.setAttribute('a', this.a);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: lightUniforms(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec2 a; varying vec2 v; void main(){ v = a; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: 'precision mediump float; varying vec2 v; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, v.y * smoothstep(0.0, 0.25, 0.5 - abs(v.x))); }' })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 0; this.dirty = false;
  }
  mark(key, x, y, z, dx, dz, w, k) {
    const l = this.last.get(key), nx = -dz * w, nz = dx * w, cur = { x, y, z, nx, nz, k };
    if (k < 0.12) { if (l) this.last.delete(key); return; } if (!l) { this.last.set(key, cur); return; } const d = Math.hypot(x - l.x, z - l.z); if (d < 0.32) return; if (d > 3) { this.last.set(key, cur); return; }
    const o = (this.i++ % this.cap) * 4, P = this.p, A = this.a, h = 0.022; P.setXYZ(o, l.x - l.nx, l.y + h, l.z - l.nz); P.setXYZ(o + 1, l.x + l.nx, l.y + h, l.z + l.nz); P.setXYZ(o + 2, x + nx, y + h, z + nz); P.setXYZ(o + 3, x - nx, y + h, z - nz); A.setXY(o, -0.5, l.k * 0.62); A.setXY(o + 1, 0.5, l.k * 0.62); A.setXY(o + 2, 0.5, k * 0.62); A.setXY(o + 3, -0.5, k * 0.62); this.dirty = true; this.last.set(key, cur);
  }
  update() { if (this.dirty) { this.p.needsUpdate = this.a.needsUpdate = true; this.dirty = false; } }
  clear() { this.p.array.fill(0); this.a.array.fill(0); this.last.clear(); this.dirty = true; }
}

/** Rain volume that wraps around the camera. */
export function buildRain(n = 5000) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) a[i] = Math.random(); g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 3)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...lightUniforms(), uVel: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */`attribute vec3 iR; uniform vec3 uVel; uniform float uRain; varying float k; varying vec2 q; varying vec3 c; ${GLSL_LIGHT.replace('uniform float uTime, uWet, uRain, uFogD,', 'uniform float uTime, uWet, uFogD,')}
      void main(){ vec3 B = vec3(34.0, 17.0, 34.0); vec3 v = vec3(1.2, -14.0 - 3.0 * iR.x, 0.6); vec3 p = iR * B + v * uTime; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition; vec3 d = normalize(v - uVel) ; vec3 e = normalize(cameraPosition - p); vec3 s = normalize(cross(d, e)); float L = length(cameraPosition - p); float len = 0.34 + length(uVel) * 0.012; vec3 w = p + s * position.x * (0.0035 + L * 0.0007) - d * position.y * len; q = position.xy; k = smoothstep(17.0, 9.0, L) * smoothstep(0.6, 2.5, L) * uRain; c = min(uAmb * 2.5, vec3(0.45)) + lampAt(p) * 0.9 + headlight(p, e) * 0.05; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: 'precision mediump float; varying float k; varying vec2 q; varying vec3 c; void main(){ gl_FragColor = vec4(c * k * (1.0 - abs(q.x)) * q.y * 0.5, 0.0); }' })); m.frustumCulled = false; m.renderOrder = 9; m.visible = false; return m;
}
