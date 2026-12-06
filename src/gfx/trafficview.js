// Draws all civilian traffic with two instanced meshes per vehicle type (near and far).
import * as THREE from 'three';
import { Soup } from './mesh.js';
import { T, buildCar, buildWheel, WHEELS, mat, pill } from './carbuild.js';
import { FLEET } from './cardesigns.js';
import { makeCarMaterials } from './carmaterial.js';
import { L_REFL, L_SHADOW } from './pipeline.js';

function soupOf(g, tag = null) { const s = new Soup().addGeometry(g); if (g.attributes.aTag && tag === null) { const q = g.index ? g.toNonIndexed() : g; s.a = Array.from(q.attributes.aTag.array); } else if (tag !== null) s.tag(tag); return s; }

/** Coaches and box trucks: hard-edged, so they are assembled rather than lofted. */
function heavy(kind, lod) {
  const s = new Soup(), B = (w, h, d, x, y, z, t, p = 0) => s.addGeometry(p && lod === 0 ? pill(w, h, d, p, 5) : new THREE.BoxGeometry(w, h, d), mat(x, y, z), t), bus = kind === 'bus';
  if (bus) {
    B(11.4, 2.75, 2.5, 0, 1.78, 0, T.PAINT, 16); B(10.6, 0.95, 2.56, 0.1, 2.3, 0, T.GLOSS); B(0.08, 1.35, 2.2, 5.69, 2.15, 0, T.GLOSS); B(0.05, 0.34, 1.7, 5.72, 3.0, 0, T.DRL); B(0.05, 0.8, 2.1, -5.69, 2.4, 0, T.GLOSS); B(11.2, 0.16, 2.54, 0, 1.0, 0, T.ACCENT); B(3.4, 0.28, 1.7, -1, 3.28, 0, T.PLASTIC);
    if (lod === 0) for (let i = -4; i <= 4; i++) B(0.09, 0.95, 2.58, i * 1.15, 2.3, 0, T.PAINT);
  } else {
    B(2.1, 2.2, 2.3, 3.0, 1.75, 0, T.PAINT, 9); B(0.06, 0.85, 2.0, 4.05, 2.25, 0, T.GLOSS); B(1.1, 0.7, 2.33, 3.2, 2.25, 0, T.GLOSS); B(5.85, 2.5, 2.46, -1.15, 2.2, 0, T.ACCENT); B(8, 0.3, 1.1, 0, 0.75, 0, T.PLASTIC); B(0.1, 0.5, 2.2, 4.08, 0.75, 0, T.PLASTIC); B(0.05, 0.4, 1.5, 4.07, 1.3, 0, T.MESH);
  }
  const x = bus ? 5.7 : 4.1; for (const k of [-1, 1]) { B(0.06, 0.2, 0.4, x, 0.85, k * 0.88, T.HEAD); B(0.06, bus ? 0.5 : 0.2, 0.2, -x, bus ? 1.2 : 0.9, k * 1.05, T.TAIL); B(0.07, 0.14, 0.2, -x, bus ? 0.85 : 0.9, k * 0.8, T.BRAKE); }
  const w = buildWheel(WHEELS.ten, 0.5, 0.34, 2); for (const wx of bus ? [3.7, -3.2] : [3.0, -2.2, -3.3]) for (const k of [-1, 1]) { const q = soupOf(w); q.transform(mat(wx, 0.5, k * 1.04, 0, k < 0 ? Math.PI : 0, 0)); s.append(q); }
  return s;
}
function light(type, lod) {
  const D = FLEET[type], c = buildCar(D, lod + 1), s = soupOf(c.body); if (c.glass) s.append(soupOf(c.glass, T.GLOSS).offset(0.004)); const w = buildWheel(WHEELS[D.wheel], D.wheelR, 0.24, lod ? 2 : 1); for (const x of [D.wb / 2, -D.wb / 2]) for (const k of [-1, 1]) { const q = soupOf(w); q.transform(mat(x, D.wheelR, k * (D.stations[5][1] - 0.13), 0, k < 0 ? Math.PI : 0, 0)); s.append(q); } return s;
}

export class TrafficView {
  constructor(scene) { this.group = new THREE.Group(); scene.add(this.group); this.sets = {}; this.m = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YZX'); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.lamp = new THREE.Color(); const m = makeCarMaterials({}); m.body.defines = { INSTANCED: 1 }; this.mat = m.body; this.u = m.u; }
  *prepare(types) {
    for (const t of types) { if (this.sets[t]) continue; const L = [0, 1].map((lod) => { const cap = lod ? 48 : 10, s = t === 'bus' || t === 'truck' ? heavy(t, lod) : light(t, lod), g = s.toGeometry(), mesh = new THREE.InstancedMesh(g, this.mat, cap); mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.layers.enable(L_REFL); mesh.layers.enable(L_SHADOW); const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', a); g.setAttribute('iLamp', b); this.group.add(mesh); return { mesh, a, b, cap, n: 0 }; }); this.sets[t] = L; yield t; }
  }
  update(traffic, cam, stage, alpha = 1) {
    for (const t in this.sets) for (const s of this.sets[t]) s.n = 0;
    if (traffic) for (const c of traffic.cars) {
      const S = this.sets[c.type]; if (!S) continue; const d = Math.hypot(c.px - cam.x, c.pz - cam.z); let s = S[d < 20 ? 0 : 1]; if (s.n >= s.cap) s = S[1]; if (s.n >= s.cap) continue;
      this.e.set(c.roll, -c.heading, (c.mode === 'lane' ? Math.atan(c.grade || 0) : 0) + c.pitch); this.m.compose(this.p.set(c.px, c.py - 0.55 + c.hop, c.pz), this.q.setFromEuler(this.e), this.one); this.m.toArray(s.mesh.instanceMatrix.array, s.n * 16);
      stage.node.probe.at(c.px, c.py - 0.5, c.pz, this.lamp, c.e); s.a.array.set([c.color[0], c.color[1], c.color[2], c.hazard ? 3 : c.brake ? 2 : 1], s.n * 4); s.b.array.set([this.lamp.r * 1.9, this.lamp.g * 1.9, this.lamp.b * 1.9], s.n * 3); s.n++;
      if (d < 170) { const q = stage.decals, y = c.py - 0.55; q.add(q.dark, c.px, y, c.pz, c.fx, c.fz, (c.grade || 0) * c.fx, (c.grade || 0) * c.fz, c.hl + 0.7, c.hw + 0.7, c.hl * 0.97, c.hw * 0.97, 0, 0, 0.85, 0); if (d < 130 && c.mode === 'lane' && stage.night > 0.3) q.add(q.light, c.px + c.fx * (c.hl + 8.5), y, c.pz + c.fz * (c.hl + 8.5), c.fx, c.fz, 0, 0, 8.5, 5, 0, 0, 0.4, 0.37, 0.32, 0); }
      c.spec = c.type === 'bus' || c.type === 'truck' ? BIG : SMALL; stage.glare.car({ ...c, spec: c.spec, gear: 1, frozen: false, damage: null }, cam, null, c.spec.hy, c.spec.ty, (c.mode === 'lane' ? 0.8 : 0.4) * stage.night);
    }
    for (const t in this.sets) for (const s of this.sets[t]) { s.mesh.count = s.n; s.mesh.visible = s.n > 0; if (s.n) { s.mesh.instanceMatrix.needsUpdate = s.a.needsUpdate = s.b.needsUpdate = true; } }
  }
}
const SMALL = { cg: 0.55, hy: 0.66, ty: 0.84 }, BIG = { cg: 0.55, hy: 0.86, ty: 1.15 };
