// Race rules: grid, countdown, laps, live positions, finish order.
import { clamp } from '../core/math.js';

export class Race {
  /** opts: { track, laps, mode, traffic } */
  constructor(world, opts) {
    this.world = world; this.track = opts.track; this.mode = opts.mode || 'race';
    this.laps = this.track.loop ? opts.laps ?? this.track.def.laps : 1;
    this.total = this.track.loop ? this.track.length * this.laps : this.track.length - 30;
    this.entries = []; this.order = [];
    this.state = 'grid'; this.clock = 0; this.count = opts.countdown ?? 3.6;
    this.finishers = [];
    this.target = opts.target || 0;
    this.tmp = {};
  }
  addEntry(v, name, driver = null) {
    const e = { v, name, driver, s: 0, d: 0, i: -1, lap: 0, maxLap: 0, prog: 0, pos: 1, finished: false, time: 0, lapTimes: [], lapStart: 0, offT: 0, wrongT: 0, stuckT: 0, best: -1e9, isPlayer: !driver };
    this.entries.push(e); v.entry = e;
    return e;
  }
  /** Stagger cars two-wide on the grid; index 0 starts at the front. */
  grid() {
    const t = this.track, base = t.loop ? 0 : 8 + Math.ceil(this.entries.length / 2) * 9;
    this.entries.forEach((e, i) => {
      const row = Math.floor(i / 2), s = base - 6 - row * 9 - (i % 2) * 3.5;
      const w = Math.min(t.at(t.L, (s + t.length) % t.length), t.at(t.R, (s + t.length) % t.length), 7);
      const d = (i % 2 ? 1 : -1) * Math.min(3.0, w - 2.4), ss = t.loop ? (s + t.length) % t.length : Math.max(2, s);
      const p = t.point(ss, d, {});
      e.v.place(p.x, p.y, p.z, t.headingAt(ss), 0);
      e.v.frozen = true;
      t.project(p.x, p.z, -1, this.tmp);
      e.i = this.tmp.i; e.s = this.tmp.s; e.d = this.tmp.d;
      e.lap = t.loop && e.s > t.length / 2 ? -1 : 0; e.maxLap = 0;
      e.prog = e.lap * t.length + e.s;
    });
    this.rank();
  }
  step(dt) {
    const t = this.track;
    if (this.state === 'grid') return;
    if (this.state === 'count') {
      this.count -= dt;
      if (this.count <= 0) {
        this.state = 'run';
        for (const e of this.entries) { e.v.frozen = false; e.lapStart = 0; }
        this.world.events.push({ type: 'go', t: this.world.time });
      }
    } else if (this.state === 'run' || this.state === 'over') this.clock += dt;
    if (this.world.tick % 2) return;
    for (const e of this.entries) {
      const v = e.v;
      t.project(v.px, v.pz, e.i, this.tmp);
      if (this.tmp.dist > 30 && this.world.tick % 30 === 0) { t.project(v.px, v.pz, -1, this.tmp); }
      const ds = t.gap(e.s, this.tmp.s);
      if (t.loop) {
        if (this.tmp.s - e.s < -t.length / 2) { e.lap++; if (e.lap > e.maxLap) { e.maxLap = e.lap; this.onLap(e); } } else if (this.tmp.s - e.s > t.length / 2) e.lap--;
      }
      e.i = this.tmp.i; e.s = this.tmp.s; e.d = this.tmp.d; e.dist = this.tmp.dist;
      e.prog = e.lap * t.length + e.s;
      const th = t.headingAt(e.s), along = v.vx * Math.cos(th) + v.vz * Math.sin(th);
      e.vs = along; e.vd = v.vx * t.nx[e.i] + v.vz * t.nz[e.i];
      e.wrongT = this.state === 'run' && along < -3 ? e.wrongT + dt * 2 : Math.max(0, e.wrongT - dt * 4);
      if (this.state !== 'run' && this.state !== 'over') continue;
      if (!e.finished && !e.eliminated && e.prog >= this.total) this.finish(e);
    }
    this.rank();
  }
  onLap(e) {
    if (e.lap <= 0 || this.state !== 'run') return;
    const tm = this.clock - e.lapStart; e.lapStart = this.clock;
    e.lapTimes.push(tm);
    this.world.events.push({ type: 'lap', a: e.v, entry: e, time: tm, lap: e.lap, t: this.world.time });
  }
  finish(e) {
    e.finished = true; e.time = this.clock; this.finishers.push(e); e.place = this.finishers.length;
    this.world.events.push({ type: 'finish', a: e.v, entry: e, place: e.place, t: this.world.time });
  }
  rank() {
    const o = this.order;
    if (o.length !== this.entries.length) { o.length = 0; o.push(...this.entries); }
    o.sort((a, b) => { if (!!a.eliminated !== !!b.eliminated) return a.eliminated ? 1 : -1; if (a.eliminated && b.eliminated) return (b.elimOrder || 0) - (a.elimOrder || 0); return (a.finished || b.finished) ? (a.finished ? a.place : 99) - (b.finished ? b.place : 99) : b.prog - a.prog; });
    for (let i = 0; i < o.length; i++) {
      const e = o[i];
      if (e.pos !== i + 1) {
        if (this.state === 'run' && this.clock > 1.5 && !e.eliminated && i + 1 < e.pos) {
          const passed = o[i + 1];
          if (!passed?.eliminated) { this.world.events.push({ type: 'pass', a: e.v, b: passed && passed.v, entry: e, pos: i + 1, t: this.world.time }); e.v.addNos(0.035); }
        }
        e.pos = i + 1;
      }
    }
  }
  start() { this.state = 'count'; }
  progress(e) { return clamp(e.prog / this.total, 0, 1); }
}
