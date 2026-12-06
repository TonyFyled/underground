// Assembles every piece of the static city into one scene graph and keeps the near-field instances fresh.
import * as THREE from 'three';
import { U, makeNoiseTexture } from './shared.js';
import { buildGround, makeGroundMaterial, bakeLamps, LampProbe } from './ground.js';
import { buildBuildings, buildSigns } from './buildings.js';
import { buildStructures } from './structures.js';
import { buildFurniture, buildHalos, buildCones, Field, updateFlying } from './furniture.js';
import { buildSky, buildWater } from './sky.js';
import { L_REFL, L_ENV, L_SHADOW } from './pipeline.js';
import { chunk } from './mesh.js';
import { buildGuideSigns } from './guidesigns.js';

export class CityNode {
  constructor(renderer, net, city, progress = () => {}) { this.net = net; this.city = city; this.r = renderer; this.group = new THREE.Group(); }
  /** Built in steps so a loading screen can breathe between them. */
  *steps() {
    const { net, city, group } = this, on = (m, ...l) => { m.traverse((o) => { for (const k of l) o.layers.enable(k); }); group.add(m); return m; };
    U.uNoise.value = makeNoiseTexture(); yield 'Mixing asphalt';
    bakeLamps(this.r, net, city); this.probe = new LampProbe(net, city); yield 'Lighting the streets';
    this.groundMat = makeGroundMaterial(); this.ground = on(chunk(buildGround(net), this.groundMat), L_ENV); yield 'Laying roads';
    const b = buildBuildings(city); this.bld = b.main; on(b.main, L_REFL, L_ENV, L_SHADOW); yield 'Raising the skyline';
    { const g = new THREE.BufferGeometry(); g.setIndex(b.box.index); g.setAttribute('position', b.box.attributes.position); g.setAttribute('normal', b.box.attributes.normal); // roof clutter as a near field
      this.clutter = new ClutterField(g, b.material, b.clutter, 480); on(this.clutter.mesh, L_SHADOW); }
    on(buildSigns(city), L_REFL, L_ENV, L_SHADOW); yield 'Wiring the neon';
    const st = buildStructures(net, city); on(st.mesh, L_REFL, L_ENV, L_SHADOW); yield 'Pouring concrete';
    const f = buildFurniture(city); this.fields = f.fields; group.add(f.group); for (const k in f.fields) { const m = f.fields[k].mesh; m.layers.enable(L_SHADOW); if (k.startsWith('lamp') || k === 'container' || k === 'signal' || k === 'lantern') { m.layers.enable(L_REFL); if (k.startsWith('lamp') || k === 'lantern') m.layers.enable(L_ENV); } } on(buildGuideSigns(net), L_SHADOW); yield 'Hanging signs and lanterns';
    const hal = city.lamps.flatMap((l) => (l.two ? [1, -1] : [1]).map((s) => [l.x + Math.cos(l.rot) * l.arm * s, l.y + l.h * 0.97, l.z + Math.sin(l.rot) * l.arm * s, ...l.c, 1.7])); for (const l of st.lights) hal.push(l); for (const q of city.beacons) hal.push([q.x, q.y + 0.5, q.z, 1, 0.08, 0.04, 2.0 * q.r, 1]);
    on(buildHalos(hal), L_REFL); this.cones = buildCones(city); on(this.cones.mesh); on(buildSky(), L_REFL, L_ENV); on(buildWater()); yield 'Filling the harbour';
  }
  update(cam, fwd, flying) { for (const k in this.fields) this.fields[k].update(cam, fwd); this.cones.update(cam, fwd); this.clutter.update(cam, fwd); this.bld.userData.update(cam, fwd); if (flying && flying.length) updateFlying(flying); }
}

/** Rooftop boxes reuse the building shader, so they need its three instance attributes. */
class ClutterField {
  constructor(geo, mat, items, range) {
    const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.attributes = { ...geo.attributes }; this.cap = 1600; this.items = items; this.range = range;
    this.at = ['iA', 'iB', 'iC'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.g = g; this.last = new THREE.Vector3(1e9, 0, 0); this.lf = new THREE.Vector3(); this.i0 = 0;
  }
  update(cam, f) {
    if (this.last.distanceToSquared(cam) < 900 && this.lf.dot(f) > 0.93) return; this.last.copy(cam); this.lf.copy(f); let n = 0; const R2 = this.range ** 2;
    for (const b of this.items) { const dx = b.x - cam.x, dz = b.z - cam.z, d2 = dx * dx + dz * dz; if (d2 > R2 || (d2 > 3600 && dx * f.x + dz * f.z < 0)) continue; if (n >= this.cap) break; this.at[0].array.set([b.x, b.y, b.z, b.rot], n * 4); this.at[1].array.set([b.w, b.h, b.d, b.style], n * 4); this.at[2].array.set([b.seed, 0, 0, 0], n * 4); n++; }
    for (const a of this.at) a.needsUpdate = true; this.g.instanceCount = n;
  }
}
