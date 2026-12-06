// Steering step response: hold a key for a second, let go, watch the yaw. node tests/step.mjs [car] [stab]
import { Vehicle } from '../src/sim/vehicle.js'; import { CAR } from '../src/sim/carspecs.js';
const flat = { ground: (x, z, y, o) => { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.surface = 0; o.mu = 1; return o; } };
const STEP = 1 / 120;
for (const id of (process.argv[2] || 'hellion,kitsune,kessler,vargr').split(',')) for (const kmh of [60, 100, 150, 220]) {
  const v = new Vehicle(CAR[id]); v.place(0, 0, 0, 0, 0); v.wet = 0.5; for (let i = 0; i < 60; i++) v.step(STEP, flat); v.vx = kmh / 3.6; v.gear = 3; for (const w of v.wheels) w.omega = v.vx / v.spec.wheelR; v.throttle = 0.5; for (let i = 0; i < 40; i++) v.step(STEP, flat);
  const ss = (v.spec.gripF * 9.81) / v.speed, rows = []; let peak = 0, back = 0, bm = 0; const h0 = v.heading; let hRel = 0, hEnd = 0;
  for (let i = 0; i < 264; i++) { const t = i * STEP; v.steer = t < 1 ? 1 : 0; v.throttle = 0.6; v.step(STEP, flat); if (t < 1) peak = Math.max(peak, v.yawRate); else back = Math.min(back, v.yawRate); bm = Math.max(bm, Math.abs(v.beta)); if (i === 119) hRel = v.heading - h0; hEnd = v.heading - h0; if (i % 12 === 0) rows.push(v.yawRate.toFixed(2)); }
  console.log(`${id.padEnd(8)} ${String(kmh).padStart(3)} km/h  grip-limit ${ss.toFixed(2)}  peak ${peak.toFixed(2)}  swing-back ${back.toFixed(2)}  beta ${(bm * 57).toFixed(0)}  turned ${(hRel * 57).toFixed(0)}->${(hEnd * 57).toFixed(0)}  ${rows.join(' ')}`);
}
