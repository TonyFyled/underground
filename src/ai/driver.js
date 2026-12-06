// A street racer. Perceives the cars around it, decides what it wants (personality), plans a lateral
// trajectory, then drives the same physical car as the player through steering, pedals, handbrake, nitro.
import { clamp, clamp01, lerp, damp, smoothstep, wrapAngle, RNG } from '../core/math.js';

const TIMES = [0.22, 0.5, 0.85, 1.25, 1.75, 2.4];
const OFFS = [0, -1.4, 1.4, -2.7, 2.7, -4, 4, -5.4, 5.4, -7, 7, -8.8, 8.8, -11, 11];
const pt = { x: 0, y: 0, z: 0 }, pj = { i: 0, s: 0, d: 0, dist: 0 };

export class Driver {
  constructor(car, persona, race, world, seed = 1) {
    this.car = car; this.p = persona; this.race = race; this.world = world;
    this.rng = new RNG(seed * 7919 + 13);
    car.ai = this; car.onContact = (o, e, s) => this.onContact(o, e, s);
    this.track = race.track; this.loc = { i: -1, s: 0, d: 0, dist: 0 };
    this.clock = this.rng.next() * 0.1; this.sub = 0;
    this.delta = 0; this.target = 0; this.rate = 3.5;
    this.mode = 'LINE'; this.modeT = 0; this.focus = null;
    this.intent = {};
    this.near = []; this.ctx = { corner: null, cornerDist: 999, straight: 0 };
    this.vAllow = 20; this.follow = 1e9;
    this.grudge = new Map(); this.mood = 0; // -1 rattled … +1 fired up
    this.mistake = null; this.rolled = -1;
    this.stuck = 0; this.reverse = 0; this.tries = 0;
    this.effort = 1; this.react = []; this.drifting = 0; this.hb = 0;
    this.skill = persona.skill; this.cut = null; this.cutSeen = -1;
    this.nosWant = false; this.nosHold = 0; this.say = null;
  }
  get entry() { return this.car.entry; }

  // ------------------------------------------------------------ perception
  perceive() {
    const me = this.car, t = this.track, L = this.loc, list = this.near;
    list.length = 0;
    const push = (o, kind) => {
      const dx = o.px - me.px, dz = o.pz - me.pz;
      if (dx * dx + dz * dz > 21000 || Math.abs(o.py - me.py) > 5) return;
      const tx = t.nz[L.i], tz = -t.nx[L.i], f = dx * tx + dz * tz;
      if (f < -60 || f > 140) return;
      t.project(o.px, o.pz, L.i + Math.round(f / t.ds), pj, 12);
      if (pj.dist > 24) return;
      const i = pj.i, vs = o.vx * t.nz[i] - o.vz * t.nx[i], vd = o.vx * t.nx[i] + o.vz * t.nz[i];
      list.push({ o, kind, gap: t.gap(L.s, pj.s), d: pj.d, vs, vd, hl: o.hl, hw: o.hw, e: o.entry || null, off: pj.d - t.line[i] });
    };
    for (const o of this.world.vehicles) if (o !== me && o.ghost <= 0) push(o, o.kind === 'police' ? 'police' : 'racer');
    if (this.world.traffic) for (const o of this.world.traffic.near(me.px, me.pz, 130)) push(o, 'traffic');
    const c = this.ctx;
    c.ahead = c.behind = c.left = c.right = null;
    for (const n of list) {
      if (n.kind !== 'racer') continue;
      if (Math.abs(n.gap) < 5.2) { if (n.d > L.d) { if (!c.right || n.d < c.right.d) c.right = n; } else if (!c.left || n.d > c.left.d) c.left = n; }
      else if (n.gap > 0) { if (!c.ahead || n.gap < c.ahead.gap) c.ahead = n; }
      else if (!c.behind || n.gap > c.behind.gap) c.behind = n;
    }
    const v = Math.max(me.speed, 8);
    c.aheadT = c.ahead ? (c.ahead.gap - 4.5) / v : 99;
    c.behindT = c.behind ? (-c.behind.gap - 4.5) / Math.max(c.behind.vs, 8) : 99;
    c.closing = c.ahead ? me.vLong - c.ahead.vs : 0;
    const id = t.nextCorner[L.i];
    c.corner = id >= 0 ? t.corners[id] : null;
    c.cornerDist = c.corner ? Math.max(0, t.gap(L.s, c.corner.s0)) : 999;
    c.inCorner = c.corner && t.gap(c.corner.s0, L.s) >= 0 && t.gap(L.s, c.corner.s1) >= 0;
    // Distance we can stay flat before the next real braking zone.
    let i = L.i, d = 0;
    while (d < 420) { i = t.wrap(i + 4); d += t.ds * 4; if (t.v[i] < Math.max(me.speed * 0.86, 24)) break; if (!t.loop && i >= t.N - 1) break; }
    c.straight = d;
    const R = this.race;
    c.frac = R.progress(this.entry); c.pos = this.entry.pos; c.last = R.laps - 1 <= this.entry.lap;
    c.player = this.world.player ? this.world.player.entry : null;
    c.playerGap = c.player ? (c.player.prog - this.entry.prog) / v : 99; // seconds, + means player ahead
    c.pressure = clamp01(1 - c.behindT / 1.4);
    c.vulnerable = c.ahead ? this.vulnerability(c.ahead) : 0;
  }
  /** How badly is that car doing right now? Slides, contact and slow exits all read as openings. */
  vulnerability(n) {
    const o = n.o, t = this.track;
    let q = smoothstep(0.16, 0.45, Math.abs(o.beta || 0)) * 0.9;
    if (this.world.time - (o.lastWall || -9) < 1.4) q += 0.8;
    if (this.world.time - (o.lastHit || -9) < 1.0) q += 0.35;
    const ref = t.at(t.v, (this.loc.s + n.gap + t.length) % t.length);
    q += clamp01((ref * 0.72 - n.vs) / 12) * 0.8;
    return Math.min(1, q);
  }

