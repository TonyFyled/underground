// Pursuit director: detection, heat, unit roles, roadblocks, search and capture. Every unit is a real car.
import { clamp, clamp01, damp, lerp, RNG, smoothstep, wrapAngle } from '../core/math.js';
import { Vehicle } from './vehicle.js';
import { POLICE } from './carspecs.js';
import { shortestPath } from '../world/track.js';

const near = [];
/** True when no building line stands between two points. */
export function lineOfSight(net, ax, az, bx, bz, y) {
  net.wallHash.query(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), near); const dx = bx - ax, dz = bz - az;
  for (const w of near) { if (w.kind !== 'front' || y < w.y0 || y > w.y1) continue; const ex = w.x1 - w.x0, ez = w.z1 - w.z0, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-6) continue; const t = ((w.x0 - ax) * ez - (w.z0 - az) * ex) / den, u = ((w.x0 - ax) * dz - (w.z0 - az) * dx) / den; if (t > 0.01 && t < 0.99 && u >= 0 && u <= 1) return false; }
  return true;
}

class Cop {
  constructor(car, P, role) { this.car = car; this.P = P; this.role = role; car.ai = this; this.t = P.rng.next() * 0.2; this.sub = 0; this.path = null; this.see = false; this.stuck = 0; this.rev = 0; this.side = P.rng.sign(); this.aim = { x: 0, z: 0, v: 0 }; this.block = false; this.ram = 0; }
  think() {
    const c = this.car, P = this.P, T = P.target, net = P.net, dx = T.px - c.px, dz = T.pz - c.pz, d = Math.hypot(dx, dz), A = this.aim; this.d = d; this.see = d < 130 && Math.abs(T.py - c.py) < 6 && lineOfSight(net, c.px, c.pz, T.px, T.pz, c.py + 0.5);
    if (this.see) { P.seenBy(this); this.last = { x: T.px, z: T.pz }; }
    if (this.block) { if (this.see && d < 26 && T.vx * -dx + T.vz * -dz > 0 && P.world.time - this.born > 3) { this.block = false; c.frozen = false; } return; }
    const searching = P.state === 'search'; const goal = searching ? P.lastKnown : T;
    if (this.see && d < 95 && !searching) { // close work
      const lead = clamp(d / Math.max(c.speed + 8, 20), 0.1, 1.5), tx = T.px + T.vx * lead, tz = T.pz + T.vz * lead, fx = T.fx, fz = T.fz, rx = T.rx, rz = T.rz; let ox = 0, oz = 0, v = T.speed + clamp(d * 0.45 - 2, -2, 26);
      const along = -(dx * fx + dz * fz); // how far this unit is ahead of the target's nose
      if (this.role === 'flank') { const s = this.side; ox = rx * 2.5 * s + fx * 2.4; oz = rz * 2.5 * s + fz * 2.4; if (Math.abs(along) < 4 && d < 5) { ox = rx * 0.6 * s + fx * 2; oz = rz * 0.6 * s + fz * 2; } v = T.speed + clamp((2.5 - along) * 0.6, -8, 20); }
      else if (this.role === 'front') { ox = fx * 11; oz = fz * 11; v = T.speed + clamp((9 - along) * 0.8, -14, 24); if (along > 7) v = Math.max(3, T.speed * 0.72); }
      else if (d < 8 && T.speed > 14) { ox = -fx * 1.6 + rx * this.side * 1.2; oz = -fz * 1.6 + rz * this.side * 1.2; v = T.speed + 7; } // PIT the rear quarter
      A.x = tx + ox; A.z = tz + oz; A.v = v; this.path = null; return;
    }
    // Otherwise drive the streets towards an intercept point.
    if (!this.path || (this.pt -= 0.2) <= 0) { this.pt = 1.1; this.route(goal, searching); }
    this.steerRoute();
  }
  route(goal, searching) {
    const P = this.P, c = this.car, net = P.net, me = net.ground(c.px, c.pz, c.py + 0.8, {}), hdg = [c.fx, c.fz]; const nodeNear = (e, x, z, vx, vz) => { if (!e) return null; const a = Math.hypot(e.A.x - x, e.A.z - z), b = Math.hypot(e.B.x - x, e.B.z - z), da = (e.A.x - x) * vx + (e.A.z - z) * vz, db = (e.B.x - x) * vx + (e.B.z - z) * vz; return Math.abs(da - db) > 20 ? (da > db ? e.A : e.B) : a < b ? e.A : e.B; };
    const closest = (x, z, y) => { let b = null, bd = 1e9; for (const n of net.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2 + (n.h - y) ** 2 * 30; if (d < bd) { bd = d; b = n; } } return b; };
    const from = me.node || nodeNear(me.e, c.px, c.pz, hdg[0], hdg[1]) || closest(c.px, c.pz, c.py), T = P.target; let to;
    if (searching) to = closest(goal.x + P.rng.range(-160, 160), goal.z + P.rng.range(-160, 160), c.py); else { const te = T.edge, v = Math.max(T.speed, 1); to = T.node || nodeNear(te, T.px, T.pz, T.vx / v, T.vz / v) || closest(T.px, T.pz, T.py); if (this.role !== 'chase' && T.speed > 18) { const o = to.out.map((q) => ({ q, d: q.end ? q.e.dirB : q.e.dirA })).sort((a, b) => b.d[0] * T.vx + b.d[1] * T.vz - a.d[0] * T.vx - a.d[1] * T.vz)[0]; if (o && this.d > 110) to = o.q.end ? o.q.e.A : o.q.e.B; } }
    try { this.path = shortestPath(net, from.id, to.id).map((id) => net.nodeById.get(id)); } catch { this.path = null; }
    this.i = 0; if (this.path && this.path.length > 1 && me.e && (me.e.A === this.path[0] || me.e.B === this.path[0]) && (me.e.A === this.path[1] || me.e.B === this.path[1])) this.i = 1;
  }
  steerRoute() {
    const c = this.car, A = this.aim, p = this.path; if (!p || !p.length) { A.x = c.px + c.fx * 20; A.z = c.pz + c.fz * 20; A.v = 12; return; }
    let n = p[Math.min(this.i, p.length - 1)]; const d = Math.hypot(n.x - c.px, n.z - c.pz); if (d < Math.max(13, c.speed * 0.45) && this.i < p.length - 1) { this.i++; n = p[this.i]; }
    const e = this.i > 0 ? this.P.net.edges.find((q) => (q.A === p[this.i - 1] && q.B === n) || (q.B === p[this.i - 1] && q.A === n)) : null, dist = Math.hypot(n.x - c.px, n.z - c.pz), nx = p[this.i + 1]; let v = 64;
    if (e) { const toB = e.B === n, rem = Math.min(e.len, dist + 4), look = clamp(c.speed * 0.6 + 8, 12, 40), s = toB ? e.len - rem + look : rem - look, q = this.P.net.polyAt(e, clamp(s, 0, e.len)), q2 = this.P.net.polyAt(e, clamp(s + (toB ? 4 : -4), 0, e.len)), l = Math.hypot(q2[0] - q[0], q2[1] - q[1]) || 1, off = e.T.median > 0 ? (e.hw + e.T.median / 2) / 2 : 2.2; A.x = q[0] - ((q2[1] - q[1]) / l) * off; A.z = q[1] + ((q2[0] - q[0]) / l) * off; } else { A.x = n.x; A.z = n.z; }
    if (nx) { const a = Math.atan2(n.z - c.pz, n.x - c.px), b = Math.atan2(nx.z - n.z, nx.x - n.x), t = Math.abs(wrapAngle(b - a)), vc = lerp(60, 15, smoothstep(0.15, 1.2, t)); v = Math.sqrt(vc * vc + 2 * 8 * Math.max(0, dist - 14)); } else if (this.i === p.length - 1) v = Math.min(v, 16 + dist * 0.4);
    A.v = Math.min(v, this.P.state === 'search' ? 17 : 70);
  }
  control(dt) {
    if (++this.sub & 1) return; dt *= 2; const c = this.car; this.t -= dt; if (this.t <= 0) { this.t = 0.12 + this.P.rng.next() * 0.05; this.think(); }
    if (this.block || c.frozen) { c.throttle = 0; c.brake = 0; c.handbrake = 1; c.steer = 0; return; }
    const A = this.aim, dx = A.x - c.px, dz = A.z - c.pz, f = dx * c.fx + dz * c.fz, s = dx * c.rx + dz * c.rz, d2 = Math.max(dx * dx + dz * dz, 16); this.stuck = c.speed < 1.8 && A.v > 4 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (this.rev > 0) { this.rev -= dt; c.throttle = 0; c.brake = 1; c.handbrake = 0; c.steer = clamp(-s * 0.2, -1, 1); c.nitro = false; return; }
    if (this.stuck > 1 && (this.d > 7 || f < 0)) { this.rev = 1.1; this.stuck = 0; this.fails = (this.fails || 0) + 1; }
    let k = (2 * s) / d2; if (f < 0) k = Math.sign(s || 1) * 0.16; const v = c.speed, delta = Math.atan(c.spec.wheelbase * k) * (1 + (v * v) / 2600) + (k * v - c.yawRate) * 0.03; c.steer = clamp(delta / Math.max(c.steerLimit || 0.3, 0.04), -1, 1);
    // Never ask for more cornering than the tyres have.
    const lim = Math.sqrt((c.spec.gripF * 9.81 * 0.9) / Math.max(Math.abs(k), 1e-3)), want = Math.min(A.v, lim + 4), err = want - v; c.throttle = err > 0 ? clamp(err * 0.4 + 0.2, 0, 1) : 0; c.brake = err < -1.5 ? clamp(-err * 0.16, 0, 1) : 0; c.handbrake = f < 0 && v > 8 ? 1 : 0; if (Math.abs(c.beta) > 0.25) c.throttle *= 0.6; c.nitro = err > 12 && Math.abs(s) < 4 && f > 20;
  }
  onHit() {}
}

