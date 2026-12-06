// The rendered world: scene, city, car views, effects. Knows nothing about rules or menus.
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, smoothstep } from '../core/math.js';
import { U, TIMES, setTime } from '../gfx/shared.js';
import { Pipeline, L_REFL } from '../gfx/pipeline.js';
import { CityNode } from '../gfx/citynode.js';
import { CarView, RoadDecals, Glare } from '../gfx/carview.js';
import { Particles, Skids, buildRain } from '../gfx/particles.js';
import { CameraRig } from './cameras.js';
import { SURF } from '../world/roadnet.js';

const _c = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Color();
export class Stage {
  constructor(canvas, net, city, quality) {
    this.net = net; this.city = city; this.pipe = new Pipeline(canvas, quality); this.scene = new THREE.Scene(); this.rig = new CameraRig(net); this.node = new CityNode(this.pipe.r, net, city);
    this.decals = new RoadDecals(); this.glare = new Glare(); this.parts = new Particles(); this.skids = new Skids(); this.rain = buildRain(); this.views = new Map(); this.time = 0; this.extra = []; this.night = 1;
  }
  *load() { yield* this.node.steps(); this.scene.add(this.node.group, this.decals.group, this.glare.mesh, this.parts.mesh, this.skids.mesh, this.rain); }
  addCar(v, look) { const w = new CarView(this.scene, v, look); this.views.set(v, w); v.view = w; return w; }
  removeCar(v) { const w = this.views.get(v); if (w) { w.dispose(); this.views.delete(v); } }
  clearCars() { for (const v of [...this.views.keys()]) this.removeCar(v); this.parts.clear(); this.skids.clear(); this.sparkL = null; }
  setWeather(wet, rain) { this.wx = [wet, rain]; this.setTime(this.timeId || 'night'); }
  /** Night, sunset or day; rain turns daylight into overcast. */
  setTime(id) {
    this.timeId = TIMES[id] ? id : 'night'; const t = setTime(this.timeId), [wet, rain] = this.wx || [0.6, 0], f = this.pipe.fx, k = rain * t.day; U.uWet.value = t.day > 0.5 ? wet * 0.55 + rain * 0.45 : wet; U.uRain.value = rain; this.rain.visible = rain > 0.01; U.uFogD.value = lerp(0.00095, 0.0021, rain) * t.dens; this.night = t.emi; f.exposure = t.exp * (1 + k * 0.55); f.vignette = t.vig; f.sat = t.sat - k * 0.12; f.bloom = t.bloom;
    if (k > 0) { U.uSunC.value.multiplyScalar(1 - 0.94 * k); for (const n of ['uAmb', 'uAmbG', 'uAmbCar', 'uAmbGCar']) U[n].value.multiplyScalar(1 - 0.35 * k); const g = (n, r, gg, b) => U[n].value.lerp(_g.setRGB(r, gg, b), k * 0.9); g('uFogCol', 0.40, 0.44, 0.50); g('uZen', 0.24, 0.27, 0.33); g('uGlow', 0.04, 0.04, 0.04); this.night = Math.max(this.night, 0.35 * k); U.uEmi.value = Math.max(U.uEmi.value, 0.3 * k); }
    this.pipe.envInit = 0; this.pipe.farAt?.set(1e9, 0, 0);
  }

