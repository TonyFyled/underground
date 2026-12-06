// Energy per octave band for every engine, so voices can be compared without listening.
import { ENGINES, RPMS, render } from '../src/audio/engine.js';
const sr = 44100, B = [40, 80, 160, 320, 640, 1280, 2560, 5120];
for (const [id, E] of Object.entries(ENGINES)) for (const [r, l] of [[950, 0], [2700, 1], [5200, 1], [5200, 0], [8300, 1]]) {
  const t = performance.now(), [d, d2] = render(sr, E, r, l), ms = performance.now() - t, n = 16384, e = B.map(() => 0); let pk = 0, rms = 0, bad = 0; for (const v of d) { pk = Math.max(pk, Math.abs(v)); rms += v * v; if (!(v === v)) bad++; }
  for (let b = 0; b < B.length; b++) for (let q = 0; q < 24; q++) { const f = B[b] * 2 ** (q / 24); let x = 0, y = 0; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((6.2832 * i) / n), a = (6.28318 * f * i) / sr; x += d[i] * w * Math.cos(a); y += d[i] * w * Math.sin(a); } e[b] += x * x + y * y; }
  const m = Math.max(...e); console.log(id.padEnd(4), String(r).padStart(4), l ? 'on ' : 'off', `${ms.toFixed(0)}ms`, 'rms', Math.sqrt(rms / d.length).toFixed(2), 'pk', pk.toFixed(2), 'seam', Math.abs(d[0] - d[d.length - 1]).toFixed(3), bad ? 'NaN!' : '', e.map((v) => Math.round(10 * Math.log10(v / m))).join(' '));
}
