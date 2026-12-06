// Owns the loop, the screens and the hand-over between menus, sessions and replays.
import { clamp, clamp01, damp, lerp, RNG, wrapAngle } from '../core/math.js';
import { buildMap } from '../world/mapdata.js';
import { RoadNet } from '../world/roadnet.js';
import { City } from '../world/citygen.js';
import { Track, TRACKS } from '../world/track.js';
import { World, STEP } from '../sim/world.js';
import { Vehicle } from '../sim/vehicle.js';
import { CAR, CARS } from '../sim/carspecs.js';
import { RIVALS, RIVAL } from '../ai/rivals.js';
import { Memory } from '../ai/memory.js';
import { Driver } from '../ai/driver.js';
import { Input } from '../core/input.js';
import { Stage } from './stage.js';
import { Session } from './session.js';
import { save, persist, lookOf } from './save.js';
import { Hud } from '../ui/hud.js';
import { Menu } from '../ui/menu.js';
import { Touch } from '../ui/touch.js';
import { TrafficView } from '../gfx/trafficview.js';
import { loadSurfaces } from '../gfx/surfaces.js';
import { carGeometry, wheelGeometry } from '../gfx/carview.js';
import { GameAudio } from '../audio/audio.js';
import { U, TIMES } from '../gfx/shared.js';
import { WEATHER } from './session.js';
import { makePlateTexture } from '../gfx/carmaterial.js';

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

export class Game {
  constructor(canvas, ui) { this.canvas = canvas; this.ui = ui; this.mode = 'boot'; this.trackDefs = TRACKS; this.tracks = {}; this.acc = 0; this.last = 0; this.ft = []; this.paused = false; this.starting = false; this.camMode = 'chase'; this.memory = new Memory(save); this.rng = new RNG(Date.now() & 0xffffff); }