export const HEAT = [null, { units: 2, types: ['cruiser'], name: 'Patrol response' }, { units: 3, types: ['cruiser'], name: 'Units converging' }, { units: 4, types: ['cruiser', 'cruiser', 'pursuit'], name: 'Roadblocks authorised' }, { units: 5, types: ['cruiser', 'pursuit', 'heavy'], name: 'Interceptors deployed' }, { units: 7, types: ['pursuit', 'heavy', 'pursuit'], name: 'City-wide pursuit' }];

export class Police {
  constructor(world, opts = {}) { this.world = world; this.net = world.net; this.rng = new RNG(opts.seed || 99); this.target = null; this.state = 'calm'; this.heat = 0; this.cops = []; this.lastSeen = -9; this.lastKnown = { x: 0, z: 0 }; this.bust = 0; this.cool = 0; this.time = 0; this.spawnT = 0; this.blockT = 14; this.cost = 0; this.max = opts.maxHeat || 5; this.onSpawn = opts.onSpawn || (() => {}); this.onRemove = opts.onRemove || (() => {}); this.auto = opts.auto !== false; this.smashed = 0; this.blocks = 0; this.infractions = 0; this.paused = false; world.police = this; }
  seenBy() { this.lastSeen = this.world.time; this.lastKnown.x = this.target.px; this.lastKnown.z = this.target.pz; }
  get active() { return this.state === 'pursuit' || this.state === 'search'; }
  start(heat = 1, from = null) {
    if (this.active) { this.heat = Math.min(this.max, Math.max(this.heat, heat)); return; }
    this.state = 'pursuit'; this.heat = clamp(heat, 1, this.max); this.time = 0; this.bust = 0; this.heatT = 0; this.cost = 0; this.smashed = 0; this.blocks = 0; this.lastSeen = this.world.time; this.seenBy(); this.blockT = 16; if (from) this.adopt(from); for (let i = this.cops.length; i < Math.min(2, HEAT[this.heat].units); i++) this.spawn(true); this.emit('pursuit');
  }
  emit(type, o = {}) { this.world.events.push({ type: 'police', what: type, heat: this.heat, t: this.world.time, ...o }); }
  make(type, x, y, z, h, speed, role) { const v = new Vehicle(POLICE[type], { kind: 'police', id: 'cop' + Math.floor(this.rng.next() * 1e6) }); v.place(x, y, z, h, speed); v.siren = true; v.powerMul = 1.0 + this.heat * 0.03; v.gripMul = 1.02; this.world.add(v); const c = new Cop(v, this, role); c.born = this.world.time; this.cops.push(c); this.onSpawn(v, type); return c; }
  /** A patrol car already in traffic joins the chase. */
  adopt(t) { const L = this.world.traffic.cars, i = L.indexOf(t); if (i >= 0) L.splice(i, 1); this.make('cruiser', t.px, t.py - 0.55, t.pz, t.heading, t.speed, 'chase'); }
  drop(c) { const i = this.cops.indexOf(c); if (i >= 0) this.cops.splice(i, 1); this.world.remove(c.car); this.onRemove(c.car); }

