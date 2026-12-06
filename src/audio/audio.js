// Runtime mixing: player engine, nearby rivals, tyres, wind, weather, sirens, impacts and music.
import { clamp, clamp01, damp, lerp, smoothstep } from '../core/math.js';
import { noise, impulse, kit } from './synth.js';
import { ENGINES, RPMS, render } from './engine.js';
import { REC } from './recorded.js';
import { bytes } from '../core/assets.js';
import { Music } from './music.js';

/** Engines without a recording of their own borrow the straight six, re-pitched to their firing rate. */
const BORROW = { f6: ['i6', 1], v8f: ['i6', 3 / 4], v10: ['i6', 3 / 5] };

export class GameAudio {
  constructor(s) { this.s = s; this.ctx = null; this.loops = {}; this.kind = 'menu'; this.paused = false; }
  /**
   * Called from every user gesture. Phones only start sound inside a real tap (touchend/click), may suspend or
   * 'interrupt' the context at any time (calls, app switch), and iPhones mute Web Audio with the silent switch
   * unless the page is playing as media — so each tap re-arms all three.
   */
  wake() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    if (!this.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; try { this.build(new C({ latencyHint: 'interactive' })); } catch { this.ctx = null; return; } }
    const ctx = this.ctx; if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (!this.primed || ctx.state !== 'running') { this.primed = true; try { const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); } catch { /* closed */ } }
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (iOS && !navigator.audioSession) this.mediaKeepAlive(); // newer Safari handles the switch through audioSession above
  }
  /** A looping silent <audio> puts the page in the media category, so the ring/silent switch no longer mutes the game. */
  mediaKeepAlive() {
    if (!this.tag) {
      const n = 4410, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      const a = (this.tag = document.createElement('audio')); a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); a.loop = true; a.setAttribute('playsinline', ''); a.setAttribute('x-webkit-airplay', 'deny'); a.preload = 'auto';
      document.addEventListener('visibilitychange', () => { if (document.hidden) a.pause(); });
    }
    if (this.tag.paused && !document.hidden) this.tag.play().catch(() => {});
  }
  gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(to); return g; }
  filt(type, f, q, to) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }
  loop(buf, to, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * buf.duration); return s; }
  build(ctx) {
    this.ctx = ctx; const comp = ctx.createDynamicsCompressor(); this.out = comp; comp.threshold.value = -9; comp.knee.value = 8; comp.ratio.value = 9; comp.attack.value = 0.003; comp.release.value = 0.16; comp.connect(ctx.destination); this.muf = this.filt('lowpass', 20000, 0.5, comp); this.master = this.gain(0, this.muf); this.eng = this.gain(1, this.master); this.sfx = this.gain(1, this.master); this.mus = this.gain(1, this.master); this.ui = this.gain(0.6, this.master);
    const cv = ctx.createConvolver(); cv.buffer = impulse(ctx); this.rev = this.gain(0, cv); const out = this.gain(0.9, this.master); cv.connect(out); this.eng.connect(this.rev); this.sfx.connect(this.rev); this.k = kit(ctx); this.white = noise(ctx, 2); this.brown = noise(ctx, 3, 0.97);
    // Player engine: exhaust loops through a load-dependent filter, plus induction.
    this.psh = this.filt('highshelf', 1700, 0.7, this.gain(0.8, this.eng)); this.psh.gain.value = 5; const ws = ctx.createWaveShaper(), cv2 = new Float32Array(1025); for (let i = 0; i < 1025; i++) cv2[i] = Math.tanh((i / 512 - 1) * 1.7) / 1.15; ws.curve = cv2; ws.oversample = '2x'; ws.connect(this.psh); this.pf = this.filt('lowpass', 5000, 0.5, ws); this.hot2 = this.gain(1, this.pf); this.pb = this.filt('peaking', 105, 0.8, this.hot2); this.pb.gain.value = 5; this.pv = null;
    this.tb = ctx.createOscillator(); this.tb.type = 'sine'; this.tbg = this.gain(0, this.eng); this.tb.connect(this.tbg); this.tb.start(); this.sc = ctx.createOscillator(); this.sc.type = 'sawtooth'; this.scg = this.gain(0, this.filt('bandpass', 2200, 2, this.eng)); this.sc.connect(this.scg); this.sc.start(); this.inf = this.filt('bandpass', 900, 0.8, this.gain(1, this.eng)); this.ing = this.gain(0, this.inf); this.loop(this.white, this.ing);
    const N = (type, f, q, buf = this.white) => { const g = this.gain(0, this.sfx), b = this.filt(type, f, q, g); this.loop(buf, b); return { g, b }; };  this.scrub = N('bandpass', 420, 1.1); this.wind = N('bandpass', 500, 0.5); this.road = N('lowpass', 210, 0.4, this.brown); this.nos = N('highpass', 1300, 0.6); this.rain = N('highpass', 2600, 0.3); this.wetN = N('highpass', 1900, 0.5); this.city = N('lowpass', 260, 0.3, this.brown); this.grind = N('bandpass', 2600, 1.2);
    this.voices = [0, 1, 2].map(() => this.voice()); this.sirens = [0, 1].map(() => { const o = ctx.createOscillator(); o.type = 'sawtooth'; const p = ctx.createStereoPanner(), g = this.gain(0, p), f = this.filt('bandpass', 1100, 1.1, g); p.connect(this.sfx); o.connect(f); o.start(); return { o, g, p, ph: Math.random() }; });
    this.music = new Music(ctx, this.mus); this.smp = {}; this.load(); this.settings(this.s); this.scene(this.kind);
  }
  voice() { const p = this.ctx.createStereoPanner(), f = this.filt('lowpass', 1800, 0.4, p); p.connect(this.eng); return { p, f, a: null, id: null }; }
  set(p, v, t = 0.04) { p.setTargetAtTime(v, this.ctx.currentTime, t); }
  /** Recorded impacts and tyres. Synthesised stand-ins cover for them until they arrive. */
  async load() {
    const ctx = this.ctx, get = async (n) => { try { this.smp[n] = await ctx.decodeAudioData(await bytes(`audio/${n}.wav`)); } catch { /* keep the stand-in */ } };
    await Promise.all(['crash', 'hit1', 'hit2', 'hit3', 'hit4', 'hit5', 'scrap1', 'scrap2', 'glass1', 'glass2', 'glass3', 'break1', 'break2', 'squeal', 'skid'].map(get));
    const L = (n) => { const g = this.gain(0, this.sfx), b = this.filt('lowpass', 6000, 0.4, g); return this.smp[n] ? { g, s: this.loop(this.smp[n], b) } : null; }; this.ty = [L('squeal'), L('skid')];
    for (const t of new Set([...Object.keys(REC), ...Object.keys(ENGINES)])) await this.prep(t);
  }
  any(...n) { const b = n.map((k) => this.smp[k]).filter(Boolean); return b[Math.floor(Math.random() * b.length)]; }
  /** Render one engine's loops a few at a time, so nothing stutters. */
  async prep(type) {
    if (!this.ctx || this.loops[type]) return;
    const W = BORROW[type]; if (W) { await this.prep(W[0]); const B = this.loops[W[0]]; if (B && B.real) { const f = (q) => ({ ...q, rpm: q.rpm * W[1] }); this.loops[type] = { on: B.on.map(f), off: B.off.map(f), real: 1 }; return; } }
    if (REC[type]) { // real exhaust recordings, flattened to fixed engine speeds
      const side = (k) => Promise.all(REC[type][k].map(async ([rpm, len]) => ({ rpm, at: 0.1, len, b: await this.ctx.decodeAudioData(await bytes(`audio/eng_${type}_${k}_${rpm}.m4a`)) }))); try { const on = await side('on'), off = await side('off'); this.loops[type] = { on, off, real: 1 }; return; } catch { /* fall through to the model */ }
    } const B = { on: [], off: [] }; for (const r of RPMS) for (const k of ['on', 'off']) { B[k].push(this.cook(type, r, k)); await new Promise((q) => setTimeout(q, 12)); } this.loops[type] ||= B; }
  cook(type, r, k) { const d = render(this.ctx.sampleRate, ENGINES[type] || ENGINES.v8, r, k === 'on' ? 1 : 0), b = this.ctx.createBuffer(2, d[0].length, this.ctx.sampleRate); d.forEach((x, c) => b.copyToChannel(x, c)); return { rpm: r, b }; }
  play(q, to) { const s = this.loop(q.b, to); if (q.len) { s.loopStart = q.at; s.loopEnd = q.at + q.len; } return s; }
  bank(type) { return (this.loops[type] ||= { on: RPMS.map((r) => this.cook(type, r, 'on')), off: RPMS.map((r) => this.cook(type, r, 'off')) }); }
  settings(s) { this.s = s; if (!this.ctx) return; this.set(this.master.gain, s.master * 0.9); this.set(this.eng.gain, this.paused ? 0 : s.engine * 1.25); this.set(this.sfx.gain, this.paused ? 0 : s.sfx * 0.5); this.set(this.mus.gain, s.music * (this.kind === 'menu' ? 1.5 : 1.9)); }
  scene(k) { this.kind = k; this.music?.scene(k); if (this.ctx) this.settings(this.s); if (k === 'menu' && this.ctx) this.quiet(); }
  quiet() { for (const t of this.ty || []) if (t) this.set(t.g.gain, 0, 0.1); for (const n of [this.scrub, this.wind, this.road, this.nos, this.wetN, this.grind]) this.set(n.g.gain, 0, 0.1); this.set(this.tbg.gain, 0); this.set(this.scg.gain, 0); this.set(this.ing.gain, 0); if (this.pv) this.pv.g.forEach((g) => this.set(g.gain, 0, 0.12)); for (const v of this.voices) if (v.a) v.a.forEach((q) => this.set(q.g.gain, 0)); for (const s of this.sirens) this.set(s.g.gain, 0); }
  pause(v) { this.paused = !!v; if (this.ctx) { this.set(this.eng.gain, v ? 0 : this.s.engine * 1.25, 0.08); this.set(this.sfx.gain, v ? 0 : this.s.sfx * 0.5, 0.08); } }

  hot(type) { // (re)wire the player's engine when the car changes, or when its recordings arrive
    const B = this.bank(type); if (this.pv && this.pv.B === B) return; if (this.pv) { this.pv.s.forEach((q) => { try { q.stop(); } catch { /* never started */ } }); this.pv.g.forEach((g) => g.disconnect()); } const L = [...B.on, ...B.off], g = L.map(() => this.gain(0, this.pb)); this.pv = { B, L, g, s: L.map((q, i) => this.play(q, g[i])) };
  }
  /** Blend neighbouring engine speeds, and full throttle with lift-off. */
  mix(type, r, load, vol) {
    this.hot(type); const { B, L, g, s } = this.pv, side = (A, o, v) => { const n = A.length; let i = 0; while (i < n - 2 && r > A[i + 1].rpm) i++; const u = n > 1 ? clamp01((r - A[i].rpm) / (A[i + 1].rpm - A[i].rpm)) : 0; for (let j = 0; j < n; j++) { const w = j === i ? Math.cos((u * Math.PI) / 2) : j === i + 1 ? Math.sin((u * Math.PI) / 2) : 0; this.set(g[o + j].gain, w * v * vol, 0.028); } }, two = B.off.length > 0;
    const lead = two && r > B.off[0].rpm * 0.55 ? load : 1; side(B.on, 0, Math.sin((lead * Math.PI) / 2) * (lead === 1 && two ? 1 : 0.45 + 0.55 * load)); if (two) side(B.off, B.on.length, Math.cos((lead * Math.PI) / 2) * 0.7);
    s.forEach((q, j) => this.set(q.playbackRate, clamp(r / L[j].rpm, 0.4, 2.2), 0.016)); this.set(this.pf.frequency, 1500 + 13000 * load * (0.4 + (r / 8000) * 0.6), 0.04); this.set(this.hot2.gain, 1 + 1.5 * load, 0.05);
  }
  /** Unburnt fuel popping in the exhaust after a lift. */
  crackle(x) { const n = 3 + Math.floor(Math.random() * 5 * x); let t = 60; for (let i = 0; i < n; i++) { t += 35 + Math.random() * 120; setTimeout(() => this.one(this.k.pop, (0.35 + Math.random() * 0.55) * x, 0.55 + Math.random() * 0.5, 0, this.eng), t); } }
  /** Blip the throttle in the garage. */
  blip(spec) { this.wake(); if (this.ctx) this.rv = { t: 0, s: spec, r: 700 }; }
  idle(dt) {
    const v = this.rv; if (!v) return; v.t += dt; const t = v.t, gas = (t > 0.35 && t < 0.62) || (t > 1.05 && t < 1.75) ? 1 : 0, top = v.s.redline * (t > 1 ? 0.92 : 0.6); v.r = damp(v.r, gas ? top : 950, gas ? 5.5 : 2.6, dt); if (v.gas && !gas) this.one(this.k.pop, 0.35, 0.9); v.gas = gas;
    this.mix(v.s.engine, v.r, damp(v.l || 0, gas, 18, dt), 0.75 * clamp01(t * 8) * clamp01((4.2 - t) / 1.2)); v.l = gas; if (t > 4.3) { this.rv = null; this.pv.g.forEach((g) => this.set(g.gain, 0, 0.2)); }
  }
  slow(v) { if (this.ctx) this.set(this.muf.frequency, v ? 750 : 20000, v ? 0.05 : 0.25); }
  finale() { this.music?.scene('finale'); }

  update(dt, p, cam, world, replay = false, paused = false) {
    if (!this.ctx || this.ctx.state !== 'running') return; if (!p || paused) { if (!p) { this.set(this.city.g.gain, 0.16, 0.5); this.idle(dt); } return; } this.rv = null;
    const S = p.spec, sp = p.speed, r = p.rpm, thr = p.frozen ? p.throttle : p.gear < 0 ? p.brake : p.throttle, load = (this.ld = damp(this.ld || 0, clamp01(thr) * (p.shiftTimer > 0 ? 0.1 : 1), 14, dt)), x = r / S.redline, lim = p.limiter && Math.random() < 0.5 ? 0.45 : 1, vol = (0.62 + 0.38 * load) * (0.62 + 0.38 * x) * lim; this.mix(S.engine, r, load, vol);
    const turbo = S.torque === 'turbo'; this.set(this.tb.frequency, 2200 + 7200 * p.boost * x, 0.05); this.set(this.tbg.gain, turbo ? 0.022 * p.boost * p.boost : 0); this.set(this.sc.frequency, r * 0.36, 0.03); this.set(this.scg.gain, S.id === 'hellion' ? 0.10 * load * x : 0); this.set(this.inf.frequency, 350 + 1900 * x); this.set(this.ing.gain, 0.10 * load * x);
    if (turbo && this.lt > 0.6 && thr < 0.2 && this.lb > 0.5) this.one(this.k.blow, 0.5, 0.9 + Math.random() * 0.2); if (this.lt > 0.6 && thr < 0.2 && x > 0.5) this.crackle(S.engine === 'v8' || S.engine === 'sv8' ? 1 : 0.6); this.lt = thr; this.lb = p.boost; if (p.shiftEvent !== this.se) { if (this.se !== undefined) { this.one(this.k.shift, 0.5, 1); if (p.backfire > 0.5 && Math.random() < 0.8) this.one(this.k.pop, 0.55, 0.8 + Math.random() * 0.5); } this.se = p.shiftEvent; }
    let slip = 0, lat = 0; for (const w of p.wheels) if (w.contact) { slip = Math.max(slip, w.slip); lat += Math.abs(w.slipLat || 0); } const wet = world ? world.wet : 0, sc = smoothstep(0.22, 0.9, slip) * clamp01(sp / 6 + p.throttle); if (this.ty) { const [q, k] = this.ty; if (q) { this.set(q.g.gain, sc * 0.85 * (1 - 0.7 * wet), 0.05); this.set(q.s.playbackRate, 0.78 + sp * 0.006 + slip * 0.12, 0.08); } if (k) { this.set(k.g.gain, sc * sc * 0.5 * (1 - 0.6 * wet), 0.05); this.set(k.s.playbackRate, 0.7 + sp * 0.005, 0.08); } } this.set(this.scrub.g.gain, sc * 0.35);
    const v2 = clamp01(sp / 85) ** 2; this.set(this.wind.g.gain, v2 * 0.75, 0.1); this.set(this.wind.b.frequency, 300 + sp * 13); this.set(this.road.g.gain, clamp01(sp / 45) * 0.75 * (p.grounded > 2 ? 1 : 0.2), 0.08); this.set(this.road.b.frequency, 90 + sp * 3.2); this.set(this.nos.g.gain, p.nosHeat * 0.46); this.set(this.nos.b.frequency, 950 + p.nosHeat * 1350, 0.06); this.set(this.wetN.g.gain, wet * clamp01(sp / 40) * 0.17, 0.1); this.set(this.rain.g.gain, (this.rainV || 0) * 0.13, 0.3); this.set(this.city.g.gain, 0.10 * (1 - v2), 0.4); this.gr = Math.max(0, (this.gr || 0) - dt * 6); this.set(this.grind.g.gain, this.gr * 0.4);
    if (p.nosHeat > 0.1 && !this.nh) { this.one(this.k.thud, 0.75, 0.62); this.one(this.k.blow, 0.35, 1.25); } this.nh = p.nosHeat > 0.1; const tun = p.edge && (p.edge.tunnel ? 1 : p.edge.type === 'underway' ? 0.35 : p.edge.type === 'alley' ? 0.3 : 0.06); this.set(this.rev.gain, (tun || 0.06) * 0.8, 0.25); if (world) this.others(dt, p, cam, world); void replay; void lat;
  }
  where(x, z, cam) { const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz), e = cam.matrixWorld.elements; return { d, pan: clamp((dx * e[0] + dz * e[2]) / Math.max(d, 4), -0.9, 0.9) }; }
  others(dt, p, cam, world) {
    const L = world.vehicles.filter((v) => v !== p && v.kind !== 'police').map((v) => ({ v, d: Math.hypot(v.px - p.px, v.pz - p.pz) })).sort((a, b) => a.d - b.d).slice(0, 3); this.voices.forEach((q, i) => {
      const n = L[i]; if (!n || n.d > 90) { if (q.a) q.a.forEach((s) => this.set(s.g.gain, 0)); return; } const v = n.v, type = v.spec.engine; if (q.id !== type) { if (q.a) q.a.forEach((s) => { try { s.s.stop(); } catch { /* never started */ } s.g.disconnect(); }); const B = this.loops[type]; if (!B) { q.id = null; q.a = null; return; } q.a = [0.35, 0.8].map((j) => { const g = this.gain(0, q.f), e = B.on[Math.round(j * (B.on.length - 1))]; return { g, s: this.play(e, g), r: e.rpm }; }); q.id = type; }
      const w = this.where(v.px, v.pz, cam), dx = v.px - cam.position.x, dz = v.pz - cam.position.z, rv = ((v.vx - p.vx) * dx + (v.vz - p.vz) * dz) / Math.max(w.d, 1), dop = clamp(1 - rv / 343, 0.8, 1.25), a = (v === undefined ? 0 : 1) * Math.pow(clamp01(1 - w.d / 95), 1.6) * (0.35 + 0.5 * v.throttle), m = smoothstep(2600, 5200, v.rpm); this.set(q.p.pan, w.pan, 0.06); this.set(q.f.frequency, 700 + 3800 * clamp01(1 - w.d / 60)); q.a.forEach((s, k) => { this.set(s.s.playbackRate, clamp((v.rpm / s.r) * dop, 0.3, 2.4), 0.03); this.set(s.g.gain, a * (k ? m : 1 - m) * 0.75, 0.05); });
    });
    const C = world.police ? world.police.cops.filter((c) => c.car.siren).map((c) => ({ c, w: this.where(c.car.px, c.car.pz, cam) })).sort((a, b) => a.w.d - b.w.d) : []; this.sirens.forEach((s, i) => { const n = C[i]; if (!n || n.w.d > 260) { this.set(s.g.gain, 0, 0.2); return; } s.ph += dt * (n.w.d < 35 ? 3.1 : 0.62); const t = s.ph % 1, f = 640 + 820 * (t < 0.5 ? t * 2 : 2 - t * 2); this.set(s.o.frequency, f, 0.02); this.set(s.g.gain, Math.pow(clamp01(1 - n.w.d / 260), 2) * 0.17, 0.08); this.set(s.p.pan, n.w.pan); });
  }
  one(b, v, rate = 1, pan = 0, to = this.sfx) { if (!this.ctx || !b || v < 0.01 || (this.paused && to !== this.ui)) return; const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = v; p.pan.value = pan; s.connect(g); g.connect(p); p.connect(to); s.start(); s.onended = () => p.disconnect(); }
  event(e, p, cam) {
    if (!this.ctx) return; if (e.type === 'wall' || e.type === 'car') { const w = this.where(e.x, e.z, cam), k = clamp01((e.rel - 0.8) / 11) * clamp01(1 - w.d / 80); if (e.type === 'wall' && e.a === p && e.along > 5) this.gr = Math.max(this.gr || 0, clamp01(e.along / 35)); const now = this.ctx.currentTime; if (k > 0.03 && now - (this.lh || 0) > 0.07) { this.lh = now; this.smash(k, w.pan); } }
    else if (e.type === 'prop') { const w = this.where(e.x, e.z, cam); if (w.d < 60) this.one((e.kind === 'lamp' ? this.any('hit1', 'scrap1') : e.kind === 'tree' ? this.any('break1', 'break2') : this.any('hit3', 'hit5', 'break2')) || this.k.thud, 0.7 * clamp01(1 - w.d / 60), e.kind === 'cone' || e.kind === 'bag' ? 1.5 : 1.05, w.pan); } else if (e.type === 'horn') { const w = this.where(e.x, e.z, cam); if (w.d < 80) this.honk(0.16 * clamp01(1 - w.d / 80), w.pan, 0.35 + Math.random() * 0.5, 330 + Math.random() * 120); }
  }
  /** A collision is several sounds: body thump, sheet metal, then glass and scrap for the big ones. */
  smash(k, pan) {
    const R = () => 0.88 + Math.random() * 0.24, at = (ms, f) => setTimeout(f, ms); this.one(this.k.thud, 0.25 + k * 0.9, 0.7 + Math.random() * 0.25, pan); this.one(this.any('hit1', 'hit2', 'hit3', 'hit4', 'hit5') || this.k.crash, 0.3 + k * 0.8, R(), pan);
    if (k > 0.28) this.one(this.smp.crash || this.k.crash, 0.35 + k, R() * 0.9, pan); if (k > 0.45) at(35, () => this.one(this.any('glass1', 'glass2', 'glass3') || this.k.glass, k * 0.75, R(), pan)); if (k > 0.5) at(170, () => this.one(this.any('scrap1', 'scrap2'), k * 0.7, R(), pan));
  }
  tone(f, t, v, type = 'sine', to = this.ui, pan = 0, f2 = 0) { if (!this.ctx) return; const o = this.ctx.createOscillator(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner(), n = this.ctx.currentTime; o.type = type; o.frequency.setValueAtTime(f, n); if (f2) o.frequency.exponentialRampToValueAtTime(f2, n + t); g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(v, n + 0.006); g.gain.setTargetAtTime(0, n + t * 0.7, t * 0.2); p.pan.value = pan; o.connect(g); g.connect(p); p.connect(to); o.start(n); o.stop(n + t * 2 + 0.1); }
  honk(v, pan, t, f) { this.tone(f, t, v, 'sawtooth', this.sfx, pan); this.tone(f * 1.26, t, v, 'sawtooth', this.sfx, pan); }
  miss(n = 1, on = false) { if (!this.ctx) return; const c = Math.min(n, 6); this.one(this.k.blow, 0.22, 0.95 + c * 0.12, 0, this.ui); this.tone((on ? 760 : 640) + c * 65, 0.1, 0.09, 'triangle', this.ui, 0, (on ? 1080 : 880) + c * 70); }
  gate() { if (!this.ctx) return; this.tone(587, 0.12, 0.14, 'triangle'); setTimeout(() => this.tone(880, 0.22, 0.16, 'triangle'), 85); }
  trap() { if (!this.ctx) return; this.one(this.k.hat, 0.45, 1.4, 0, this.ui); this.tone(1040, 0.08, 0.11, 'square'); setTimeout(() => this.tone(1560, 0.16, 0.11, 'triangle'), 70); }
  tickWarn(bad = false) { this.tone(bad ? 310 : 740, bad ? 0.28 : 0.09, bad ? 0.18 : 0.12, bad ? 'sawtooth' : 'square', this.ui, 0, bad ? 180 : 0); }
  finish(won = true) { if (!this.ctx) return; if (won) { this.tone(523, 0.16, 0.14, 'triangle'); setTimeout(() => this.tone(659, 0.16, 0.14, 'triangle'), 110); setTimeout(() => this.tone(784, 0.42, 0.17, 'triangle'), 220); } else { this.tone(330, 0.24, 0.15, 'sawtooth', this.ui, 0, 220); setTimeout(() => this.tone(220, 0.45, 0.16, 'sawtooth', this.ui, 0, 140), 200); } }
  horn() { this.honk(0.14, 0, 0.45, 392); } beep(go) { this.tone(go ? 880 : 440, go ? 0.5 : 0.16, 0.3, 'square'); if (go) this.tone(1320, 0.5, 0.12, 'square'); }
  click() { this.tone(620, 0.05, 0.14, 'triangle', this.ui, 0, 420); } hover() { this.tone(1500, 0.018, 0.035, 'triangle'); } radio() { if (!this.ctx) return; this.one(this.k.hat, 0.5, 0.6, 0, this.ui); this.tone(1180, 0.05, 0.05, 'square'); }
  police(w) { if (w === 'pursuit' || w === 'heat') { this.tone(520, 0.14, 0.12, 'square'); setTimeout(() => this.tone(780, 0.2, 0.12, 'square'), 150); } else if (w === 'escaped') { this.tone(523, 0.2, 0.14, 'triangle'); setTimeout(() => this.tone(784, 0.35, 0.14, 'triangle'), 160); } else if (w === 'busted') this.tone(220, 0.8, 0.2, 'sawtooth', this.ui, 0, 90); }
}
