// Quick regression suite: npm test. Everything here is simulation only, no browser needed.
import { buildMap } from '../src/world/mapdata.js'; import { RoadNet } from '../src/world/roadnet.js'; import { Track, TRACKS } from '../src/world/track.js'; import { World, STEP } from '../src/sim/world.js'; import { Race } from '../src/sim/race.js'; import { Vehicle } from '../src/sim/vehicle.js'; import { CAR, CARS } from '../src/sim/carspecs.js'; import { Driver } from '../src/ai/driver.js'; import { RIVALS } from '../src/ai/rivals.js'; import { tuneTo } from '../src/sim/balance.js';
const net = new RoadNet(buildMap()); let failed = 0; const ok = (name, pass, note = '') => { if (!pass) failed++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${note ? '  ' + note : ''}`); };
const flat = { ground(x, z, y, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.kind = 0; o.e = null; o.node = null; return o; } };

// Handling: every car steers without overshooting what its tyres can do, and lets go of a turn cleanly.
for (const s of CARS) { const v = new Vehicle(CAR[s.id]); v.place(0, 0, 0, 0, 150 / 3.6); let peak = 0, back = 0; for (let t = 0; t < 2; t += STEP) { v.throttle = 0.6; v.steer = t > 0.3 && t < 1.2 ? 1 : 0; v.step(STEP, flat); if (t < 1.2) peak = Math.max(peak, v.yawRate); else back = Math.min(back, v.yawRate); } const lim = (s.gripF * 9.81) / v.speed; ok(`${s.id} steering`, peak < lim * 1.7 && back > -0.12 && Math.abs(v.beta) < 0.04, `peak ${(peak / lim).toFixed(2)}x grip limit`); }

// Racing: full grids finish on every track without needing rescue, and positions really change.
for (const def of TRACKS) {
  const track = new Track(net, def), w = new World(net), laps = track.loop ? 1 : 1; w.setGates(track.gateWalls); const race = new Race(w, { track, laps, countdown: 0.5 });
  RIVALS.forEach((r, i) => { const v = new Vehicle(CAR[r.car], { id: r.id, name: r.name }); tuneTo(v); w.add(v); race.addEntry(v, r.name, new Driver(v, r, race, w, i + 1)); }); w.systems.push(race); race.grid(); race.start();
  let resp = 0, pass = 0, t = 0; for (; t < track.refTime * laps * 2 + 20 && race.finishers.length < 8; t += STEP) { w.step(STEP); for (const e of w.events) { if (e.type === 'respawn') resp++; if (e.type === 'pass') pass++; } w.events.length = 0; }
  ok(`${def.name} race`, race.finishers.length === 8 && resp <= 2 && pass >= 12, `${race.finishers.length}/8 finished in ${t.toFixed(0)} s, ${pass} overtakes, ${resp} rescues`);
}
console.log(failed ? `${failed} failed` : 'All passed'); process.exit(failed ? 1 : 0);