  async boot(say) {
    say('Surveying the streets', 0.05); await wait(30); this.net = new RoadNet(buildMap()); say('Waking the city', 0.14); await wait(10); this.city = new City(this.net);
    this.stage = new Stage(this.canvas, this.net, this.city, save.settings.quality); loadSurfaces().catch(() => { /* plain surfaces still work */ }); let i = 0; for (const s of this.stage.load()) { say(s, 0.2 + 0.05 * ++i); await wait(0); }
    this.world = new World(this.net); for (const p of this.city.props) this.world.props.add(p); this.tv = new TrafficView(this.stage.scene); for (const t of this.tv.prepare(['sedan', 'hatch', 'taxi', 'van', 'truck', 'bus', 'cruiser'])) { say(`Parking a ${t}`, (i += 0.6) * 0.05 + 0.2); await wait(0); }
    this.stage.extra.push((dt, cam) => this.tv.update(this.session?.replaying ? { cars: this.session.replay.cars || [] } : this.world.traffic, cam, this.stage));
    say('Warming your engine', 0.85); await wait(0); carGeometry(save.car, 0); this.audio = new GameAudio(save.settings); this.input = new Input(this.canvas); this.hud = new Hud(this.ui, this.net); this.menu = new Menu(this.ui, this); this.touch = new Touch(this.ui, this); this.applySettings();
    this.input.on.key = (k) => this.key(k); this.input.on.pad = (k, pad) => this.key(k, pad); this.input.on.drag = (dx, dy) => this.drag(dx, dy); this.input.on.wheel = (d) => { this.orbUser = true; this.orbD = clamp((this.orbD || 6.4) + d * 0.004, 4.4, 9); };
    say('Ready', 1); this.showroom(); this.menu.open('main'); this.stage.pipe.fx.fade = 1; this.last = performance.now(); requestAnimationFrame((t) => this.tick(t)); this.prebuild();
    const stir = () => { this.touched = performance.now(); }; stir(); for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'resize']) addEventListener(e, stir, { passive: true }); const wake = () => this.audio.wake(); for (const e of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown']) addEventListener(e, wake, { capture: true, passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden && this.audio.ctx) this.audio.wake(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'session' && !this.paused && !this.starting && this.session && !this.session.over) this.pause(true); });
  }
  /** Build the remaining car meshes in idle moments so races start instantly. */
  async prebuild() { const q = CARS.flatMap((c) => [1, 2, 0].map((l) => [c.id, l])); for (const [id, l] of q) { while (this.mode === 'session' && !this.paused) await wait(700); await wait(60); carGeometry(id, l); } }

  track(id) { return (this.tracks[id] ||= new Track(this.net, TRACKS.find((t) => t.id === id))); }
  applySettings() { const s = save.settings, st = this.stage; if (st.pipe.qName !== s.quality) st.pipe.setQuality(s.quality); st.pipe.fx.blur = s.blur * 0.9; if (st.timeId && st.timeId !== s.time) { st.setTime(s.time); if (this.session) { this.session.cfg.time = s.time; this.wetFor(this.session.cfg.weather, s.time); } } st.rig.shakeMul = s.shake; this.hud.mph = s.units === 'mph'; this.input.mouseSteer = s.mouse; this.audio.settings(s); st.pipe.dyn = s.adaptive ? Math.max(0.6, s.dyn || 0.85) : 1; if (this.session) this.session.player.stab = s.assist ? 1 : 0.55; persist(); }

  // ------------------------------------------------------------- showroom
  showroom(id = save.car) {
    this.session?.dispose(); this.session = null; this.mode = 'menu'; this.hud.show(false); this.touch.show(false); U.uPLc.value[0].setRGB(0, 0, 0); U.uPLc.value[3].setRGB(0, 0, 0); const { world, stage, net } = this; stage.clearCars(); world.clear(); world.setGates(null); stage.timeId = save.settings.time; stage.setWeather(0.72, 0);
    const v = (this.show = new Vehicle(CAR[id], { id: 'show' })), e = net.edges.find((q) => (q.a === 'c2r4' && q.b === 'c3r4')), s = e.len * 0.42, [x, z] = net.polyAt(e, s), [x2, z2] = net.polyAt(e, s + 3), h = Math.atan2(z2 - z, x2 - x); v.place(x, net.heightAt(e, s), z, h + Math.PI + 0.42, 0); this.street = h; v.frozen = true; world.add(v); for (let i = 0; i < 90; i++) v.step(STEP, net); v.prev = null;
    this.showView = stage.addCar(v, { ...lookOf(id), kit: this.kitOf(lookOf(id)) }); this.showView.headOn = 0.22; this.orb = this.orb ?? h + Math.PI - 0.12; this.orbV = 0; stage.rig.cut = true; stage.pipe.cut = true; stage.pipe.envInit = 0; stage.rig.mode = 'chase'; this.audio?.scene('menu');
  }
  kitOf(l) { return l.spoiler && l.spoiler !== 'stock' ? { spoiler: l.spoiler } : null; }
  restyle(rebuild = false) { const l = lookOf(this.show.spec.id); if (rebuild) { this.stage.removeCar(this.show); this.showView = this.stage.addCar(this.show, { ...l, kit: this.kitOf(l) }); this.showView.headOn = 0.22; } else { this.showView.setLook(l); this.showView.lod = -1; } }
  /** Roads dry out a little in daylight. */
  wetFor(weather, time) { const wx = WEATHER[weather] || WEATHER.damp; this.world.wet = time === 'day' && !wx.rain ? wx.wet * 0.35 : wx.wet * 0.8; }
  setPlate(text) { if (!this.showView) return; const t = makePlateTexture(text); this.showView.plate?.dispose(); this.showView.plate = t; this.showView.m.u.uPlate.value = t; this.showView.look.plate = text; }
  /** Each garage tab frames a different part of the car. */
  garageShot(tab) { const s = this.show; if (!s) return; const h = s.heading; this.orbUser = false; this.orbTarget = tab === 'wheels' ? h + 1.25 : tab === 'extras' ? h + Math.PI - 0.52 : h - 0.55; this.orbD = tab === 'wheels' ? 4.65 : tab === 'extras' ? 5.45 : 5.95; this.orbH = tab === 'wheels' ? 0.64 : tab === 'extras' ? 1.04 : 1.12; }
  drag(dx, dy) { if (this.mode === 'menu') { this.orbV = 0; this.orbTarget = null; this.orbUser = true; this.orb += dx * 0.006; this.orbH = clamp((this.orbH ?? 1.15) + dy * 0.006, 0.35, 3); this.idle = 4; } else if (this.session) { const l = this.stage.rig.look; l.x = clamp(l.x + dx * 0.005, -2.6, 2.6); l.y = clamp(l.y + dy * 0.003, -0.3, 0.8); l.t = 1.3; } }

  // ------------------------------------------------------------- sessions
  async start(cfg) {
    if (this.starting) return; this.starting = true; // a second click while loading must not start two sessions
    try {
      this.menu.close(); this.ui.classList.add('loading'); const L = this.menu.loading(cfg); await wait(60); cfg = { car: save.car, weather: 'damp', traffic: 1, police: false, ...cfg };
      if (cfg.mode === 'quick') { const t = this.rng.pick(['kanto', 'crown', 'canal', 'heights', 'tunnel', 'harbor']); cfg = { ...cfg, track: t, laps: t === 'harbor' ? 1 : 2, weather: this.rng.pick(['dry', 'damp', 'damp', 'rain']), traffic: 1, rivals: this.pickRivals(5) }; } else if (['street', 'drift', 'elimination', 'speedtrap'].includes(cfg.mode)) cfg.rivals ||= this.pickRivals(cfg.count ?? 8);
      const ids = new Set([cfg.car, ...(cfg.rivals || []).map((r) => RIVAL[r].car)]); let n = 0; for (const id of ids) { L(`${CAR[id].maker} ${CAR[id].name}`, ++n / (ids.size + 1)); await wait(0); for (const l of [1, 2, 0]) { carGeometry(id, l); wheelGeometry(id, null, l); } }
      if (cfg.mode === 'pursuit' || cfg.police || cfg.mode === 'roam') for (const t of ['cruiser', 'pursuit', 'heavy']) { carGeometry(t, 1); carGeometry(t, 2); await wait(0); }
      for (const c of U.uPLc.value) c.setRGB(0, 0, 0); this.session?.dispose(); this.cfg = cfg; this.session = new Session(this, cfg); this.mode = 'session'; this.paused = false; this.audio.pause(false); this.acc = 0; this.stage.pipe.cut = true; this.stage.pipe.envInit = 0; this.hud.show(true); this.touch.show(true); this.audio.scene(cfg.mode === 'roam' ? 'roam' : cfg.mode === 'pursuit' ? 'chase' : 'race'); this.mo = 1; this.moT = 0; this.menu.close(); this.last = performance.now();
    } finally { this.starting = false; this.ui.classList.remove('loading'); }
  }
  pickRivals(n) { const a = RIVALS.map((r) => r.id); for (let i = a.length - 1; i > 0; i--) { const j = this.rng.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } if (n < 8 && !a.slice(0, n).includes('sovereign') && this.rng.chance(0.5)) a[0] = 'sovereign'; return [...new Set(a)].slice(0, n); }
  showResults(d) { this.hud.show(false); this.touch.show(false); this.menu.results(d, this.session.cfg); }
  pause(v) { if (this.mode !== 'session' || this.starting || !this.session || this.session.over) return; this.paused = v; this.audio.pause(v); this.hud.el.classList.toggle('paused', !!v); if (v) this.menu.open('pause'); else this.menu.close(); const I = this.input; I.keys.clear(); I.mouse.b = 0; I.mouse.drag = null; const T = I.touch; T.steer = T.gas = T.brake = T.hand = T.nos = 0; }
  quit() { if (this.starting) return; this.paused = false; this.hud.el.classList.remove('paused'); this.audio.pause(false); this.showroom(); this.menu.open('main'); }
  retry() { if (this.starting) return; this.paused = false; this.hud.el.classList.remove('paused'); this.audio.pause(false); this.start(this.cfg); }
  watch() { const s = this.session; if (!s || !s.replay.frames.length) return; s.replaying = true; s.rt = 0; s.rate = 1; this.menu.close(); this.menu.open('replay'); this.stage.rig.mode = 'cinema'; this.stage.rig.spot = null; this.stage.pipe.cut = true; this.stage.skids.clear(); }

  key(k, pad = false) {
    if (this.starting) return; this.audio.wake(); const s = this.session; if (this.menu.current && this.menu.key(k, pad)) return; if (this.mode !== 'session' || !s) return;
    if (k === 'Escape' || (k === 'KeyP' && (!this.menu.current || this.menu.current === 'pause'))) { if (s.replaying) this.menu.back(); else this.pause(!this.paused); } else if (this.paused) return; else if (k === 'KeyC') { const n = this.stage.rig.next(); this.camMode = this.stage.rig.mode; this.hud.feed('Camera', n); this.stage.pipe.cut = true; } else if (k === 'KeyR') s.resetPlayer(); else if (k === 'Enter' && s.nearMarker) { const d = s.nearMarker.def; this.start({ mode: 'street', track: d.id, weather: s.cfg.weather }); } else if (k === 'KeyH') this.audio.horn(); else if (k === 'KeyT') { const o = ['night', 'dusk', 'day'], n = o[(o.indexOf(this.stage.timeId) + 1) % 3]; this.stage.setTime(n); save.settings.time = n; this.menu.set.time = n; s.cfg.time = n; this.wetFor(s.cfg.weather, n); persist(); this.hud.feed('Time of day', TIMES[n].name); } else if (k === 'KeyM') { save.settings.music = save.settings.music > 0 ? 0 : 0.45; this.applySettings(); this.hud.feed('Music', save.settings.music ? 'On' : 'Off'); }
  }

  /** Brief slow motion for a big hit or the finish line; sound goes underwater with it. */
  slowmo(sec, force = false) { const n = performance.now(); if (!force && n < (this.moNext || 0)) return; this.moNext = n + 9000; this.moT = sec; this.audio.slow(true); }
  drama(dt) { if (this.moT > 0 && (this.moT -= dt) <= 0) this.audio.slow(false); this.mo = damp(this.mo || 1, this.moT > 0 ? 0.28 : 1, this.moT > 0 ? 22 : 5, dt); return this.mo; }

  // ----------------------------------------------------------------- loop
  adapt(dt) {
    if (!save.settings.adaptive || this.mode === 'boot') return; const P = this.stage.pipe; this.ft.push(dt); if (this.ft.length < 30) return; const a = [...this.ft].sort((x, y) => x - y); this.ft.length = 0; this.vs = Math.min(this.vs || 1, Math.max(a[6], 1 / 125)); const goal = Math.max(this.vs, 1 / 61), late = a.filter((d) => d > goal * 1.45).length / 30;
    // React to missed refreshes rather than the average: stutter is worse than softness.
    if (late > 0.1) { this.slow = (this.slow || 0) + 1; this.good = 0; if (this.slow > 1) { if (this.rose) { this.cap = Math.max(0.58, P.dyn - 0.03); this.capT = 40; this.rose = false; } P.dyn = Math.max(0.58, P.dyn - (late > 0.5 ? 0.07 : 0.035)); } }
    else { this.slow = 0; if (--this.capT <= 0) this.cap = 1; if (late < 0.04 && ++this.good > 5 && P.dyn < (this.cap ?? 1)) { P.dyn = Math.min(this.cap ?? 1, P.dyn + 0.03); this.good = 0; this.rose = true; } } save.settings.dyn = P.dyn;
  }
  /** Development helper: run the simulation without drawing. auto = let an AI drive the player's car. */
  skip(seconds, auto = true) {
    const s = this.session, w = this.world; if (!s) return; if (auto && s.race && !s.player.ai) { s.me.driver = new Driver(s.player, { ...RIVAL.atlas, skill: 0.97 }, s.race, w, 5); }
    for (let t = 0; t < seconds && this.session === s && s.state !== 'done'; t += 1 / 60) { for (let k = 0; k < 2; k++) { w.step(STEP); for (const e of w.events) s.event(e); w.events.length = 0; } s.update(1 / 60); }
    return { t: +s.t.toFixed(1), state: s.state, race: s.race?.state, pos: s.me?.pos, lap: s.me?.lap, police: s.police?.state, heat: s.police?.heat, over: !!s.over };
  }
  tick(ts) {
    requestAnimationFrame((t) => this.tick(t));
    // Nothing moves on a pause screen and nobody is watching an abandoned menu: draw rarely and save the battery.
    const quiet = ts - (this.touched || 0), every = this.paused ? (quiet < 1500 ? 1 : 12) : this.mode === 'menu' ? (quiet > 90000 ? 30 : quiet > 15000 ? 2 : 1) : 1; if (every > 1 && (this.beat = (this.beat || 0) + 1) % every) return;
    const dt = clamp((ts - this.last) / 1000, 0.001, 0.05); if (ts - this.last < 400 && every === 1) this.adapt(dt); this.last = ts; this.step(dt);
  }
  step(dt) {
    const st = this.stage, fx = st.pipe.fx; fx.fade = damp(fx.fade, 0, 3.2, dt);
    if (this.mode === 'menu') {
      this.input.read(); // keeps gamepad menu buttons alive
      const v = this.show; { const L = U.uPL.value, C = U.uPLc.value, a = this.orb + 0.5; L[1].set(v.px + Math.cos(a) * 3.4, v.py + 3.2, v.pz + Math.sin(a) * 3.4, 13); C[1].setRGB(1.55, 1.46, 1.35); L[2].set(v.px - Math.cos(a) * 5, v.py + 2.4, v.pz - Math.sin(a) * 5, 12); C[2].setRGB(0.28, 0.6, 1.18); }
      this.idle = Math.max(0, (this.idle || 0) - dt); const cur = this.menu.current, g = cur === 'garage', wide = cur === 'events' || cur === 'settings', tab = this.menu.tab;
      if (this.orbTarget != null) { const e = wrapAngle(this.orbTarget - this.orb); this.orb += e * (1 - Math.exp(-dt * 4.5)); if (Math.abs(e) < 0.015) this.orbTarget = null; } else { this.orbT = (this.orbT || 0) + (this.idle > 0 ? 0 : dt); this.orb += Math.cos(this.orbT * 0.16) * 0.015 * (this.idle > 0 ? 0 : 1) * dt * 6; }
      const shot = !this.orbUser && g, tx = innerWidth > 900 && cur === 'main' ? -1.2 : 0, td = wide ? 7.4 : shot ? (tab === 'wheels' ? 4.65 : tab === 'extras' ? 5.45 : 5.95) : this.orbD || 6.35, th = wide ? 1.58 : shot ? (tab === 'wheels' ? 0.64 : tab === 'extras' ? 1.04 : 1.12) : this.orbH ?? 1.15, tfov = wide ? 42 : g && tab === 'wheels' ? 34 : 38, tly = g && tab === 'wheels' ? 0.4 : 0.62;
      const sc = (this.sc ||= { x: tx, d: td, h: th, fov: tfov, ly: tly }); sc.x = damp(sc.x, tx, 4.8, dt); sc.d = damp(sc.d, td, 5.2, dt); sc.h = damp(sc.h, th, 5.2, dt); sc.fov = damp(sc.fov, tfov, 5, dt); sc.ly = damp(sc.ly, tly, 5, dt);
      const a = this.orb; st.rig.orbit(v.px + Math.sin(a) * sc.x, v.py - v.spec.cg, v.pz - Math.cos(a) * sc.x, a, sc.d, sc.h, sc.fov, sc.ly); fx.boost = 0; fx.nos = 0; fx.aberr = 0; fx.drops = 0;
      st.frame(dt, v, 1, this.world, { holdCam: true, noLights: true }); this.audio.update(dt, null, st.rig.cam); return;
    }
    const s = this.session; if (!s) return; const p = s.player, w = this.world, I = this.input.read(); this.touch.update();
    if (s.replaying) { s.rt += dt * s.rate; if (s.rt > s.replay.length - 0.1) s.rt = 0; s.replay.apply(s.rt, w.vehicles, dt); st.rig.cut = false; st.frame(dt * Math.max(0.2, s.rate), p, 1, w, {}); this.menu.replayTime?.(s.rt / s.replay.length); this.audio.update(dt, p, st.rig.cam, w, true); return; }
    if (!this.paused) {
      if (!p.ai) { p.steer = I.steer; p.throttle = I.throttle; p.brake = I.brake; p.handbrake = I.handbrake; p.nitro = I.nitro; } st.rig.back = I.back;
      const slow = (s.over && s.over.data.kind === 'pursuit' ? 0.55 : 1) * this.drama(dt); this.acc += dt * slow; let n = 0; while (this.acc >= STEP && n++ < 9) { for (const v of w.vehicles) Stage.store(v); w.step(STEP); if (w.events.length) { for (let i = 0; i < w.events.length; i++) s.event(w.events[i]); w.events.length = 0; } this.acc -= STEP; } if (n >= 9) this.acc = 0;
      s.update(dt); if (this.session !== s) return; p.ai && s.over && (p.ai.skill = 0.8);
    }
    if (s.state === 'intro' && s.cfg.mode !== 'roam') { // sweep from the front three-quarter round to the chase view
      const u = clamp01(s.t / s.introT), e = u * u * (3 - 2 * u); st.rig.orbit(p.px, p.py - p.spec.cg, p.pz, p.heading + lerp(0.58, Math.PI, e), lerp(4.5, 5.7, e), lerp(0.78, 1.76, e), lerp(36, 60, Math.pow(e, 1.35)), lerp(0.52, 0.64, e)); st.frame(this.paused ? 0.0001 : dt, p, 1, w, { holdCam: true });
    } else if (s.over && s.cfg.mode !== 'pursuit' && !s.replaying) { // slow orbit past the finish line
      s.finT = (s.finT || 0) + dt; const ft = s.finT, u = clamp01(ft / 3.4); st.rig.orbit(p.px, p.py - p.spec.cg, p.pz, p.heading + Math.PI + 0.42 + ft * 0.52, lerp(5.6, 6.8, u), lerp(1.45, 1.15, u), lerp(54, 42, u), 0.62); st.frame(dt * (this.mo || 1), p, this.acc / STEP, w, { holdCam: true });
    } else st.frame(this.paused ? 0.0001 : dt * (this.mo || 1), p, this.paused ? 1 : this.acc / STEP, w, {});
    if (!this.hud.el.hidden) { if (this.paused) { if (this.hud._resized) { this.hud._resized = false; this.hud.draw(0, p); this.hud.map(p, s); } } else { this.hud._resized = false; this.hud.update(dt, p, s); } }
    this.audio.update(dt, p, st.rig.cam, w, false, this.paused);
  }
}
