// Overhead expressway signs. Destinations are read from the road graph, so they tell the truth.
import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms } from './shared.js';
import { L_REFL } from './pipeline.js';

export function buildGuideSigns(net) {
  const boards = [], names = []; const tile = (t) => { let i = names.indexOf(t); if (i < 0) { i = names.length; names.push(t); } return i; };
  /** Follow the road past joints to the next real junction and name what branches off there. */
  const exit = (e, dir) => { let n = dir > 0 ? e.B : e.A, d = 0, from = e; for (let k = 0; k < 4 && n.joint; k++) { const o = n.out.find((q) => q.e !== from); if (!o) break; from = o.e; d += from.len; n = o.end ? from.A : from.B; } const o = n.out.find((q) => q.e.name && q.e.name !== e.name && q.e.name !== 'Alley'); return o ? { name: o.e.name, d } : null; };
  for (const e of net.edges) {
    if (!['express', 'deck'].includes(e.type) || e.run < 220 || e.tunnel) continue; const n = Math.max(1, Math.round(e.run / 520));
    for (let i = 0; i < n; i++) for (const dir of [1, -1]) {
      const s = e.ta + (e.run * (i + (dir > 0 ? 0.62 : 0.38))) / n, x = exit(e, dir); if (!x) continue; const rem = (dir > 0 ? e.len - s : s) + x.d, [px, pz] = net.polyAt(e, s), [qx, qz] = net.polyAt(e, s + 2), l = Math.hypot(qx - px, qz - pz) || 1, tx = ((qx - px) / l) * dir, tz = ((qz - pz) / l) * dir, off = (e.hw + e.T.median / 2) / 2;
      boards.push({ x: px - tz * off, z: pz + tx * off, y: net.heightAt(e, s), tx, tz, w: 8.4, h: 2.6, t: tile(`${x.name}|${rem < 160 ? 'Exit' : Math.round(rem / 100) * 100 + ' m'}`), span: e.hw - 0.6 });
    }
  }
  const W = 1024, H = 256, cols = 2, rows = Math.ceil(names.length / cols), c = document.createElement('canvas'); c.width = W * cols; c.height = Math.min(4096, H * rows); const g = c.getContext('2d');
  names.forEach((t, i) => { const [a, b] = t.split('|'), x = (i % cols) * W, y = Math.floor(i / cols) * H; g.fillStyle = '#0c6a50'; g.fillRect(x, y, W, H); g.strokeStyle = '#f2f0e4'; g.lineWidth = 11; g.beginPath(); g.roundRect(x + 14, y + 14, W - 28, H - 28, 28); g.stroke(); g.fillStyle = '#f4f2e8'; g.textBaseline = 'middle'; g.font = '900 104px Overpass, "Helvetica Neue", sans-serif'; g.fillText(a, x + 56, y + 108, 720); g.font = '600 56px Overpass, sans-serif'; g.fillText(b, x + 60, y + 196); g.save(); g.translate(x + W - 130, y + H / 2); g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, -78); g.lineTo(56, -14); g.lineTo(20, -14); g.lineTo(20, 72); g.lineTo(-20, 72); g.lineTo(-20, -14); g.lineTo(-56, -14); g.closePath(); g.fill(); g.restore(); });
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8; tex.colorSpace = THREE.NoColorSpace; const p = [], n = [], u = [], I = [];
  const quad = (a, b, d, e, nn, uv) => { const o = p.length / 3; p.push(...a, ...b, ...d, ...e); for (let i = 0; i < 4; i++) n.push(...nn); u.push(...uv); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const b of boards) {
    const r = [-b.tz, b.tx], P = (k, y, f = 0) => [b.x + r[0] * k + b.tx * f, b.y + y, b.z + r[1] * k + b.tz * f], N = [-b.tx, 0, -b.tz], x = b.t % cols, y = Math.floor(b.t / cols), U0 = x / cols, U1 = (x + 1) / cols, V1 = 1 - (y * H) / c.height, V0 = 1 - ((y + 1) * H) / c.height, w = b.w / 2, q = [-1, -1, -1, -1, -1, -1, -1, -1];
    quad(P(-w, 6.4), P(w, 6.4), P(w, 6.4 + b.h), P(-w, 6.4 + b.h), N, [U0, V0, U1, V0, U1, V1, U0, V1]); quad(P(w, 6.4, 0.12), P(-w, 6.4, 0.12), P(-w, 6.4 + b.h, 0.12), P(w, 6.4 + b.h, 0.12), [b.tx, 0, b.tz], q);
    const S = b.span; for (const f of [0.3, 0.7]) { quad(P(-S, 7.0, f), P(S, 7.0, f), P(S, 7.22, f), P(-S, 7.22, f), N, q); quad(P(S, 7.0, f), P(-S, 7.0, f), P(-S, 7.22, f), P(S, 7.22, f), [b.tx, 0, b.tz], q); quad(P(-S, 8.5, f), P(S, 8.5, f), P(S, 8.7, f), P(-S, 8.7, f), N, q); } for (const k of [-S, S]) { quad(P(k - 0.16, 0, 0.4), P(k + 0.16, 0, 0.4), P(k + 0.16, 8.8, 0.4), P(k - 0.16, 8.8, 0.4), N, q); quad(P(k + 0.16, 0, 0.5), P(k - 0.16, 0, 0.5), P(k - 0.16, 8.8, 0.5), P(k + 0.16, 8.8, 0.5), [b.tx, 0, b.tz], q); }
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); G.setIndex(I);
  const m = new THREE.Mesh(G, new THREE.ShaderMaterial({ uniforms: { ...lightUniforms(), uMap: { value: tex } }, vertexShader: 'varying vec3 vP, vN; varying vec2 vUv; void main(){ vP = position; vN = normal; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: `precision highp float; varying vec3 vP, vN; varying vec2 vUv; uniform sampler2D uMap; ${GLSL_LIGHT}\nvoid main(){ vec3 c; vec3 N = normalize(vN); vec3 ir = uAmb + lampAt(vP) * 0.6 + headlight(vP, N) * 3.0; if (vUv.x >= 0.0) { vec3 t = texture2D(uMap, vUv).rgb; t *= t; c = t * (0.62 + ir); } else c = vec3(0.05) * ir; gl_FragColor = vec4(applyFog(c, vP), 1.0); }` })); m.frustumCulled = false; m.layers.enable(L_REFL); return m;
}
