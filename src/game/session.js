// One play session: builds the cars and rules for a mode, reacts to simulation events, decides the outcome.
import { clamp, clamp01, damp, lerp, RNG } from '../core/math.js';
import { Vehicle } from '../sim/vehicle.js';
import { CAR } from '../sim/carspecs.js';
import { Race } from '../sim/race.js';
import { Traffic } from '../sim/traffic.js';
import { Police, HEAT } from '../sim/police.js';
import { tuneTo, classOf, fieldFor, newForm, adaptPace } from '../sim/balance.js';
import { Driver } from '../ai/driver.js';
import { RIVALS, RIVAL } from '../ai/rivals.js';
import { save, persist, lookOf } from './save.js';
import { Replay } from './replay.js';
import { buildRaceSet, buildBeacons, ghostMaterial, mkGate } from '../gfx/gates.js';
import { MODES } from './modes.js';
import { TIMES } from '../gfx/shared.js';
import { carGeometry } from '../gfx/carview.js';
import { restoreProp } from '../gfx/furniture.js';
import { fmt, ord } from '../ui/hud.js';
import * as THREE from 'three';

export const WEATHER = { dry: { name: 'Clear', wet: 0.28, rain: 0 }, damp: { name: 'After rain', wet: 0.62, rain: 0 }, rain: { name: 'Downpour', wet: 1, rain: 1 } };
const COP_LOOK = { color: '#0b0c0e', accent: '#e8eaec', finish: 'gloss', rim: '#2a2b2d', deform: true, plate: 'HBPD' };