  // --------------------------------------------------------------- thinking
  think(dt) {
    this.perceive();
    const c = this.ctx, I = this.intent, P = this.p, me = this.car;
    this.modeT += dt;
    this.mood = damp(this.mood, 0, 0.06, dt);
    for (const [k, g] of this.grudge) this.grudge.set(k, Math.max(0, g - dt * 0.004));
    // Neutral intent; personalities bend it.
    I.line = 1; I.pass = P.aggression; I.block = 0; I.draft = 0.5; I.margin = P.margin; I.traffic = P.trafficMargin;
    I.pace = 1; I.late = P.late; I.hit = null; I.hitGain = 0; I.inside = 0; I.hold = 0; I.drift = 0; I.nos = false;
    this.setMode('LINE');
    P.think(this, c, I);
    if (this.forceDrift) I.drift = 1;
    this.rollMistake(c, I);
    this.planLateral(c, I);
    this.planNitro(c, I);
    this.considerCut(c);
  }
  setMode(m, focus = null) {
    if (m !== this.pending) { this.pending = m; }
    this.nextMode = m; this.nextFocus = focus;
  }

  /** Human error: likelier under pressure, in the wet and for erratic drivers. */
  rollMistake(c, I) {
    const cr = c.corner;
    if (this.mistake) {
      this.mistake.t -= 0.1;
      if (this.mistake.t <= 0) this.mistake = null;
      else if (this.mistake.type === 'late') I.late *= this.mistake.q;
      else if (this.mistake.type === 'slow') I.pace *= 0.88;
      else if (this.mistake.type === 'wide') I.inside = -0.9;
    }
    if (!cr || c.cornerDist > 70 || c.inCorner || this.rolled === cr.id + this.entry.lap * 100) return;
    this.rolled = cr.id + this.entry.lap * 100;
    const p = (1 - this.p.consistency) * (0.55 + c.pressure * 0.9 + Math.max(0, -this.mood) * 0.5 + this.world.wet * 0.3);
    if (this.rng.next() < p) {
      const r = this.rng.next();
      this.mistake = r < 0.5 ? { type: 'late', q: this.rng.range(1.06, this.p.wild ? 1.34 : 1.18), t: 2.4 } : r < 0.75 ? { type: 'wide', t: 1.8 } : { type: 'slow', t: 1.5 };
    }
  }

