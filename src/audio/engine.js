// Engine sound from first principles: every combustion sends a pressure pulse down its own header pipe;
// pulses meet in the collector, bounce off the open tailpipe and come back. Cylinder order, pipe lengths and
// how the banks are joined give each engine its voice. Rendered once per engine into seamless stereo loops.
const C = 480; // speed of sound in hot exhaust gas, m/s
export const RPMS = [950, 1700, 2700, 3900, 5200, 6700, 8300];
/** fire: per exhaust bank, firing angles in a 720 degree cycle. head/pipe in metres. */
export const ENGINES = {
  i6: { fire: [[0, 120, 240, 360, 480, 600]], head: 0.52, spread: 0.05, pipe: 2.6, muf: 0.52, rasp: 0.5, intake: 0.5, res: 340, mech: 0.05, drive: 2.1 },
  v8: { fire: [[0, 270, 450, 540], [90, 180, 360, 630]], head: 0.62, spread: 0.1, pipe: 2.2, muf: 0.46, rasp: 0.6, intake: 0.42, res: 210, mech: 0.05, drive: 2.7 },
  v8f: { fire: [[0, 180, 360, 540], [90, 270, 450, 630]], head: 0.46, spread: 0.02, pipe: 1.5, muf: 0.3, rasp: 0.8, intake: 0.6, res: 480, mech: 0.06, drive: 2.4 },
  v10: { fire: [[0, 144, 288, 432, 576], [72, 216, 360, 504, 648]], head: 0.44, spread: 0.03, pipe: 1.35, muf: 0.27, rasp: 0.85, intake: 0.7, res: 520, mech: 0.06, drive: 2.3 },
  f6: { fire: [[0, 240, 480], [120, 360, 600]], head: 0.5, spread: 0.06, pipe: 1.45, muf: 0.36, rasp: 0.75, intake: 0.62, res: 400, mech: 0.08, drive: 2.2 },
};

/** One loop at a fixed rpm. load 1 = full throttle, 0 = trailing throttle. Returns [left, right]. */
export function render(sr, E, rpm, load, seconds = 1.1) {
  const cyc = (sr * 120) / rpm, k = Math.max(6, Math.round((seconds * sr) / cyc)), N = Math.round(cyc * k), fade = Math.round(cyc * 2), warm = Math.round(Math.max(cyc * 2, sr * 0.12)), total = warm + N + fade, hi = rpm / 8300;
  let seed = (rpm * 7 + (load ? 13 : 0)) | 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 1073741824) - 1;
  const banks = E.fire.map((angles, b) => ({
    cyl: angles.map((a, i) => { const L = Math.max(8, Math.round(((E.head + E.spread * ((i * 5 + b * 3) % 4)) / C) * sr)); return { off: 1 - a / 720, out: new Float32Array(L), back: new Float32Array(L), L, p: 0, amp: 1, lp: 0 }; }),
    L: Math.round(((E.pipe * (1 + b * 0.06)) / C) * sr), p: 0, refl: 0, muf: 0, muf2: 0, hp: 0, dc: 0, o: null, r: null,
  }));
  for (const B of banks) { B.o = new Float32Array(B.L); B.r = new Float32Array(B.L); }
  const outs = [new Float32Array(total), new Float32Array(total)], open = 0.3 + 0.22 * load, pulse = 15 - 6 * hi, jit = load ? 0.07 : 0.3, mufA = Math.min(0.96, (1 - E.muf) * (0.62 + 0.5 * load + 0.25 * hi)), w = (Math.PI * 2 * E.res) / sr, rr = 0.985; let i1 = 0, i2 = 0, nz = 0, mech = 0;
  for (let n = 0; n < total; n++) {
    const ph = (n / cyc) % 1; let suck = 0; nz = nz * 0.55 + rnd() * 0.45;
    for (let b = 0; b < banks.length; b++) {
      const B = banks[b], Q = B.cyl, m = Q.length; let sum = 0;
      for (let i = 0; i < m; i++) sum += Q[i].out[Q[i].p];
      const ret = B.r[B.p] * 0.97, pj = (2 * (sum + ret)) / (m + 1); // pressure where the headers meet
      for (let i = 0; i < m; i++) {
        const c = Q[i], t = (ph + c.off) % 1, arr = c.out[c.p], bk = c.back[c.p]; let inj = 0, r = 0.93;
        if (t < 0.36) { // exhaust valve open: blow-down, then the piston pushes the rest out
          if (t < 1.0001 / cyc) c.amp = 1 + rnd() * jit - (!load && rnd() > 0.62 ? 0.65 : 0); const x = t / 0.36, y = x * pulse; inj = c.amp * (load ? 1 : 0.34) * (y * Math.exp(1 - y) * 1.5 + 0.2 * Math.sin(Math.PI * x)) ; inj += nz * inj * E.rasp * (0.35 + 0.5 * hi); r = 0.93 - open * Math.sin(Math.PI * x);
        } else if (t > 0.42 && t < 0.72) suck += Math.sin(((t - 0.42) / 0.3) * Math.PI) * c.amp;
        c.lp += (bk * r - c.lp) * 0.9; c.out[c.p] = c.lp + inj; c.back[c.p] = (pj - arr) * 0.95; if (++c.p === c.L) c.p = 0;
      }
      const tail = B.o[B.p]; B.refl += (tail - B.refl) * 0.5; B.r[B.p] = -0.62 * B.refl; const a = pj - ret; B.o[B.p] = a - 0.03 * a * Math.abs(a) * load; if (++B.p === B.L) B.p = 0;
      const q = tail - 0.4 * B.refl, e = q * 0.3 + (q - B.hp) * (3.4 + 2.2 * load); B.hp = q; // an open pipe radiates treble best
      B.muf += (e - B.muf) * mufA; B.muf2 += (B.muf - B.muf2) * Math.min(1, mufA * 1.7); B.dc += (B.muf2 - B.dc) * 0.0028; const s = B.muf2 - B.dc; if (banks.length > 1) { outs[b][n] += s; outs[1 - b][n] += s * 0.55; } else { outs[0][n] += s; outs[1][n] += s; }
    }
    // Induction roar: the airbox rings every time a cylinder breathes in. Plus a little valve-train clatter.
    const x = suck * (0.55 + nz * 0.9) * E.intake * (0.1 + 0.9 * load) * 0.03, i0 = x + 2 * rr * Math.cos(w) * i1 - rr * rr * i2; i2 = i1; i1 = i0; mech = mech * 0.9 + (Math.sin(ph * Math.PI * 2 * 12) > 0.96 ? rnd() : 0) * 0.1; const add = i0 * 0.55 + mech * E.mech * 6; outs[0][n] += add; outs[1][n] += add * 0.9;
  }
  // Join the loop on identical crank positions, level it, then let it saturate a little like a hot microphone.
  return outs.map((o) => {
    const d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = o[warm + i]; for (let i = 0; i < fade; i++) { const u = i / fade; d[i] = d[i] * Math.sqrt(u) * 1 + o[warm + N + i] * Math.sqrt(1 - u) * 1; }
    let e = 0; for (let i = 0; i < N; i++) e += d[i] * d[i]; const g = 0.3 / Math.sqrt(e / N + 1e-9); for (let i = 0; i < N; i++) d[i] = Math.tanh(d[i] * g * E.drive * 0.62) * 0.62; return d;
  });
}