export class Session {
    constructor(t, e) {
      this.game = t, this.cfg = e;
      let { world: n, stage: i, net: s } = t;
      this.world = n, this.stage = i, this.rng = new RNG(Math.random() * 1e9 | 0), this.t = 0, this.state = "intro", this.objects = [], this.replay = new Replay(), this.markers = [], this.sub = "", this.clockText = "", this.lapText = "", this.over = null, this.band = 0, this.hud = t.hud, this.hud.boardT = 0, this.missCombo = 0, this.missT = 0, this.mapTarget = null, this.stats = { misses: 0, bestMissCombo: 0, topSpeed: 0, bestDrift: 0 };
      for (let h of n.props.flying) restoreProp(h);
      i.clearCars(), n.clear();
      let a = WEATHER[e.weather] || WEATHER.damp;
      i.timeId = e.time || save.settings.time, i.setWeather(a.wet, a.rain), n.wet = i.timeId === "day" && !a.rain ? a.wet * 0.35 : a.wet * 0.8;
      let o = CAR[e.car || save.car];
      this.look = lookOf(o.id);
      let l = this.player = new Vehicle(o, { id: "player", name: "YOU" });
      l.stab = save.settings.assist ? 1 : 0.55, n.player = l, ["pursuit", "roam"].includes(e.mode) ? this.openWorld() : this.raceSetup(), this.traffic = this.traffic || null, i.rig.mode = t.camMode || "chase", i.rig.cut = true, i.rig.spot = null, i.rig.yaw = l.heading;
      for (let h of n.vehicles) h.prev = null;
      this.introShown = false;
    }
    introInfo() {
      let e = this.cfg, m = e.mode, tr2 = this.track, wx2 = (WEATHER[e.weather] || WEATHER.damp).name, tm2 = (TIMES[this.stage.timeId] || TIMES.night).name, t = [];
      if (m === "pursuit") return { mode: "Police Pursuit", title: "Halden Bay Streets", sub: "Break line of sight and vanish before units box you in.", tags: [`Heat ${e.heat || 2}`, wx2, tm2] };
      let laps = this.race?.laps || 1, riv = this.rivals?.length || 0;
      if (m === "elimination") return { mode: "Elimination", title: tr2.name, sub: "Every 28 seconds the last car is knocked out. Be the last driver standing.", tags: [`${riv + 1} Racers`, "Knockout", wx2, tm2] };
      if (m === "checkpoint") return { mode: "Checkpoint Blitz", title: tr2.name, sub: "Thread glowing street gates through traffic before the clock hits zero.", tags: [`${this.cp?.gates.length || 8} Gates`, e.traffic === 2 ? "Busy traffic" : e.traffic ? "Light traffic" : "Clear roads", wx2] };
      if (m === "speedtrap") return { mode: "Speed Trap", title: tr2.name, sub: "Hit every radar gate flat out. Highest combined trap speed wins.", tags: [`${this.traps?.list.length || 5} Radar Traps`, `${riv + 1} Racers`, wx2] };
      if (m === "trial") t = [tr2.loop ? `${laps} ${laps === 1 ? "Lap" : "Laps"}` : "Sprint", `Gold ${fmt(this.targets[0])}`, wx2];
      else if (m === "rival") {
        let rv2 = this.rivals[0]?.r;
        t = ["1 vs 1", rv2 ? `vs ${rv2.name}` : "Duel", tr2.loop ? `${laps} ${laps === 1 ? "Lap" : "Laps"}` : "Sprint", wx2];
      } else if (m === "drift") t = [tr2.loop ? `${laps} ${laps === 1 ? "Lap" : "Laps"}` : "Sprint", `${riv + 1} Drifters`, "High Score Wins", wx2];
      else t = [tr2.loop ? `${laps} ${laps === 1 ? "Lap" : "Laps"}` : "Sprint", `${riv + 1} Racers`, wx2, tm2];
      return { mode: MODES[m]?.name || "Street Race", title: tr2.name, sub: tr2.def.blurb, tags: t };
    }
    raceSetup() {
      let { cfg: t, world: e, stage: n, game: i } = this, s = this.field = fieldFor(save.settings.difficulty, save.form || 0), a = this.track = i.track(t.track), o = t.mode;
      e.setGates(a.gateWalls);
      let laps = o === "elimination" ? 99 : t.laps ?? a.def.laps, l = this.race = new Race(e, { track: a, laps, mode: o, countdown: 3.4 }), h = t.rivals || [], c = i.memory, u = classOf(this.player.spec), f = [];
      h.forEach((g) => f.push(g));
      let d = o === "trial" || o === "checkpoint" ? 0 : o === "rival" ? 1 : Math.max(1, Math.round(f.length * (save.settings.difficulty > 1 ? 1 : 0.72)));
      f.splice(d, 0, null), this.rivals = [], f.forEach((g, m) => {
        if (!g) {
          e.add(this.player);
          let _ = l.addEntry(this.player, "YOU");
          _.color = "#fffaf0", _.id = "player", this.me = _;
          return;
        }
        let x = RIVAL[g], y = new Vehicle(CAR[x.car], { id: g, name: x.name });
        tuneTo(y, u, 0.86, s.edge), y.base = { p: y.powerMul, g: y.gripMul }, e.add(y);
        let v = l.addEntry(y, x.name);
        v.id = g, v.color = x.paint.glow;
        let M = new Driver(y, x, l, e, m + 1 + (Math.random() * 900 | 0));
        v.driver = M, M.base = x.skill * s.skill, M.skill = M.base, c.prime(g, M, "YOU"), o === "drift" && (M.forceDrift = true), M.hitHook = (_, S, E) => {
          _ === this.player && E && (c.hit(g, true), S.rel > 3 && this.talk(g, "hit", 0.6));
        }, this.rivals.push({ id: g, v: y, e: v, d: M, r: x });
      }), l.grid();
      for (let g of this.rivals) n.addCar(g.v, { ...g.r.paint, wheel: null, plate: g.r.name.slice(0, 7), deform: true });
      n.addCar(this.player, { ...this.look, kit: this.kit(), hero: true });
      let p = buildRaceSet(a, e.net);
      if (n.scene.add(p), this.objects.push(p), this.hud.setRoute(a), t.traffic > 0) {
        let g = new Set(a.legs.map((x) => x.e.idx)), m = new Map(a.legs.map((x) => [x.e.idx, x.rev ? -1 : 1]));
        this.traffic = new Traffic(e, { count: Math.round([0, 7, 14][t.traffic] * clamp(a.length / 2600, 0.8, 1.8)), allowed: g, sameWay: m, radius: 380 }), this.traffic.focus = this.player;
        for (let x = 0; x < this.traffic.target; x++) this.traffic.spawn(true);
      }
      if (t.police && (this.police = new Police(e, { auto: true, maxHeat: 3, seed: this.rng.int(1, 999), ...this.copHooks() }), this.police.target = this.player, this.copAt = this.rng.range(22, 48)), e.systems.push(l), this.traffic && e.systems.push(this.traffic), this.police && e.systems.push(this.police), o === "trial") {
        let g = Math.pow(1.5 / u.grip, 0.42) * Math.pow(0.42 / u.pw, 0.16), m = a.refTime * l.laps * g;
        this.targets = [m * 1.055 + 5.4, m * 1.12 + 5.8, m * 1.24 + 6.5], this.sub = `Gold ${fmt(this.targets[0])}`, this.loadGhost(), this.rec = [];
      } else if (o === "elimination") {
        this.elim = { timer: 35, interval: 28, max: 35, warn: 0, order: [] }, this.sub = "Knockout every 28s";
      } else if (o === "checkpoint") {
        let g = Math.pow(1.5 / u.grip, 0.42) * Math.pow(0.42 / u.pw, 0.16), diff = [1.34, 1.24, 1.15, 1.07][save.settings.difficulty] || 1.24, refSpd = a.length / Math.max(a.refTime, 1), cnt = clamp(Math.round(l.total / 520), 5, 16), gates = [];
        for (let k = 1; k <= cnt; k++) {
          let pr2 = k === cnt ? l.total : l.total * (k / cnt), seg = l.total / cnt, base = seg / refSpd * g;
          gates.push({ prog: pr2, s: pr2 % a.length, bonus: Math.max(7.5, base * (diff - 0.12) + 1.6) });
        }
        let initT = Math.max(15, l.total / cnt / refSpd * g * diff + 6), gm2 = mkGate([0.2, 1, 0.54]);
        n.scene.add(gm2), this.objects.push(gm2), gm2.placeAt(a, gates[0].s), this.cp = { gates, idx: 0, time: initT, max: Math.max(initT, 24), warn: 0, mesh: gm2 }, this.setMapTarget(a, gates[0].s, "#00e87b");
      } else if (o === "speedtrap") {
        let cnt = clamp(Math.round(l.total / 640), 4, 8), list = [];
        for (let k = 0; k < cnt; k++) {
          let p02 = k === 0 ? Math.min(260, l.total * 0.12) : l.total * (k / cnt) + 80, p12 = k === cnt - 1 ? l.total - 35 : l.total * ((k + 1) / cnt) - 60, bestP = (p02 + p12) * 0.5, bestV = -1;
          for (let st = 0; st <= 16; st++) {
            let pr2 = lerp(p02, p12, st / 16), idx = a.wrap(Math.round((pr2 % a.length + a.length) % a.length / a.ds));
            a.v[idx] > bestV && (bestV = a.v[idx], bestP = pr2);
          }
          list.push({ prog: bestP, s: bestP % a.length });
        }
        for (let en2 of l.entries) en2.trapIdx = 0, en2.trapTotal = 0, en2.trapSpeeds = [];
        let gm2 = mkGate([0.2, 0.86, 1]);
        n.scene.add(gm2), this.objects.push(gm2), gm2.placeAt(a, list[0].s), this.traps = { list, mesh: gm2 }, this.setMapTarget(a, list[0].s, "#00e5ff");
      }
      this.introT = o === "trial" ? 1.9 : 2.8;
    }
    setMapTarget(t, e, n) {
      let i = t.point((e % t.length + t.length) % t.length, 0, {});
      this.mapTarget = { x: i.x, z: i.z, color: n };
    }
    kit() {
      return this.look.spoiler && this.look.spoiler !== "stock" ? { spoiler: this.look.spoiler } : null;
    }
    openWorld() {
      let { cfg: t, world: e, stage: n, game: i } = this, s = e.net, a = this.player;
      e.setGates(null);
      let o = t.spawn || (t.mode === "pursuit" ? ["c4r4", "c5r4", 90] : ["c3r4", "S3a", 24]), l = s.edges.find((m) => m.a === o[0] && m.b === o[1] || m.b === o[0] && m.a === o[1]), h = l.a !== o[0], c = h ? l.len - o[2] : o[2], [u, f] = s.polyAt(l, c), [d, p] = s.polyAt(l, c + (h ? -3 : 3)), g = Math.atan2(p - f, d - u);
      a.place(u - Math.sin(g) * 3.6, s.heightAt(l, c), f + Math.cos(g) * 3.6, g, 0), e.add(a), n.addCar(a, { ...this.look, kit: this.kit(), hero: true }), this.hud.setRoute(null), this.traffic = new Traffic(e, { count: [0, 22, 36][t.traffic ?? 1], cops: t.mode === "roam" ? 3 : 0, radius: 340 }), this.traffic.focus = a;
      for (let m = 0; m < this.traffic.target; m++) this.traffic.spawn(true);
      if (this.police = new Police(e, { auto: t.mode === "roam", maxHeat: 5, seed: this.rng.int(1, 999), ...this.copHooks() }), this.police.target = a, e.systems.push(this.traffic, this.police), this.introT = t.mode === "pursuit" ? 2.2 : 1, t.mode === "roam") {
        this.markers = i.trackDefs.map((x) => {
          let y = s.nodeById.get(x.nodes[0]);
          return { x: y.x, z: y.z, y: y.h, def: x };
        });
        let m = buildBeacons(this.markers);
        n.scene.add(m), this.objects.push(m);
      }
    }
    copHooks() {
      return { onSpawn: (t, e) => this.stage.addCar(t, { ...COP_LOOK, model: e }), onRemove: (t) => this.stage.removeCar(t) };
    }
    loadGhost() {
      let t = `${this.cfg.track}:${this.race.laps}`, e = save.records[t];
      if (!e || !Array.isArray(e.ghost) || e.ghost.length < 8) return;
      let carId = CAR[e.car] ? e.car : "kitsune", n = carGeometry(carId, 1), i = new THREE.Mesh(n.body, ghostMaterial());
      i.frustumCulled = false, i.renderOrder = 6, i.visible = false, i.disposeAll = () => i.material.dispose(), this.stage.scene.add(i), this.objects.push(i), this.ghost = { m: i, d: e.ghost, spec: CAR[carId] };
    }
    moveGhost() {
      let t = this.ghost;
      if (!t || this.race.state !== "run") return;
      let e = this.race.clock * 10, n = Math.floor(e), i = e - n, s = t.d.length / 4, a = clamp(n, 0, s - 1) * 4, o = clamp(n + 1, 0, s - 1) * 4, l = (f) => lerp(t.d[a + f], t.d[o + f], i) / 100, h = t.d[a + 3] / 100, c = t.d[o + 3] / 100;
      c - h > 3 && (c -= 6.2832), c - h < -3 && (c += 6.2832);
      let u = lerp(h, c, i);
      t.m.position.set(l(0), l(1), l(2)), t.m.rotation.set(0, -u, 0), t.m.visible = n < s - 1;
    }
    talk(t, e, n = 1) {
      if (Math.random() > n || this.t - (this.lastTalk ?? -9) < 4) return;
      let i = this.game.memory.line(t, e, this.t);
      i && (this.lastTalk = this.t, this.hud.radio(RIVAL[t].name, RIVAL[t].paint.glow, i), this.game.audio?.radio());
    }
    update(t) {
      this.t += t;
      let { world: e, player: n, hud: i, race: s } = this, a = this.game;
      n.speed * 3.6 > this.stats.topSpeed && (this.stats.topSpeed = n.speed * 3.6), this.missT > 0 && (this.missT -= t, this.missT <= 0 && (this.missCombo = 0));
      if (this.state === "intro" && !this.introShown && this.cfg.mode !== "roam") this.introShown = true, i.intro(this.introInfo());
      if (this.state === "intro" && this.t > this.introT) {
        this.state = "run", this.stage.rig.cut = true, i.intro(null);
        if (s) {
          s.start();
          let o = this.rivals && this.rivals.length ? this.rivals[Math.floor(Math.random() * this.rivals.length)] : null;
          if (o) {
            let l = a.memory.opener(o.id);
            l && (i.radio(o.r.name, o.r.paint.glow, l), this.lastTalk = this.t);
          }
        }
      }
      if (s) {
        let o = s.state === "count" ? Math.ceil(s.count) : null, cd2 = s.state === "count" && s.count <= 3 ? o : s.state === "run" && s.clock < 0.95 ? 0 : null;
        i.countdown(cd2, s.state === "count" && s.count <= 3 ? "Hold gas just before green for Launch Boost" : ""), o !== this.beep && o !== null && o <= 3 && (this.beep = o, a.audio?.beep(false)), s.state === "count" && n.throttle > 0.5 && !this.revT && (this.revT = s.count), n.throttle < 0.2 && (this.revT = 0), this.pace(t), this.moveGhost(), this.rec && s.state === "run" && this.rec.length / 4 < s.clock * 10 && !this.me.finished && this.rec.push(...[n.px, n.py - n.spec.cg, n.pz, n.heading].map((h) => Math.round(h * 100)));
        let l = this.me;
        i.warn(!l.finished && !this.over && l.wrongT > 1.1 && n.speed > 3 ? "Wrong way" : null), this.police && !this.police.active && this.copAt && s.state === "run" && s.clock > this.copAt && (this.copAt = 0, this.police.start(1)), this.coach(t, l, s), this.cfg.mode === "elimination" && this.updateElim(t), this.cfg.mode === "checkpoint" && this.updateCheckpoint(t), this.cfg.mode === "speedtrap" && this.updateSpeedTrap(t), l.finished && !this.over && this.finishRace(), this.cfg.mode === "drift" && (this.sub = `${Math.round((n.driftScore || 0) + (n.driftChain || 0)).toLocaleString("en-US")} pts`);
      } else this.openUpdate(t);
      (n.upset > 2.2 || n.py < -12) && this.resetPlayer(), this.replayOn = s ? s.state === "run" || s.state === "over" : this.cfg.mode === "pursuit", this.replayOn && this.state !== "done" && this.replay.record(t, e.vehicles, this.traffic), this.over && this.state !== "done" && (this.over.t -= t, this.over.t <= 0 && (this.state = "done", i.finishBanner(null), a.showResults(this.over.data)));
    }
    updateElim(t) {
      let e = this.elim, s = this.race, i = this.hud;
      if (!e || this.over) return;
      let act = s.order.filter((x) => !x.eliminated);
      if (s.state !== "run") {
        i.modeBox({ kicker: "ELIMINATION", val: `0:${Math.ceil(e.timer).toString().padStart(2, "0")}`, sub: `${act.length} racers left`, bar: 1 });
        return;
      }
      e.timer = Math.max(0, e.timer - t);
      let last = act[act.length - 1], danger = last === this.me, sec = Math.ceil(e.timer);
      sec <= 5 && sec > 0 && sec !== e.warn && (e.warn = sec, this.game.audio?.tickWarn(danger));
      let mm2 = Math.floor(e.timer / 60), ss2 = (e.timer % 60).toFixed(1).padStart(4, "0");
      i.modeBox({ kicker: danger ? "DANGER \xB7 LAST PLACE" : "NEXT KNOCKOUT", val: `${mm2}:${ss2}`, sub: `${act.length} of ${s.entries.length} remaining`, bar: e.timer / e.max, state: danger ? "danger" : e.timer < 8 ? "warn" : "" });
      if (e.timer <= 0) {
        let out = act[act.length - 1];
        out.eliminated = true, out.elimOrder = e.order.length + 1, out.elimTime = s.clock, e.order.unshift(out), e.warn = 0;
        if (out === this.me) {
          this.finishElim(false, act.length);
          return;
        }
        out.v.ghost = 999, out.v.ai = null, out.driver = null, out.v.throttle = 0, out.v.brake = 0.8, out.v.handbrake = 0.6, out.v.nitro = false, out.v.steer = 0;
        let left = act.length - 1;
        this.game.audio?.tickWarn(true), i.call(`${out.name} ELIMINATED`, left > 1 ? `${left} racers left` : "Final showdown", "cop"), i.feed(`${out.name} knocked out`, `${left} left`, "bad");
        if (left <= 1) {
          this.finishElim(true, 1);
          return;
        }
        e.timer = e.interval, e.max = e.interval;
      }
    }
    finishElim(t, e) {
      let s = this.race, i = this.me;
      i.finished || (i.finished = true, i.time = s.clock);
      let finT = i.time;
      this.game.slowmo(1.15, true), this.game.audio?.finish(t), this.stage.pipe.fx.flash = 0.32;
      let d = new Driver(this.player, { ...RIVAL.atlas, skill: 0.8 }, s, this.world, 3);
      d.entryFix = true, i.driver = d, this.player.entry = i, this.police && this.police.active && this.police.clear(), this.police && (this.police.paused = true);
      let surv = s.order.filter((x) => !x.eliminated), all = [...surv, ...this.elim.order], list = all.map((p, idx) => ({ id: p.id, name: p.name, color: p.color, me: p === i, place: idx + 1, out: !!p.eliminated, time: p.elimTime || finT }));
      save.stats.races++, t && save.stats.wins++, save.form = newForm(save.form || 0, e, list.length), list.length > 1 && this.game.memory.settle(list.filter((p) => !p.me), e), persist(), this.hud.modeBox(null), this.hud.finishBanner(t ? "LAST CAR STANDING" : "ELIMINATED", t ? `Survived ${fmt(finT)}` : `Knocked out in ${ord(e)} place`, !t), this.stage.rig.mode = "cinema", this.stage.rig.spot = null, this.over = { t: 3.4, data: { kind: "elimination", mode: "elimination", won: t, place: e, list, time: finT, track: s.track.name, stats: this.runStats() } };
    }
    updateCheckpoint(t) {
      let c = this.cp, s = this.race, i = this.hud;
      if (!c || this.over) return;
      let g = c.gates[c.idx], dist = g ? Math.max(0, Math.round(g.prog - this.me.prog)) : 0;
      if (s.state !== "run") {
        i.modeBox({ kicker: "CHECKPOINT BLITZ", val: fmt(c.time), sub: `GATE 1 / ${c.gates.length} \xB7 ${dist} m`, bar: 1 });
        return;
      }
      c.time = Math.max(0, c.time - t);
      let sec = Math.ceil(c.time);
      sec <= 5 && sec > 0 && sec !== c.warn && (c.warn = sec, this.game.audio?.tickWarn(sec <= 2)), i.modeBox({ kicker: "TIME LEFT", val: fmt(c.time), sub: `GATE ${Math.min(c.idx + 1, c.gates.length)} / ${c.gates.length} \xB7 ${dist} m`, bar: clamp01(c.time / c.max), state: c.time < 5 ? "danger" : c.time < 10 ? "warn" : "" });
      if (g && this.me.prog >= g.prog) {
        c.idx++, c.warn = 0;
        if (c.idx >= c.gates.length) {
          c.mesh.visible = false, this.mapTarget = null, this.me.finished || s.finish(this.me), this.finishCheckpoint(true);
          return;
        }
        let add = g.bonus;
        c.time = Math.min(38, c.time + add), c.max = Math.max(c.max, c.time), this.game.audio?.gate(), this.stage.pipe.fx.flash = 0.22, i.modePop(`+${add.toFixed(1)}s`), i.call(`CHECKPOINT ${c.idx} / ${c.gates.length}`, `+${add.toFixed(1)}s extended`, "good"), c.mesh.placeAt(s.track, c.gates[c.idx].s), this.setMapTarget(s.track, c.gates[c.idx].s, "#00e87b");
      }
      if (c.time <= 0) {
        c.mesh.visible = false, this.mapTarget = null, this.finishCheckpoint(false);
      }
    }
    finishCheckpoint(t) {
      let s = this.race, i = this.me, c = this.cp;
      i.finished || (i.finished = true, i.time = s.clock);
      let finT = i.time;
      this.game.slowmo(1.1, true), this.game.audio?.finish(t), this.stage.pipe.fx.flash = t ? 0.35 : 0.18;
      if (t) {
        let d = new Driver(this.player, { ...RIVAL.atlas, skill: 0.8 }, s, this.world, 3);
        d.entryFix = true, i.driver = d, this.player.entry = i;
      } else this.player.frozen = true;
      this.police && this.police.active && this.police.clear(), this.police && (this.police.paused = true);
      let key = `cp:${this.cfg.track}:${s.laps}`, prev = save.records[key], rec = t && (!prev || finT < prev.time);
      rec && (save.records[key] = { time: finT, car: this.player.spec.id, left: c.time }), save.stats.races++, t && save.stats.wins++, persist();
      let grade = !t ? "DNF" : c.time >= 18 ? "S" : c.time >= 10 ? "A" : c.time >= 4 ? "B" : "C";
      this.hud.modeBox(null), this.hud.finishBanner(t ? "ALL GATES CLEARED" : "TIME EXPIRED", t ? `${fmt(finT)} \xB7 ${c.time.toFixed(1)}s spare` : `Cleared ${c.idx} of ${c.gates.length} gates`, !t), this.stage.rig.mode = "cinema", this.stage.rig.spot = null, this.over = { t: 3.4, data: { kind: "checkpoint", mode: "checkpoint", won: t, cleared: c.idx, total: c.gates.length, left: c.time, time: finT, record: rec, grade, track: s.track.name, stats: this.runStats() } };
    }
    updateSpeedTrap(t) {
      let tr2 = this.traps, s = this.race, i = this.hud;
      if (!tr2 || this.over) return;
      let mul = i.mph ? 0.621371 : 1, unit = i.mph ? "mph" : "km/h";
      if (s.state === "run") {
        for (let en2 of s.entries) {
          for (; en2.trapIdx < tr2.list.length && en2.prog >= tr2.list[en2.trapIdx].prog; ) {
            let spd = Math.round(en2.v.speed * 3.6);
            en2.trapSpeeds.push(spd), en2.trapTotal += spd, en2.trapIdx++;
            if (en2 === this.me) {
              this.stage.pipe.fx.flash = 0.42, this.game.audio?.trap();
              let bestAt = Math.max(...s.entries.map((x) => x.trapSpeeds[en2.trapIdx - 1] || 0)), isFast = spd >= bestAt;
              i.call(`TRAP ${en2.trapIdx} / ${tr2.list.length}`, `${Math.round(spd * mul)} ${unit}${isFast ? " \xB7 FASTEST!" : ""}`, isFast ? "best" : "good"), i.feed(`Speed Trap #${en2.trapIdx}`, `${Math.round(spd * mul)} ${unit}`, isFast ? "best" : "nos");
              if (en2.trapIdx < tr2.list.length) tr2.mesh.placeAt(s.track, tr2.list[en2.trapIdx].s), this.setMapTarget(s.track, tr2.list[en2.trapIdx].s, "#00e5ff");
              else tr2.mesh.visible = false, this.mapTarget = null;
            }
          }
        }
      }
      let nxt = tr2.list[this.me.trapIdx], dist = nxt ? Math.max(0, Math.round(nxt.prog - this.me.prog)) : Math.max(0, Math.round(s.total - this.me.prog));
      i.modeBox({ kicker: "COMBINED SPEED", val: `${Math.round(this.me.trapTotal * mul)} ${unit}`, sub: nxt ? `TRAP ${this.me.trapIdx + 1} / ${tr2.list.length} \xB7 ${dist} m` : `FINISH LINE \xB7 ${dist} m`, bar: this.me.trapIdx / tr2.list.length });
    }
    runStats() {
      let mul = this.hud.mph ? 0.621371 : 1, unit = this.hud.mph ? "mph" : "km/h";
      return { top: `${Math.round(this.stats.topSpeed * mul)} ${unit}`, misses: this.stats.misses, drift: Math.round(this.stats.bestDrift) };
    }
    coach(t, e, n) {
      let i = this.player, s = this.hud, a = this.game.touch.has, o = n.state === "run" && !e.finished, l = save.settings.hints && save.stats.races < 3 && !a, h = this.tips ||= { done: save.tips || (save.tips = {}), t: 0, stuck: 0 };
      if (h.stuck = o && n.clock > 4 && i.speed < 2.5 && i.throttle + i.brake > 0.3 ? h.stuck + t : 0, h.stuck > 2 || h.stuck > 0 && h.on === "reset") return h.on = "reset", s.prompt(a ? "<b>Stuck?</b> Tap Reset" : "<kbd>R</kbd><b>Back on the road</b>", true);
      if (h.on === "reset" && (h.on = null, s.prompt(null)), h.on) {
        h.t -= t, h.t <= 0 && (h.on = null, s.prompt(null));
        return;
      }
      if (!l) return;
      let c = (u, f, d) => h.done[u] ? false : (h.done[u] = 1, persist(), h.on = u, h.t = d, s.prompt(f, true), true);
      n.state === "count" ? c("drive", "<kbd>W</kbd><kbd>S</kbd><b>Gas and brake</b><kbd>A</kbd><kbd>D</kbd><b>Steer</b>", 5) : o && n.clock > 6 && i.nos > 0.3 && i.speed > 24 && Math.abs(i.gLat) < 0.25 ? c("nos", "<kbd>Shift</kbd><b>Nitrous</b>", 4.5) || n.clock > 18 && c("look", "<kbd>C</kbd><b>Change camera</b>", 4) : o && n.clock > 12 && i.speed > 15 && Math.abs(i.gLat) > 0.75 && c("drift", "<kbd>Space</kbd><b>Drift to refill nitrous</b>", 4.5);
    }
    pace(t) {
      if (this.band -= t, this.band > 0 || !this.rivals || this.race.state !== "run") return;
      this.band = 0.4;
      let e = this.field, n = this.me;
      if (adaptPace(this.rivals.filter((x) => !x.e.eliminated), n, this.player, e), this.cfg.mode !== "elimination" && this.race.laps > 1 && !this.lastLap && n.lap === this.race.laps - 1) {
        this.lastLap = true, this.hud.call("Final lap", "Push to the line", "good"), this.game.audio.finale();
        let i = this.rivals.filter((s) => !s.e.eliminated && Math.abs(s.e.prog - n.prog) < 60)[0] || this.rivals.find((s) => !s.e.eliminated);
        i && this.talk(i.id, "last");
      }
    }
    openUpdate() {
      let t = this.player, e = this.police, n = this.hud;
      if (this.cfg.mode === "pursuit") this.state === "run" && !this.began && (this.began = true, e.start(this.cfg.heat || 2)), this.clockText = fmt(e.time), this.lapText = `Damage to the state $${Math.round(e.cost).toLocaleString("en-US")}`, this.sub = `${e.smashed} units wrecked`;
      else {
        this.clockText = "", this.lapText = "";
        let i = null;
        for (let s of this.markers) Math.hypot(s.x - t.px, s.z - t.pz) < 30 && Math.abs(s.y - t.py) < 6 && (i = s);
        this.nearMarker = e.active ? null : i, n.prompt(this.nearMarker ? `<b>${i.def.name}</b><kbd>Enter</kbd> to race here` : null), e.spotted && !e.active ? n.warn("Patrol is watching", "caution") : n.warn(null);
      }
    }
    resetPlayer() {
      if (this.state !== "run" || this.over || this.race && this.race.state !== "run") return;
      let t = this.player, e = this.world;
      if (this.race && !this.me.finished) {
        let n = this.race.track, i = this.me;
        e.respawn(t, n, clamp(i.s, n.loop ? 0 : 12, n.length), clamp(n.at(n.line, i.s), -2.5, 2.5), 11);
      } else {
        let n = e.net, i = null, s = 1e9;
        for (let u of n.edges) for (let f of u.pts) {
          let d = (f.x - t.px) ** 2 + (f.z - t.pz) ** 2 + (Math.abs(f.h - t.py) > 5 ? 400 : 0);
          d < s && (s = d, i = [f, u]);
        }
        let [a, o] = i, l = Math.atan2(-a.nx, a.nz), h = Math.cos(l - t.heading) > 0, c = o.T.median > 0 ? o.hw * 0.5 : 3;
        t.place(a.x + a.nx * (h ? c : -c), a.h, a.z + a.nz * (h ? c : -c), h ? l : l + Math.PI, 8), t.ghost = 1.5;
      }
      t.prev = null, this.stage.rig.cut = true, this.stage.pipe.cut = true;
    }
    event(t) {
      (t.type === "wall" || t.type === "car") && (t.a === this.player || t.b === this.player) && t.rel > 13 && !this.over && this.game.slowmo(0.6);
      let e = this.player, n = this.hud, i = this.game.audio;
      if (this.stage.event(t, e), i?.event(t, e, this.stage.rig.cam), t.type === "go") i?.beep(true), this.stage.pipe.fx.flash = 0.18, this.revT && this.revT < 0.8 && this.revT > 0.04 && (e.addNos(0.32), e.vx += e.fx * 3.6, e.vz += e.fz * 3.6, this.stage.pipe.fx.flash = 0.3, n.call("PERFECT LAUNCH", "Nitrous boost awarded", "nos"));
      else if (t.type === "miss" && t.a === e) {
        this.stats.misses++, this.missCombo = this.missT > 0 ? this.missCombo + 1 : 1, this.missT = 3.8, this.stats.bestMissCombo = Math.max(this.stats.bestMissCombo, this.missCombo), this.missCombo > 1 && e.addNos(Math.min(0.08, 0.02 * this.missCombo));
        let lbl = t.gap < 0.45 ? "RAZOR MISS" : t.on ? "ONCOMING MISS" : "NEAR MISS";
        n.missBadge(lbl, this.missCombo, t.on || t.gap < 0.45), n.feed(this.missCombo > 1 ? `${lbl} \xD7${this.missCombo}` : lbl, "+N\u2082O", "nos"), i?.miss(this.missCombo, t.on), this.stage.pipe.fx.flash = Math.max(this.stage.pipe.fx.flash, 0.11);
      } else if (t.type === "drift" && t.a === e) save.stats.drift = Math.max(save.stats.drift, t.pts), this.stats.bestDrift = Math.max(this.stats.bestDrift, t.pts), n.driftEvent("bank", t.pts), n.feed("Drift banked", `+${t.pts.toLocaleString("en-US")}`, "nos");
      else if (t.type === "driftfail" && t.a === e) n.driftEvent("lost", 0), n.feed("Drift lost", "", "bad");
      else if (t.type === "pass" && this.race) {
        if (t.a === e && t.b) {
          n.feed(`Passed ${t.b.name}`, "+N\u2082O", "good");
          let a = this.rivals.find((o) => o.v === t.b);
          a && (this.game.memory.side(a.id, e.entry.d - a.e.d), this.talk(a.id, "passed", 0.4));
        } else if (t.b === e) {
          n.feed(`${t.a.name} passed you`, "", "bad");
          let a = this.rivals.find((o) => o.v === t.a);
          a && this.talk(a.id, "pass", 0.45);
        }
      } else if (t.type === "lap" && t.a === e && this.cfg.mode !== "elimination") {
        let s = Math.min(...t.entry.lapTimes), isBest = t.entry.lapTimes.length > 1 && t.time <= s;
        n.call(fmt(t.time), isBest ? "Best lap" : `Lap ${t.lap}`, isBest ? "best" : t.time <= s ? "good" : "");
      } else t.type === "prop" && t.a === e && t.kind === "lamp" ? n.feed("City property", `-$${this.rng.int(4, 9)}00`, "bad") : t.type === "police" && this.copEvent(t);
    }
    copEvent(t) {
      let e = this.hud, n = this.game.audio, i = this.police;
      n?.police(t.what), this.cfg.mode === "roam" && (t.what === "pursuit" ? n?.scene("chase") : (t.what === "escaped" || t.what === "busted") && n?.scene("roam")), t.what === "wrecked" && this.game.slowmo(0.75), t.what === "pursuit" ? e.call("Pursuit", HEAT[t.heat].name, "cop") : t.what === "heat" ? e.call(`Heat ${t.heat}`, HEAT[t.heat].name, "cop") : t.what === "lost" ? e.call("Out of sight", "Stay hidden until it cools", "good") : t.what === "found" ? e.call("Spotted", "", "cop") : t.what === "roadblock" ? e.feed("Roadblock ahead", "", "bad") : t.what === "wrecked" ? (e.feed("Unit wrecked", "+N\u2082O", "good"), this.player.addNos(0.2)) : t.what === "escaped" ? (save.stats.escapes++, e.call("Escaped", fmt(t.time), "good"), this.cfg.mode === "pursuit" && (e.modeBox(null), e.finishBanner("ESCAPED", fmt(t.time), false), this.over = { t: 2.6, data: { kind: "pursuit", won: true, time: t.time, cost: t.cost, smashed: i.smashed, blocks: i.blocks, heat: t.heat, stats: this.runStats() } }), persist()) : t.what === "busted" && (save.stats.busts++, e.call("Busted", "", "cop"), this.player.frozen = true, e.modeBox(null), e.finishBanner("BUSTED", "Pursuit ended", true), this.over = { t: 2.6, data: { kind: "pursuit", won: false, time: t.time, cost: t.cost, smashed: i.smashed, blocks: i.blocks, heat: t.heat, stats: this.runStats() } }, persist());
    }
    finishRace() {
      if (this.cfg.mode === "checkpoint") return this.finishCheckpoint(true);
      if (this.cfg.mode === "elimination") return this.finishElim(true, 1);
      let t = this.race, e = this.me, n = this.cfg, i = n.mode === "drift", stM = n.mode === "speedtrap";
      if (i) {
        for (let p of t.entries) if (p.v.driftChain > 0) {
          p.v.driftScore = (p.v.driftScore || 0) + p.v.driftChain;
          let pts = Math.round(p.v.driftChain);
          p === e && (save.stats.drift = Math.max(save.stats.drift, pts), this.stats.bestDrift = Math.max(this.stats.bestDrift, pts)), p.v.driftChain = 0, p.v.driftTime = 0;
        }
      }
      n.mode !== "trial" && this.game.slowmo(1.15, true), this.stage.pipe.fx.flash = 0.34;
      let s = new Driver(this.player, { ...RIVAL.atlas, skill: 0.8 }, t, this.world, 3);
      s.entryFix = true, e.driver = s, this.player.entry = e, this.police && this.police.active && this.police.clear(), this.police && (this.police.paused = true);
      if (stM && this.traps) {
        this.traps.mesh.visible = false, this.mapTarget = null;
        for (let p of t.entries) for (; p.trapIdx < this.traps.list.length; ) {
          let avg = p.trapSpeeds.length ? p.trapTotal / p.trapSpeeds.length : Math.max(150, Math.round(p.v.speed * 3.6));
          p.trapSpeeds.push(Math.round(avg)), p.trapTotal += Math.round(avg), p.trapIdx++;
        }
      }
      let a = (p) => p.finished ? p.time : t.clock + Math.max(0, t.total - p.prog) / Math.max(22, (p.prog + 100) / Math.max(t.clock, 1)), o = t.entries.map((p) => ({ id: p.id, name: p.name, color: p.color, time: a(p), best: Math.min(...p.lapTimes, 1 / 0), me: p === e, pts: Math.round(p.v.driftScore || 0), trap: Math.round(p.trapTotal || 0), traps: p.trapSpeeds || [] }));
      o.sort((p, g) => i ? g.pts - p.pts : stM ? g.trap - p.trap : p.time - g.time), o.forEach((p, g) => p.place = g + 1);
      let l = o.find((p) => p.me).place, h = stM ? `st:${n.track}:${t.laps}` : `${n.track}:${t.laps}`, c = save.records[h], u = stM ? !c || e.trapTotal > (c.trap || 0) : !i && (!c || e.time < c.time);
      u && (save.records[h] = stM ? { trap: e.trapTotal, car: this.player.spec.id, time: e.time } : { time: e.time, car: this.player.spec.id, best: Math.min(...e.lapTimes, 1 / 0), ghost: this.rec && this.rec.length < 14e3 ? this.rec : c?.ghost || null }), save.stats.races++, l === 1 && o.length > 1 && save.stats.wins++, o.length > 1 && !i && (save.form = newForm(save.form || 0, l, o.length)), o.length > 1 && this.game.memory.settle(o.filter((p) => !p.me), l);
      let f = this.targets ? this.targets.findIndex((p) => e.time <= p) : -1;
      persist();
      let d = this.rivals && this.rivals.length ? this.rivals.find((p) => p.e.pos === (l === 1 ? 2 : 1)) || this.rivals[0] : null, mul = this.hud.mph ? 0.621371 : 1, unit = this.hud.mph ? "mph" : "km/h", won = n.mode === "trial" ? f >= 0 : l === 1;
      this.game.audio?.finish(won), this.hud.modeBox(null), this.hud.finishBanner(n.mode === "trial" ? ["GOLD MEDAL", "SILVER MEDAL", "BRONZE MEDAL"][f] || "FINISHED" : stM ? l === 1 ? "SPEED KING" : `FINISHED ${ord(l).toUpperCase()}` : l === 1 ? "VICTORY" : `FINISHED ${ord(l).toUpperCase()}`, stM ? `${Math.round(e.trapTotal * mul)} ${unit} total` : i ? `${Math.round(e.v.driftScore || 0).toLocaleString("en-US")} pts` : fmt(e.time), !won && l > 3), d && this.talk(d.id, l === 1 ? "lose" : "win"), this.stage.rig.mode = "cinema", this.stage.rig.spot = null, this.over = { t: 3.4, data: { kind: "race", mode: n.mode, list: o, place: l, time: e.time, best: Math.min(...e.lapTimes, 1 / 0), record: u, medal: f, targets: this.targets, track: this.race.track.name, traps: e.trapSpeeds || [], stats: this.runStats(), quote: d ? { name: d.r.name, color: d.r.paint.glow, text: this.game.memory.line(d.id, l === 1 ? "lose" : "win", this.t + 99) } : null } };
    }
    dispose() {
      for (let t of this.objects) this.stage.scene.remove(t), t.disposeAll ? t.disposeAll() : (t.dispose?.(), t.geometry?.dispose(), t.material?.dispose?.());
      this.objects.length = 0, this.replay && (this.replay.frames.length = 0, this.replay.cars = null), this.hud.prompt(null), this.hud.warn(null), this.hud.countdown(null), this.hud.intro(null), this.hud.finishBanner(null), this.hud.modeBox(null);
    }
  }
export { RIVALS };