  /** Score a fan of lateral offsets over the next couple of seconds and pick the best one. */
  planLateral(c, I) {
    const t = this.track, L = this.loc, me = this.car, v = Math.max(me.speed, 6), near = this.near;
    const cur = L.d - t.line[L.i];
    const rate = this.rate = clamp(1.6 + v * 0.085, 2, 5.2) * this.p.agility;
    let best = 1e9, bestOff = this.target, bestFollow = 1e9;
    const defendD = I.block > 0 && c.behind ? this.delayedLateral(c.behind) : null;
    const mid = this.lateral(L.s + v * 1.2, 0);
    let lastNeg = mid, lastPos = mid;
    for (let q = 0; q < OFFS.length; q++) {
      const want = OFFS[q];
      let cost = 0, follow = 1e9, firstD = 0, reach = 0;
      if (want !== 0) { // skip candidates the kerb squeezes onto one we already scored
        const endD = this.lateral(L.s + v * 1.2, want);
        if (want < 0) { if (lastNeg - endD < 0.5) continue; lastNeg = endD; } else { if (endD - lastPos < 0.5) continue; lastPos = endD; }
      }
      for (let k = 0; k < TIMES.length; k++) {
        const T = TIMES[k], s = L.s + v * T;
        const off = cur + clamp(want - cur, -rate * T, rate * T);
        const d = this.lateral(s, off);
        if (k === 2) firstD = d;
        for (let n = 0; n < near.length; n++) {
          const o = near[n];
          const gs = o.gap + (o.vs - v) * T, ags = Math.abs(gs) - o.hl - me.hl;
          if (ags > 7) continue;
          // Racers are assumed to keep their offset to the racing line; traffic keeps its lane.
          const od = o.kind === 'racer' ? this.lateral(L.s + o.gap + o.vs * T, o.off + o.vd * Math.min(T, 0.5) * 0.5) : o.d + o.vd * T * 0.6;
          const m = o.kind === 'racer' ? I.margin : I.traffic;
          const gd = Math.abs(d - od) - o.hw - me.hw;
          if (gd > m) continue;
          const rel = v - o.vs, along = o.gap > 0 ? clamp01(1 - ags / 7) : clamp01(1 - ags / 2.5) * 0.7;
          const sev = (gd < 0 ? 1 : 1 - gd / Math.max(m, 0.05)) * along;
          const heavy = o.kind === 'racer' ? 1 : 2.4;
          cost += sev * heavy * (2.2 + Math.max(0, rel) * 0.26) / (1 + T * 1.1);
          if (gd < 0.1 && o.gap > 0) {
            const f = o.vs + Math.max(0, (o.gap - o.hl - me.hl - 1.5)) * (o.kind === 'racer' ? 1.5 : 1.1);
            if (f < follow) follow = f;
          }
        }
        reach = Math.max(reach, Math.abs(d - (t.at(t.line, s) + want)));
      }
      // Being boxed in costs time; how much that bothers the driver depends on appetite for passing.
      if (follow < v + 6) cost += clamp(v + 6 - follow, 0, 22) * 0.1 * I.pass;
      const bend = c.cornerDist < v * 1.6 || c.inCorner ? 1.5 : 0.65;
      cost += Math.abs(want) * 0.085 * I.line * bend;
      cost += Math.abs(want - this.target) * 0.05 + Math.abs(want - cur) * 0.02;
      cost += reach * 0.1;
      if (defendD !== null) cost -= I.block * 1.5 * Math.exp(-((firstD - defendD) ** 2) / 4.5);
      if (c.ahead && c.ahead.gap > 8 && c.ahead.gap < 55 && I.draft) cost -= I.draft * 0.9 * Math.exp(-((firstD - c.ahead.d) ** 2) / 3) * smoothstep(20, 34, v);
      if (I.inside && c.corner) cost -= clamp(firstD * c.corner.dir * Math.sign(I.inside), -6, 6) * 0.16 * Math.abs(I.inside);
      if (I.hit) { const side = Math.sign(I.hit.d - L.d) || 1; const aim = Math.abs(I.hit.gap) < 5.5 ? I.hit.d - side * (I.hit.hw + me.hw - 0.35) : I.hit.d; cost -= I.hitGain * 2.4 * Math.exp(-((firstD - aim) ** 2) / 1.6); }
      if (cost < best) { best = cost; bestOff = want; bestFollow = follow; }
    }
    this.target = bestOff;
    this.follow = bestFollow;
    if (this.nextMode !== this.mode) { this.mode = this.nextMode; this.modeT = 0; }
    this.focus = this.nextFocus;
  }
  /** Reaction time: a defender answers where the attacker was a moment ago. */
  delayedLateral(n) {
    this.react.push(n.off); if (this.react.length > this.p.reaction) this.react.shift();
    return this.lateral(this.loc.s + this.car.speed * 0.8, this.react[0]);
  }
  /** Offset from the racing line converted to a legal lateral position at distance s. */
  lateral(s, off) {
    const t = this.track, m = this.car.hw + 0.55;
    return clamp(t.at(t.line, s) + off, -t.at(t.L, s) + m, t.at(t.R, s) - m);
  }

