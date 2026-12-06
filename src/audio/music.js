// Recorded soundtrack. Tracks are decoded when needed, loop without a seam, and crossfade between moods.
import { bytes } from '../core/assets.js';
const TRACKS = { menu: ['menu', (80 * 240) / 165, 0.75], roam: ['climax', (60 * 240) / 160, 0.7], race: ['fast', (64 * 240) / 175, 0.95], finale: ['finale', (88 * 240) / 180, 1], chase: ['finale', (88 * 240) / 180, 1] };
export class Music {
  constructor(ctx, out) { this.c = ctx; this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000; this.lp.connect(out); this.raw = {}; this.now = null; this.want = null; }
  /** Compressed audio stays in memory; decoded audio is kept only for what is playing. */
  async buffer(f) { const b = await (this.raw[f] ||= bytes(`audio/${f}.m4a`)); return this.c.decodeAudioData(b.slice(0)); }
  async scene(k) {
    const T = TRACKS[k] || TRACKS.race; this.lp.frequency.setTargetAtTime(k === 'roam' ? 5200 : 18000, this.c.currentTime, 0.6); if (this.want === T[0]) { if (this.now) this.now.g.gain.setTargetAtTime(T[2], this.c.currentTime, 0.5); return; } this.want = T[0]; let b; try { b = await this.buffer(T[0]); } catch { return; } if (this.want !== T[0]) return;
    const t = this.c.currentTime + 0.05, s = this.c.createBufferSource(), g = this.c.createGain(), fade = k === 'finale' ? 0.12 : 0.7; s.buffer = b; s.loop = true; s.loopStart = 0.15; s.loopEnd = 0.15 + T[1]; g.gain.value = 0; g.gain.setTargetAtTime(T[2], t, k === 'finale' ? 0.04 : 0.5); s.connect(g); g.connect(this.lp); s.start(t, k === 'race' || k === 'finale' || k === 'chase' ? 0.2 : 0.2); const o = this.now; this.now = { s, g }; if (o) { o.g.gain.setTargetAtTime(0, t, fade); o.s.onended = () => o.g.disconnect(); o.s.stop(t + fade * 6); }
  }
}
