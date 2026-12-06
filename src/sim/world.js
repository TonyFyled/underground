// Simulation container: steps vehicles, resolves contacts, tracks slipstream / drift / nitro economy
// and publishes gameplay events. Has no knowledge of rendering and runs headless in tests.
import { clamp, clamp01, damp, smoothstep, SpatialHash } from '../core/math.js';
import { collideWalls, collideCars, PropField } from './collide.js';

export const STEP = 1 / 120;

export class World {
  constructor(net) {
    this.net = net;
    this.vehicles = [];
    this.props = new PropField();
    this.events = [];
    this.time = 0; this.tick = 0;
    this.gateHash = null;
    this.systems = []; // traffic, police, race rules
    this.emit = this.emit.bind(this);
    this.wet = 0;
    this.player = null;
  }
  add(v) { this.vehicles.push(v); v.world = this; return v; }
  remove(v) { const i = this.vehicles.indexOf(v); if (i >= 0) this.vehicles.splice(i, 1); }
  clear() { this.traffic = null; this.vehicles.length = 0; this.systems.length = 0; this.gateHash = null; this.events.length = 0; this.props.reset(); this.player = null; }

  setGates(walls) {
    if (!walls || !walls.length) { this.gateHash = null; return; }
    this.gateHash = new SpatialHash(24);
    for (const w of walls) this.gateHash.insertBox(w, Math.min(w.x0, w.x1) - 1, Math.min(w.z0, w.z1) - 1, Math.max(w.x0, w.x1) + 1, Math.max(w.z0, w.z1) + 1);
  }

  emit(type, a, b, x, y, z, nx, nz, j, rel, along, kind) {
    const e = { type, a, b, x, y, z, nx, nz, j, rel, along, kind, t: this.time };
    if (type === 'wall') { this.hurt(a, x, z, rel * 1.1); a.lastWall = this.time; }
    else if (type === 'car') {
      const m = b.mass && a.mass ? clamp(b.mass / a.mass, 0.6, 1.8) : 1; this.hurt(a, x, z, rel * 0.8 * m); if (b.spec) this.hurt(b, x, z, (rel * 0.8) / m);
      a.lastHit = this.time; b.lastHit = this.time; a.lastHitBy = b; b.lastHitBy = a;
      if (a.onContact) a.onContact(b, e, 1); if (b.onContact) b.onContact(a, e, -1);
    }
    if (type === 'prop' || rel > 0.9 || along > 6) this.events.push(e);
  }
  /** Accumulate directional damage for visuals and broken lights. */
  hurt(v, x, z, speed) {
    if (!v.damage || speed < 2.2) return;
    const ox = x - v.px, oz = z - v.pz;
    const f = (ox * v.fx + oz * v.fz) / v.hl, r = (ox * v.rx + oz * v.rz) / v.hw;
    const amt = clamp((speed - 2) * 0.022, 0, 0.35), d = v.damage;
    if (f > 0.55) d.f = Math.min(1, d.f + amt); else if (f < -0.55) d.r = Math.min(1, d.r + amt);
    if (r > 0.6) d.rt = Math.min(1, d.rt + amt * 0.7); else if (r < -0.6) d.l = Math.min(1, d.l + amt * 0.7);
    d.total = Math.min(1, d.total + amt * 0.4);
    (d.hits ||= []).push({ f: clamp(f, -1, 1), r: clamp(r, -1, 1), amt: clamp((speed - 2) * 0.05, 0.05, 1) });
    if (d.hits.length > 24) d.hits.shift();
    d.stamp = (d.stamp || 0) + 1;
  }

  step(dt = STEP) {
    const V = this.vehicles;
    this.time += dt; this.tick++;
    for (const s of this.systems) s.step(dt);
    const n = V.length;
    for (let i = 0; i < n; i++) {
      const v = V[i];
      v.wet = this.wet;
      if (v.ai) v.ai.control(dt);
      v.step(dt, this.net);
    }
    for (let i = 0; i < n; i++) {
      const v = V[i];
      collideWalls(v, this.net.wallHash, this.emit);
      if (this.gateHash) collideWalls(v, this.gateHash, this.emit);
      for (let k = i + 1; k < n; k++) collideCars(v, V[k], this.emit);
      this.props.collide(v, this.emit);
      if (this.traffic) { const L = this.traffic.near(v.px, v.pz, 9); for (let k = 0; k < L.length; k++) collideCars(v, L[k], this.emit); }
    }
    this.props.step(dt);
    if (this.tick % 4 === 0) this.economy(dt * 4);
  }

  /** Slipstream, drift chains and nitro refill, identical for player and AI. */
  economy(dt) {
    const V = this.vehicles;
    for (let i = 0; i < V.length; i++) {
      const v = V[i];
      let draft = 0;
      if (v.speed > 22) for (let k = 0; k < V.length; k++) {
        const o = V[k];
        if (o === v || o.speed < 18) continue;
        const dx = o.px - v.px, dz = o.pz - v.pz, f = dx * v.fx + dz * v.fz;
        if (f < 4 || f > 36) continue;
        const l = Math.abs(dx * v.rx + dz * v.rz);
        if (l > 2.2 || o.fx * v.fx + o.fz * v.fz < 0.9) continue;
        draft = Math.max(draft, (1 - (f - 4) / 34) * (1 - l / 2.4) * smoothstep(22, 40, v.speed));
      }
      v.draft = damp(v.draft, draft, 3.5, dt);
      const ab = Math.abs(v.beta), drifting = v.grounded >= 3 && v.speed > 11 && ab > 0.2 && v.vLong > 4;
      if (drifting) {
        v.driftTime = (v.driftTime || 0) + dt; v.driftGap = 0;
        const pts = dt * v.speed * (0.5 + ab * 2.2) * 9 * (1 + Math.min(2, v.driftTime * 0.3));
        v.driftChain = (v.driftChain || 0) + pts;
        v.addNos(dt * 0.055 * clamp(ab * 2.4, 0.4, 1.3) * clamp(v.speed / 26, 0.5, 1.3));
      } else if (v.driftChain > 0) {
        v.driftGap = (v.driftGap || 0) + dt;
        const crashed = this.time - (v.lastWall || -9) < 0.25 && v.driftTime > 0;
        if (v.driftGap > 0.7 || crashed) {
          if (v.driftChain > 250) {
            if (!crashed) v.driftScore = (v.driftScore || 0) + v.driftChain;
            this.events.push({ type: crashed ? 'driftfail' : 'drift', a: v, pts: Math.round(v.driftChain), t: this.time, x: v.px, y: v.py, z: v.pz });
          }
          v.driftChain = 0; v.driftTime = 0;
        }
      }
      if (v.speed > 42) v.addNos(dt * 0.011 * clamp(v.speed / 60, 0.6, 1.3));
      if (v.draft > 0.35) v.addNos(dt * 0.03 * v.draft);
    }
  }

  /** Put a car back on the road after it gets stuck or upside down. */
  respawn(v, track, s, d = 0, speed = 14) {
    const p = track.point(s, d, {});
    v.place(p.x, p.y, p.z, track.headingAt(s), speed);
    v.ghost = 2.2; v.gear = 1;
    this.events.push({ type: 'respawn', a: v, x: p.x, y: p.y, z: p.z, t: this.time });
  }
}