  /** Roads within a few junctions of the target, so units always have somewhere sensible to appear. */
  localEdges() {
    const T = this.target, seen = new Set(); let front = T.edge ? [T.edge] : T.node ? T.node.out.map((o) => o.e) : []; if (!front.length) return this.net.edges;
    for (let d = 0; d < 4; d++) { const next = []; for (const e of front) { if (seen.has(e)) continue; seen.add(e); for (const n of [e.A, e.B]) for (const o of n.out) if (!seen.has(o.e)) next.push(o.e); } front = next; }
    return [...seen].filter((e) => e.type !== 'alley' && e.run > 40);
  }
  spawn(behind = false) {
    const T = this.target, n = this.net, R = this.rng, H = HEAT[this.heat], E0 = this.localEdges(), near = behind ? E0.filter((u) => Math.min(Math.hypot(u.A.x - T.px, u.A.z - T.pz), Math.hypot(u.B.x - T.px, u.B.z - T.pz)) < 140) : [], E = near.length ? near : E0, tot = E.reduce((a, e) => a + e.len, 0); const roles = ['chase', 'flank', 'front', 'flank', 'chase', 'front', 'chase'];
    for (let k = 0; k < (behind ? 260 : 80); k++) {
      let w = R.next() * tot, e = E[0]; for (e of E) { w -= e.len; if (w <= 0) break; } const s = R.range(0.1, 0.9) * e.len, [x, z] = n.polyAt(e, s), y = n.heightAt(e, s), dx = x - T.px, dz = z - T.pz, d = Math.hypot(dx, dz); if (d < (behind ? 34 : 75) || d > (behind ? 95 : 230) || Math.abs(y - T.py) > 9) continue;
      const ux = T.speed > 2 ? T.vx / T.speed : T.fx, uz = T.speed > 2 ? T.vz / T.speed : T.fz, ahead = (dx * ux + dz * uz) / d; if (behind ? ahead > -0.35 : ahead < 0.25 && T.speed > 22 && R.chance(0.85)) continue; if (!behind && d < 170 && lineOfSight(n, x, z, T.px, T.pz, y + 0.5)) continue; if (this.world.vehicles.some((v) => Math.hypot(v.px - x, v.pz - z) < 9)) continue;
      const [x2, z2] = n.polyAt(e, s + 3); let h = Math.atan2(z2 - z, x2 - x); if (Math.cos(h) * -dx + Math.sin(h) * -dz < 0) h += Math.PI; const off = e.T.median > 0 ? e.hw * 0.5 : 2; this.make(R.pick(H.types), x - Math.sin(h) * off, y, z + Math.cos(h) * off, h, behind ? Math.max(24, T.speed * 0.95) : clamp(T.speed * 0.55, 12, 30), roles[this.cops.length % roles.length]); return true;
    }
    return false;
  }
  /** Park units across the road on the player's projected path, always leaving one gap. */
  roadblock() {
    const T = this.target, e0 = T.edge; if (!e0 || T.speed < 18) return false; let e = e0, toB = T.vx * e.dirA[0] + T.vz * e.dirA[1] > 0, s = T.edgeS || 0, rem = toB ? e.len - s : s, need = clamp(T.speed * 4.2, 150, 280);
    for (let k = 0; k < 4 && rem < need; k++) { const n = toB ? e.B : e.A, d = toB ? e.dirB : e.dirA; let best = null, bd = -2; for (const o of n.out) { if (o.e === e || o.e.type === 'alley') continue; const w = o.end ? o.e.dirB : o.e.dirA, q = -(w[0] * d[0] + w[1] * d[1]); if (q > bd) { bd = q; best = o; } } if (!best) return false; need -= rem; e = best.e; toB = !best.end; rem = e.len; s = toB ? 0 : e.len; }
    const S = toB ? (e === e0 ? s : 0) + need : (e === e0 ? s : e.len) - need; if (S < e.ta + 14 || S > e.len - e.tb - 14) return false; const [x, z] = this.net.polyAt(e, S), [x2, z2] = this.net.polyAt(e, S + 3), h = Math.atan2(z2 - z, x2 - x), y = this.net.heightAt(e, S), lo = e.T.median > 0 ? (toB ? e.T.median / 2 + 1 : -e.hw + 1) : -e.hw + 1, hi = e.T.median > 0 ? (toB ? e.hw - 1 : -e.T.median / 2 - 1) : e.hw - 1, n = Math.max(2, Math.floor((hi - lo) / 5.3)), gap = this.rng.int(0, n - 1); let made = 0;
    for (let i = 0; i < n; i++) { if (i === gap) continue; const d = lerp(lo, hi, (i + 0.5) / n), c = this.make(this.heat > 3 && i === 0 ? 'heavy' : 'cruiser', x - Math.sin(h) * d, y, z + Math.cos(h) * d, h + Math.PI / 2 + this.rng.range(-0.2, 0.2), 0, 'chase'); c.block = true; c.car.frozen = true; made++; }
    this.blocks++; this.emit('roadblock', { x, z }); return made > 0;
  }

