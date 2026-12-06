// Does any car ever sink into the road? Full AI races on every track, watching body height over the surface.
import { buildMap } from '../src/world/mapdata.js'; import { RoadNet } from '../src/world/roadnet.js'; import { Track, TRACKS } from '../src/world/track.js'; import { World, STEP } from '../src/sim/world.js'; import { Race } from '../src/sim/race.js'; import { Vehicle } from '../src/sim/vehicle.js'; import { CAR } from '../src/sim/carspecs.js'; import { Driver } from '../src/ai/driver.js'; import { RIVALS } from '../src/ai/rivals.js'; import { tuneTo } from '../src/sim/balance.js';
const net = new RoadNet(buildMap()), g = {}; let total = 0;
for (const def of TRACKS) {
  const track = new Track(net, def), w = new World(net); w.setGates(track.gateWalls); const race = new Race(w, { track, laps: 1, countdown: 0.5 });
  RIVALS.forEach((r, i) => { const v = new Vehicle(CAR[r.car], { id: r.id, name: r.name }); tuneTo(v); w.add(v); race.addEntry(v, r.name, new Driver(v, r, race, w, i + 1)); }); w.systems.push(race); race.grid(); race.start();
  const ev = []; let worst = 0;
  for (let t = 0; t < track.refTime * 2 + 20 && race.finishers.length < 8; t += STEP) {
    w.step(STEP);
    if (w.tick % 4) continue;
    for (const v of w.vehicles) { net.ground(v.px, v.pz, v.py + 3, g); const clear = v.py - g.y; // centre of mass height over the road under it
      const sunk = v.spec.cg * 0.55 - clear; if (sunk > worst) worst = sunk; if (sunk > 0.05 && (!ev.length || t - ev.at(-1).t > 1)) ev.push({ t: +t.toFixed(1), car: v.name, x: Math.round(v.px), z: Math.round(v.pz), y: +v.py.toFixed(2), road: +g.y.toFixed(2), vy: +v.vy.toFixed(1), kmh: Math.round(v.speed * 3.6), edge: g.e && g.e.type }); }
  }
  total += ev.length; console.log(def.id.padEnd(10), 'sink events', ev.length, 'worst', worst.toFixed(2), JSON.stringify(ev.slice(0, 3)));
}
console.log('total', total);