  planNitro(c, I) {
    const me = this.car, flat = c.straight / Math.max(me.speed, 15);
    const safe = flat > 1.5 && Math.abs(me.beta) < 0.14 && this.follow > me.speed + 5 && !this.reverse;
    if (this.nosHold > 0) this.nosHold -= 0.1;
    if (I.nos && safe && me.nos > 0.12 && this.nosHold <= 0) this.nosHold = clamp(flat * 0.7, 0.5, 2.6);
    this.nosWant = this.nosHold > 0 && safe;
  }

  /** Optional narrow short-cuts: taken by nerve, skipped by caution. */
  considerCut(c) {
    const cuts = this.race.track.cutPaths;
    if (!cuts || this.cut) return;
    for (const k of cuts) {
      const g = this.race.track.gap(this.entry.s, k.sIn);
      if (g < 45 || g > Math.min(k.run - 6, 60 + this.car.speed * 1.6)) continue;
      const tag = k.id + this.entry.lap * 10;
      if (this.cutSeen === tag) return;
      this.cutSeen = tag;
      if (this.rng.next() < this.p.cuts * (1 + (c.pos > 1 ? 0.25 : -0.3))) {
        this.cut = k; this.track = k.track; this.loc.i = -1; this.target = 0; this.locate();
      }
    }
  }

  // ---------------------------------------------------------------- control
  locate() {
    const me = this.car;
    this.track.project(me.px, me.pz, this.loc.i, this.loc, 10);
    if (this.loc.dist > 26 && this.world.tick % 40 === 0) this.track.project(me.px, me.pz, -1, this.loc);
    if (this.cut && this.loc.s > this.cut.len - 14) { this.cut = null; this.track = this.race.track; this.loc.i = -1; this.track.project(me.px, me.pz, -1, this.loc); }
  }