  /** Free-roam patrols notice speeding, collisions and wrong-way driving. */
  patrol(dt) {
    const T = this.target, tr = this.world.traffic; if (!tr || !this.auto) return; this.sus = Math.max(0, (this.sus || 0) - dt * 0.25); this.spotted = false;
    for (const c of tr.cars) if (c.type === 'cruiser' && c.mode === 'lane') { const d = Math.hypot(c.px - T.px, c.pz - T.pz); if (d > 75 || !lineOfSight(this.net, c.px, c.pz, T.px, T.pz, c.py)) continue; const lim = (T.edge ? T.edge.T.limit : 15) * 1.75; let k = 0; if (T.speed > lim) k += (T.speed - lim) * 0.05; if (this.world.time - (T.lastHit || -9) < 1.5) k += 1.4; if (Math.abs(T.beta) > 0.3 && T.speed > 10) k += 0.5; if (k > 0) this.spotted = true; this.sus += k * dt; if (this.sus > 1) { this.sus = 0; this.start(1, c); return; } }
  }
  step(dt) {
    if (this.paused || !this.target || this.world.tick % 6) return; dt *= 6; const T = this.target, W = this.world; if (!this.active) { if (this.state === 'calm') this.patrol(dt); return; }
    this.time += dt; this.heatT += dt; const H = HEAT[this.heat]; this.cost += dt * 160 * this.heat;
    if (this.state === 'pursuit') {
      if (this.heatT > 36 + this.heat * 8 && this.heat < this.max) { this.heat++; this.heatT = 0; this.emit('heat'); }
      this.spawnT -= dt; const live = this.cops.filter((c) => !c.block).length; if (live < H.units && this.spawnT <= 0) { this.spawnT = this.spawn() ? 2.4 : 0.4; }
      this.blockT -= dt; if (this.heat >= 2 && this.blockT <= 0) this.blockT = this.roadblock() ? 24 - this.heat * 2 : 2.5;
      if (W.time - this.lastSeen > 6.5) { this.state = 'search'; this.cool = 0; this.coolMax = 9 + this.heat * 3.2; this.emit('lost'); }
    } else { // searching: stay hidden until the bar fills
      if (W.time - this.lastSeen < 0.4) { this.state = 'pursuit'; this.emit('found'); } else { const hid = (T.edge && T.edge.type === 'alley') || T.speed < 2.5 || (T.edge && T.edge.tunnel); this.hidden = hid; this.cool += dt * (hid ? 2.1 : 1); if (this.cool >= this.coolMax) { this.state = 'calm'; this.emit('escaped', { cost: Math.round(this.cost), time: this.time }); for (const c of [...this.cops]) this.drop(c); this.heat = 0; return; } }
    }
    let close = 0; for (let i = this.cops.length - 1; i >= 0; i--) { const c = this.cops[i], d = Math.hypot(c.car.px - T.px, c.car.pz - T.pz); if (!c.dead && d < 8.5) close++; const dead = c.car.upset > 2 || c.car.damage.total > 0.95; if (dead && !c.dead) { c.dead = true; c.see = false; c.car.siren = false; c.car.frozen = true; this.smashed++; this.cost += 24000; this.emit('wrecked', { x: c.car.px, z: c.car.pz }); this.heatT += 8; } if (d > (c.block ? 330 : 260) || (c.dead && d > 70) || (c.block && this.world.time - c.born > 22)) this.drop(c); else if (c.fails > 3 && d > 60) this.drop(c); }
    if (T.speed < 4.2 && close >= (this.heat > 1 ? 2 : 1)) { this.bust += dt; if (this.bust > 3.4) { this.state = 'busted'; this.emit('busted', { cost: Math.round(this.cost), time: this.time }); } } else this.bust = Math.max(0, this.bust - dt * 1.6);
  }
  clear() { for (const c of [...this.cops]) this.drop(c); this.state = 'calm'; this.heat = 0; this.bust = 0; }
}
