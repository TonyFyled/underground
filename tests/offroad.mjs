// Drop a car on every kind of off-road ground and drive it: it must rest on the surface the renderer draws.
import { buildMap } from '../src/world/mapdata.js'; import { RoadNet, SURF } from '../src/world/roadnet.js'; import { World, STEP } from '../src/sim/world.js'; import { Vehicle } from '../src/sim/vehicle.js'; import { CAR } from '../src/sim/carspecs.js'; import { RNG } from '../src/core/math.js';
const net = new RoadNet(buildMap()), R = new RNG(9), g = {}; let tried = 0, bad = 0, worst = 0; const notes = [];
for (let k = 0; k < 4000 && tried < 260; k++) {
  const x = R.range(-1450, 1350), z = R.range(-1250, 1300); net.ground(x, z, 200, g); if (g.kind !== SURF.OFF) continue; tried++;
  const w = new World(net), v = new Vehicle(CAR.hellion); v.place(x, g.y + 1.2, z, R.range(0, 6.28), 6); w.add(v); v.throttle = 0.5; v.steer = 0.3; let low = 0;
  for (let t = 0; t < 4; t += STEP) { w.step(STEP); net.ground(v.px, v.pz, v.py + 2, g); const sink = v.spec.cg * 0.55 - (v.py - g.y); low = Math.max(low, sink); }
  worst = Math.max(worst, low); if (low > 0.2) { bad++; notes.push({ x: Math.round(x), z: Math.round(z), sink: +low.toFixed(2), at: [Math.round(v.px), Math.round(v.pz), +v.py.toFixed(1), +g.y.toFixed(1), g.kind, g.e ? g.e.type + (g.e.elevated ? "-up" : "") : "-"] }); }
}
console.log('off-road drops', tried, 'sank', bad, 'worst', worst.toFixed(2), JSON.stringify(notes.sort((a, b) => b.sink - a.sink).slice(0, 6)));