  control(dt) {
    const me = this.car;
    if (this.dead) { me.throttle = 0; me.brake = 0; me.handbrake = 1; me.steer = 0; me.nitro = false; return; }
    if (++this.sub & 1) return; // 60 Hz is plenty for hands and feet
    dt *= 2;
    this.locate();
    this.clock -= dt;
    if (this.clock <= 0) { this.clock += 0.1; this.think(0.1); }
    if (me.frozen) { me.throttle = this.race.state === 'count' && this.race.count < 1.4 ? 0.7 : 0.15; me.brake = 0; me.steer = 0; me.handbrake = 0; return; }
    if (this.recover(dt)) return;

    const t = this.track, L = this.loc, v = me.speed, I = this.intent;
    const cur = L.d - t.line[L.i];
    const s0 = me.spec, G = 9.81;
    const grip = Math.min(s0.gripF, s0.gripR) * me.gripMul * (1 - 0.12 * this.world.wet);
    const pace = clamp(this.skill * this.effort * (I.pace || 1), 0.6, 1.06);
    const aLat = (grip * G * 0.93 + (s0.downforce * v * v) / s0.mass) * pace;
    const aBrk = grip * G * 0.84 * clamp(pace, 0.8, 1.02) * (I.late || 1);

    // Speed the planned path allows, looking as far ahead as we would need to brake.
    const reach = Math.ceil(((v * v) / (2 * aBrk) + 14) / t.ds);
    let allow = 95;
    for (let j = 0; j <= reach; j++) {
      const i = t.wrap(L.i + j), kk = t.kMax[i];
      if (kk < 0.0012) continue;
      const x = j * t.ds, T = x / Math.max(v, 8);
      const off = Math.abs(cur + clamp(this.target - cur, -this.rate * T, this.rate * T));
      const lim2 = aLat / (kk * (1 + 0.085 * Math.max(0, off - 0.4)));
      const va = Math.sqrt(lim2 + 2 * aBrk * Math.max(0, x - 1.5));
      if (va < allow) allow = va;
    }
    if (this.follow < allow) allow = Math.max(this.follow, 4);
    if (this.entry.finished) { // cool down; stop before a sprint route runs out of road
      allow = Math.min(allow, 24);
      if (!t.loop) allow = Math.min(allow, Math.sqrt(Math.max(0, 2 * 7 * (t.length - 14 - L.s))));
    }
    this.vAllow = allow;

    // Steering: pure pursuit on the planned path with understeer compensation.
    const bend = Math.abs(t.k[t.wrap(L.i + 3)]);
    const ld = clamp(3.6 + v * 0.33, 6.5, 30) * lerp(1, 0.8, clamp01(bend * 30));
    const T = ld / Math.max(v, 8), off = cur + clamp(this.target - cur, -this.rate * T, this.rate * T);
    t.point(L.s + ld, this.lateral(L.s + ld, off), pt);
    const dx = pt.x - me.px, dz = pt.z - me.pz, dist = Math.hypot(dx, dz) || 1;
    const ahead = dx * me.fx + dz * me.fz, side = dx * me.rx + dz * me.rz;
    let k = (2 * side) / (dist * dist);
    if (ahead < 0) k = Math.sign(side) * 0.2;
    let delta = Math.atan(s0.wheelbase * k) * (1 + (v * v) / 2600);
    delta += (k * v - me.yawRate) * 0.035;
    me.steer = clamp(delta / Math.max(me.steerLimit || 0.3, 0.04), -1, 1);

    // Pedals.
    const err = allow - v;
    let thr = 0, brk = 0;
    if (err < -0.7) brk = clamp(-err * 0.3, 0.12, 1);
    else thr = clamp(0.28 + err * 0.5, 0, 1);
    const slide = Math.abs(me.beta);
    if (!this.drifting && slide > 0.13) thr *= 1 - 0.75 * smoothstep(0.13, 0.4, slide);
    let hb = 0;
    if (I.drift) hb = this.driftCorner(dt, v, allow);
    else this.drifting = 0;
    if (this.drifting) { thr = this.driftThr || 0.8; brk = 0; }
    me.throttle = thr; me.brake = brk; me.handbrake = hb;
    me.nitro = this.nosWant && thr > 0.8;
  }

