// Hard landings: a car dropped onto the road at speed must bounce, never pass into it.
import { buildMap } from '../src/world/mapdata.js'; import { RoadNet } from '../src/world/roadnet.js'; import { World, STEP } from '../src/sim/world.js'; import { Vehicle } from '../src/sim/vehicle.js'; import { CAR, CARS } from '../src/sim/carspecs.js';
const net = new RoadNet(buildMap()), g = {}, e = net.edges.find((q) => !q.elevated && q.participates && q.type === 'avenue'), s = e.len / 2, [x, z] = net.polyAt(e, s), h = net.heightAt(e, s); let fails = 0;
for (const c of CARS) for (const vy of [-6, -12, -18, -26]) for (const roll of [0, 0.25]) {
  const w = new World(net), v = new Vehicle(CAR[c.id]); v.place(x, h + 2.5, z, Math.atan2(e.pts[1].z - e.pts[0].z, e.pts[1].x - e.pts[0].x), 25); v.vy = vy; if (roll) { v.wx = 1.5; } w.add(v); let low = 9;
  for (let t = 0; t < 2.5; t += STEP) { w.step(STEP); net.ground(v.px, v.pz, v.py + 3, g); low = Math.min(low, v.py - g.y); }
  const ok = low > -0.02 && Math.abs(v.py - g.y - v.spec.cg) < 0.12; if (!ok) fails++; if (!ok || vy === -26 && !roll) console.log(c.id.padEnd(9), 'vy', vy, roll ? 'tilted' : 'level ', 'lowest centre', low.toFixed(2), 'end', (v.py - g.y).toFixed(2), ok ? 'ok' : 'SANK');
}
console.log('failures', fails);