  /** Interpolated pose between the last two physics steps. */
  static pose(v, a) {
    const p = v.prev; if (!p) return v; const o = (v.pose ||= {}); for (const k of ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'rx', 'ry', 'rz']) o[k] = p[k] + (v[k] - p[k]) * a; return o;
  }
  static store(v) { const p = (v.prev ||= {}); for (const k of ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'rx', 'ry', 'rz']) p[k] = v[k]; }

  nearestLamps(x, y, z) { const L = this.node.probe.map.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32)); if (!L) return null; let a = null, b = null, da = 1e9, db = 1e9; for (const l of L) { if (Math.abs(l.y - y) > 4) continue; const d = (l.x - x) ** 2 + (l.z - z) ** 2; if (d < da) { b = a; db = da; a = l; da = d; } else if (d < db) { b = l; db = d; } } return a ? (b ? [a, b] : [a]) : null; }

  frame(dt, hero, alpha, world, opts = {}) {
    this.time += dt; U.uTime.value = this.time; const cam = this.rig.cam, P = this.pipe;
    if (hero && !opts.holdCam) { const pose = Stage.pose(hero, alpha); this.rig.update(dt, hero, pose); }
    cam.updateMatrixWorld(); _c.copy(cam.position); cam.getWorldDirection(_f);
    this.node.update(_c, _f, world?.props.flying); this.decals.begin(); this.glare.begin(); if (!opts.noLights) for (let i = 1; i < 4; i++) U.uPLc.value[i].setRGB(0, 0, 0); // sirens and spark flashes relight each frame
    const interior = this.rig.mode === 'bumper' || (this.rig.mode === 'hood' && this.rig.back);
    let n1 = null, n2 = null; for (const [v, w] of this.views) if (v !== hero && w.dist < (w.lod === 0 ? 10.5 : 9)) { if (!n1 || w.dist < n1.dist) { n2 = n1; n1 = w; } else if (!n2 || w.dist < n2.dist) n2 = w; }
    for (const [v, w] of this.views) {
      const pose = Stage.pose(v, alpha), isHero = v === hero; w.update(dt, _c, this.node.probe, { hero: isHero, close: w === n1 || w === n2, lerp: pose, sharp: isHero, night: this.night > 0.3 ? 1 : 0 });
      w.group.visible = !(isHero && interior && !opts.holdCam); const s = v.px, near = w.dist < 70, blink = v.ghost > 0 && v !== hero ? Math.floor(v.ghost * 12) % 2 === 0 : true; if (!blink) w.group.visible = false;
      const save = [v.px, v.pz]; v.px = pose.px; v.pz = pose.pz;
      if (w.dist < 240) this.decals.car(v, { near, beam: !isHero && w.dist < 190 && v.alive && this.night > 0.3 ? 0.55 : 0, glow: w.glow && w.dist < 120 && this.night > 0.1 ? w.glow : null, glowI: 0.3 * this.night, tail: this.night > 0.1 ? 1 : 0 }, near && this.night > 0.5 ? this.nearestLamps(v.px, v.py, v.pz) : null);
      this.glare.car(v, _c, w, 0.64, 0.78, (opts.noLights ? 0.12 : 1) * (0.12 + 0.88 * this.night)); v.px = save[0]; v.pz = save[1];
      if (v.siren) this.siren(v, w);
      if (w.dist < 90) this.carEffects(dt, v, w, isHero);
    }
    for (const q of this.city.steam) if (Math.abs(q.x - _c.x) < 75 && Math.abs(q.z - _c.z) < 75 && Math.random() < dt * 9) this.parts.add(q.x + (Math.random() - 0.5) * 0.5, q.y, q.z + (Math.random() - 0.5) * 0.5, 0.5, 1.5 + Math.random(), 0.25, 2.6, 0.35, 0.95, 0.7, 0.72, 0.78, 0.11, 0);
    for (const f of this.extra) f(dt, _c, _f);
    this.decals.end(); this.glare.end(); this.parts.update(dt, hero); this.skids.update();
    if (hero) this.lights(dt, hero, opts); P.render(this.scene, cam, this.time);
  }

  lights(dt, v, opts) {
    const l = Math.hypot(v.fx, v.fz) || 1, p = v.pose || v, on = v.damage && v.damage.f > 0.8 && v.damage.l > 0.05 && v.damage.rt > 0.05 ? 0.12 : 1;
    U.uHLp.value.set(p.px + v.fx * v.hl * 0.9, p.py + 0.2, p.pz + v.fz * v.hl * 0.9, opts.noLights || this.night < 0.3 ? 0 : on); U.uHLd.value.set(v.fx, v.fy - 0.02, v.fz).normalize(); U.uHLr.value.set(v.rx, v.ry, v.rz);
    const g = v.wheels[0], P = this.pipe; let n = 0, nx = 0, ny = 0, nz = 0, y = 0; for (const w of v.wheels) if (w.contact) { nx += w.nx; ny += w.ny; nz += w.nz; y += w.cy; n++; }
    const R = this.refP ||= { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 }, k = this.rig.cut || Math.abs(R.x - v.px) > 30 ? 1 : 1 - Math.exp(-dt * 10);
    if (n) { const il = 1 / Math.hypot(nx, ny, nz); R.nx += (nx * il - R.nx) * k; R.ny += (ny * il - R.ny) * k; R.nz += (nz * il - R.nz) * k; } const gy = n ? y / n : v.py - v.spec.cg; R.x = v.px; R.z = v.pz; R.y += (gy - R.y) * (k < 1 ? Math.min(1, dt * 22) : 1);
    if (!opts.holdRefl) { P.reflPoint.set(v.px, R.y, v.pz); P.reflNormal.set(R.nx, R.ny, R.nz).normalize(); } P.envPos.set(v.px, v.py + 0.75, v.pz);
    // Brake glow and nitrous flame light the road behind.
    const b = v.brake > 0.1 && v.gear > 0 ? 1 : 0; this.bl = damp(this.bl || 0, b, 20, dt); const bf = v.backfire > 0.45 ? 1 : 0, nh = v.nosHeat, br = this.bl * (0.12 + 0.88 * this.night);
    U.uPL.value[0].set(p.px - v.fx * (v.hl + 0.55), p.py + 0.12, p.pz - v.fz * (v.hl + 0.55), 7 + nh * 6.5); U.uPLc.value[0].setRGB(1.5 * br + 1.15 * nh + 2.2 * bf, 0.03 * br + 2.3 * nh + 0.85 * bf, 0.02 * br + 5.2 * nh + 0.15 * bf);
    if (this.sparkL && this.sparkL.t > 0) { this.sparkL.t = Math.max(0, this.sparkL.t - dt * 4.5); const k = this.sparkL.t; U.uPL.value[3].set(this.sparkL.x, this.sparkL.y + 0.25, this.sparkL.z, 9); U.uPLc.value[3].setRGB(3.6 * k, 1.6 * k, 0.35 * k); } // grinding metal lights the scene
    const f = P.fx, sf = clamp01(v.speed / 78); f.boost = damp(f.boost, nh * 1.25 + Math.pow(sf, 2.6) * 0.45, 7, dt); f.nos = damp(f.nos || 0, nh, nh > (f.nos || 0) ? 11 : 5, dt); f.aberr = damp(f.aberr, nh * 0.032 + this.rig.shake * 0.026, 9, dt); f.drops = U.uRain.value * (this.rig.mode === 'bumper' || this.rig.mode === 'hood' ? 0.8 : 0); f.flash = Math.max(0, f.flash - dt * 1.65);
  }
  siren(v, w) {
    const t = U.uTime.value * 2.6, on = (k) => (((t + k) % 1 + 1) % 1 > 0.5 && ((t + k) * 4 % 1 + 1) % 1 > 0.35 ? 1 : 0), r = on(0), b = on(0.5), H = v.spec.height - v.spec.cg + 0.1;
    for (const [s, k, c] of [[-1, r, [1, 0.04, 0.03]], [1, b, [0.05, 0.2, 1]]]) if (k) this.glare.put(v.px + v.rx * 0.4 * s, v.py + H, v.pz + v.rz * 0.4 * s, 2.2, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6);
    if (w.dist < 60) { const i = 1 + (this.si = ((this.si || 0) + 1) % 3); U.uPL.value[i].set(v.px, v.py + H, v.pz, 26); U.uPLc.value[i].setRGB(r * 3.4 + b * 0.1, (r + b) * 0.15, b * 4.2 + r * 0.1); }
  }

  carEffects(dt, v, w, hero) {
    const P = this.parts, wet = U.uWet.value, D = w.D; v.fxT = (v.fxT || 0) + dt; const tick = v.fxT > 0.018; if (tick) v.fxT = 0;
    const dr = clamp01((Math.abs(v.beta) - 0.13) / 0.42) * smoothstep(6, 15, v.speed) * (v.grounded >= 2 ? 1 : 0); // how hard the car is drifting
    for (let i = 0; i < 4; i++) {
      const q = v.wheels[i]; if (!q.contact) { this.skids.mark(v.id + i, 0, 0, 0, 0, 0, 0, 0); continue; } const k = q.slip, rear = i > 1, sk = Math.max(k, rear ? dr * 0.82 : 0);
      const hx = Math.cos(Math.atan2(v.vz, v.vx)), hz = Math.sin(Math.atan2(v.vz, v.vx)); this.skids.mark(v.id + i, q.cx, q.cy, q.cz, hx, hz, rear && dr > 0.25 ? 0.16 : 0.13, v.speed > 1 ? sk * (1 - 0.42 * wet) : 0);
      if (!tick) continue; const sm = Math.max(k, rear ? dr * 0.95 : 0);
      if (sm > 0.26 && Math.random() < Math.min(1, sm * (rear && dr > 0.2 ? 1.35 : 1))) {
        const tint = q.surface === SURF.OFF ? 0.42 : rear && dr > 0.22 ? 0.88 : 0.8, size = rear && dr > 0.22 ? 1 + dr * (hero ? 0.65 : 0.4) : 1; P.smoke(q.cx, q.cy, q.cz, v.vx, v.vz, sm * (hero ? 1.25 : 0.85) * (1 - 0.32 * wet), tint, size);
        if (hero && rear && dr > 0.35 && Math.random() < dr * 0.7) P.smoke(q.cx - v.fx * 0.35, q.cy + 0.08, q.cz - v.fz * 0.35, v.vx * 0.7, v.vz * 0.7, sm * 1.15 * (1 - 0.35 * wet), 0.9, 1.25 + dr * 0.35);
      }
      if (wet > 0.3 && v.speed > 14 && rear && Math.random() < 0.85) P.spray(q.cx - v.fx * 0.3, q.cy, q.cz - v.fz * 0.3, v.vx, v.vz, clamp01((v.speed - 12) / 40) * (0.5 + wet) * (1 + U.uRain.value));
    }
    const ex = D.exhaust; if (ex) {
      const tip = (e, s, fn) => { const lx = e.x + w.ox - 0.08, ly = e.y + w.oy, lz = e.z * s; fn(v.px + v.fx * lx + v.ux * ly + v.rx * lz, v.py + v.fy * lx + v.uy * ly + v.ry * lz, v.pz + v.fz * lx + v.uz * ly + v.rz * lz); };
      if (v.nosHeat > 0.04) {
        const nh = v.nosHeat, ign = nh > 0.1 && !v._nosIgn; v._nosIgn = nh > 0.08;
        for (const e of ex) for (const s of e.z ? [-1, 1] : [1]) tip(e, s, (x, y, z) => {
          this.glare.put(x - v.fx * 0.06, y, z - v.fz * 0.06, 0.75 + nh * 0.55, 0.55 * nh, 1.5 * nh, 3.4 * nh); P.flame(x, y, z, v.vx - v.fx * 4, v.vy, v.vz - v.fz * 4, 2.8 * nh, 3.6 * nh, 4.8 * nh, 0.16 + 0.05 * nh);
          for (let k = 0; k < 5; k++) { const d = (k * 0.13 + 0.05) * nh * (1 + clamp01(v.speed / 90) * 0.35); P.flame(x - v.fx * d, y, z - v.fz * d, v.vx - v.fx * (6 + k), v.vy, v.vz - v.fz * (6 + k), 0.35 + 0.65 * (k < 2), 1.2 + 1.2 * (k < 2), 4.2 - k * 0.55, 0.15 - k * 0.02 + Math.random() * 0.035); }
          if (ign) P.sparks(x, y, z, -v.fx, -v.fz, v.vx * 0.4, v.vz * 0.4, 4, 0.9);
        });
        if (hero) { const l = Math.hypot(v.fx, v.fz) || 1, fx = v.fx / l, fz = v.fz / l; this.decals.add(this.decals.light, v.px - fx * (v.hl + 1.3), v.py - v.spec.cg, v.pz - fz * (v.hl + 1.3), fx, fz, 0, 0, 2.8 + nh * 1.4, 2.2 + nh * 0.8, 0, 0, 0.12 * nh, 0.48 * nh, 1.15 * nh, 1); } // blue glow on the road
      } else {
        v._nosIgn = false;
        if (v.backfire > 0.5) for (const e of ex) for (const s of e.z ? [-1, 1] : [1]) tip(e, s, (x, y, z) => { P.flame(x, y, z, v.vx - v.fx * 3, v.vy, v.vz - v.fz * 3, 4.5, 1.7, 0.35, 0.19); this.glare.put(x, y, z, 0.6, 2.2, 0.9, 0.2); });
        else if (tick && v.speed < 9 && Math.random() < 0.35) tip(ex[0], 1, (x, y, z) => P.add(x, y, z, v.vx - v.fx * 1.2, 0.25, v.vz - v.fz * 1.2, 1.2, 0.1, 0.5, 0.6, 0.62, 0.66, 0.05, 0));
      }
    }
    if (v.scrape) { P.sparks(v.scrape.x, v.scrape.y, v.scrape.z, 0, 0, v.vx, v.vz, 5, 1.1); v.scrape = null; }
  }
  /** Visual response to simulation events. */
  event(e, hero) {
    const P = this.parts;
    const near = (d) => Math.hypot(e.x - this.rig.cam.position.x, e.z - this.rig.cam.position.z) < d;
    if (e.type === 'wall') { const k = clamp01((e.rel - 0.6) / 8.5), g = clamp01((e.along - 3) / 26), n = Math.round(4 + g * 14 + k * 18); if (near(95)) { P.sparks(e.x, e.y + 0.1, e.z, e.nx, e.nz, e.a.vx, e.a.vz, n, 1.15); if (k > 0.32) P.debris(e.x, e.y, e.z, e.nx * 8, e.nz * 8, Math.round(k * 9)); if (k > 0.2 || g > 0.28) this.sparkL = { x: e.x, y: e.y, z: e.z, t: Math.min(1, 0.35 + k * 0.75 + g * 0.4) }; } if (e.a === hero) this.rig.hit(e.nx, e.nz, k + g * 0.22); }
    else if (e.type === 'car') { const k = clamp01((e.rel - 1) / 10); if (near(95)) { P.sparks(e.x, e.y + 0.12, e.z, e.nx || 0, e.nz || 0, e.a.vx, e.a.vz, Math.round(4 + k * 18), 1.1); if (k > 0.3) P.debris(e.x, e.y, e.z, e.a.vx, e.a.vz, Math.round(k * 10), 0.3, 0.3, 0.32); if (k > 0.25) this.sparkL = { x: e.x, y: e.y, z: e.z, t: Math.min(1, 0.4 + k * 0.7) }; } if (e.a === hero || e.b === hero) this.rig.hit(e.a === hero ? e.nx : -e.nx, e.a === hero ? e.nz : -e.nz, k * 0.95 + 0.08); }
    else if (e.type === 'prop') { P.debris(e.x, e.y, e.z, e.a.vx, e.a.vz, 5, 0.12, 0.12, 0.12); if (e.kind === 'lamp' || e.kind === 'hydrant') P.sparks(e.x, e.y + 0.5, e.z, 0, 0, e.a.vx, e.a.vz, 16, 1.1); if (e.a === hero) this.rig.hit(e.nx, e.nz, e.kind === 'lamp' || e.kind === 'tree' ? 0.55 : 0.16); }
  }
}