  /** Handbrake entry, then hold the slide on steering and throttle until the exit opens up. */
  driftCorner(dt, v, allow) {
    const c = this.ctx, me = this.car, t = this.track, cr = c.corner;
    if (!cr) return 0;
    if (!this.drifting) {
      const d = t.gap(this.loc.s, cr.sa), width = t.L[cr.apex] + t.R[cr.apex];
      if (cr.vmin < 27 && width > 14 && d < v * 0.95 + 3 && d > 4 && v > 12 && v < cr.vmin * 1.3 + 1) { this.drifting = cr.dir; this.hb = 0.16 + this.rng.next() * 0.08; this.driftT = 0; this.driftId = cr.id; }
      return 0;
    }
    this.driftT += dt;
    const cornerNow = t.corners[this.driftId], exit = cornerNow ? t.gap(this.loc.s, cornerNow.s1) : -1, he = wrapAngle(t.headingAt(this.loc.s + 14) - Math.atan2(me.vz, me.vx)) * this.drifting;
    if ((this.driftT > 0.5 && (exit < 1 || he < 0.12)) || this.driftT > 2.6 || v < 7) { this.drifting = 0; return 0; }
    // Too wide: more angle, less power. Too tight: open it up.
    const wide = (this.lateral(this.loc.s + 5, 0) - this.loc.d) * this.drifting;
    me.steer = clamp(this.drifting * (0.3 + wide * 0.16 + he * 0.5), -1, 1);
    this.driftThr = clamp(0.95 - Math.max(0, wide) * 0.13 - Math.max(0, v - cr.vmin * 1.12) * 0.12, 0.3, 1);
    this.hb -= dt;
    return this.hb > 0 ? 1 : 0;
  }

  /** Spin, wall and wrong-way recovery. Returns true while it owns the controls. */
  recover(dt) {
    const me = this.car, t = this.track, L = this.loc;
    const he = wrapAngle(t.headingAt(L.s) - me.heading);
    if (this.entry.finished && !t.loop && L.s > t.length - 60) { if (L.s > t.length - 18) { me.throttle = 0; me.brake = me.vLong > 0.5 ? 1 : 0; me.handbrake = 1; me.steer = 0; return true; } return false; }
    const slow = me.speed < 2.2;
    this.stuck = slow ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (this.reverse > 0) {
      this.reverse -= dt;
      me.throttle = 0; me.brake = 1; me.handbrake = 0; me.nitro = false;
      me.steer = clamp(-he * 1.8, -1, 1);
      if (Math.abs(he) < 0.35 && this.reverse < 0.7) this.reverse = 0;
      if (this.reverse <= 0) this.stuck = 0;
      return true;
    }
    if (this.stuck > 0.9) {
      this.tries++;
      if (this.tries > 2 || me.upset > 1) return this.reset();
      this.reverse = 1.3 + this.rng.next() * 0.5; return true;
    }
    if (me.upset > 1.6 || L.dist > 40) { if ((this.lost = (this.lost || 0) + dt) > 2) return this.reset(); } else this.lost = 0;
    if (Math.abs(he) > 1.5 && me.speed < 12) { // facing the wrong way: whip it round
      me.throttle = 0.75; me.brake = 0; me.steer = clamp(he * 2, -1, 1); me.handbrake = me.speed > 7 ? 1 : 0; me.nitro = false;
      return true;
    }
    if (me.speed > 12) this.tries = 0;
    return false;
  }
  reset() {
    const T = this.race.track;
    this.track = T; this.cut = null;
    T.project(this.car.px, this.car.pz, -1, this.loc);
    this.world.respawn(this.car, T, this.loc.s, clamp(T.at(T.line, this.loc.s), -3, 3), 12);
    this.tries = 0; this.stuck = 0; this.lost = 0; this.reverse = 0; this.drifting = 0;
    return true;
  }

  // ---------------------------------------------------------------- feelings
  onContact(o, e, sgn) {
    if (e.rel < 1.1) return;
    // Who drove into whom? Normal points towards e.a.
    const mine = -(this.car.vx * e.nx + this.car.vz * e.nz) * sgn, theirs = (o.vx * e.nx + o.vz * e.nz) * sgn;
    const key = o.entry ? o.entry.name : o.id;
    if (theirs > mine) {
      this.grudge.set(key, Math.min(1, (this.grudge.get(key) || 0) + clamp(e.rel * 0.05, 0.04, 0.35) * this.p.temper));
      this.mood = clamp(this.mood + (this.p.temper > 1 ? 0.25 : -0.18), -1, 1);
    }
    if (this.hitHook) this.hitHook(o, e, theirs > mine);
  }
  anger(n) { return n && n.e ? this.grudge.get(n.e.name) || 0 : 0; }
}
