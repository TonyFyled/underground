// Headless race: node tests/race.mjs [track] [laps] [seconds]
import { buildMap } from '../src/world/mapdata.js';
import { RoadNet } from '../src/world/roadnet.js';
import { Track, TRACKS } from '../src/world/track.js';
import { World, STEP } from '../src/sim/world.js';
import { Race } from '../src/sim/race.js';
import { Vehicle } from '../src/sim/vehicle.js';
import { CAR } from '../src/sim/carspecs.js';
import { Driver } from '../src/ai/driver.js';
import { RIVALS, RIVAL } from '../src/ai/rivals.js';
import { tuneTo } from '../src/sim/balance.js';
const [tid='kanto', laps='2', only=''] = process.argv.slice(2);
const net = new RoadNet(buildMap());
const track = new Track(net, TRACKS.find(t=>t.id===tid));
const world = new World(net); world.setGates(track.gateWalls);
const race = new Race(world, { track, laps:+laps, countdown:0.5 });
const list = only ? only.split(',').map(i=>RIVAL[i]) : RIVALS;
list.forEach((r,i)=>{ const v=new Vehicle(CAR[r.car],{id:r.id,name:r.name}); tuneTo(v); world.add(v); race.addEntry(v,r.name,new Driver(v,r,race,world,i+1)); });
world.systems.push(race); race.grid(); race.start();
const stat={}; list.forEach(r=>stat[r.name]={wall:0,hit:0,resp:0,pass:0,vmax:0,drift:0,modes:{}});
const t0=performance.now(); let sim=0; const maxT = track.refTime*laps*1.9+15;
while (sim<maxT && race.finishers.length<list.length) {
  world.step(STEP); sim+=STEP;
  for (const e of world.events) { const s=e.a&&stat[e.a.name]; if(!s) continue; if(e.type==='wall'&&e.rel>2) s.wall++; if(e.type==='car'&&e.rel>1.5) {s.hit++; if(stat[e.b?.name])stat[e.b.name].hit++;} if(e.type==='respawn') s.resp++; if(e.type==='pass') s.pass++; if(e.type==='drift') s.drift+=e.pts; }
  world.events.length=0;
  if(world.tick%12===0) for(const en of race.entries){ const s=stat[en.name]; s.vmax=Math.max(s.vmax,en.v.speed*3.6); const m=en.driver.mode; s.modes[m]=(s.modes[m]||0)+1; }
}
console.log(`${tid} x${laps} ref ${(track.refTime*laps).toFixed(1)}s  simulated ${sim.toFixed(0)}s in ${((performance.now()-t0)/1000).toFixed(1)}s cpu`);
for (const e of race.order) { const s=stat[e.name]; const tot=Object.values(s.modes).reduce((a,b)=>a+b,0);
  console.log(`${String(e.place||'-').padStart(2)} ${e.name.padEnd(10)} ${e.finished?e.time.toFixed(2):'DNF '+(e.prog/track.length).toFixed(2)+' laps'}  laps ${e.lapTimes.map(t=>t.toFixed(1)).join(' ')}  wall ${s.wall} hit ${s.hit} resp ${s.resp} pass ${s.pass} vmax ${s.vmax.toFixed(0)} drift ${s.drift} | ${Object.entries(s.modes).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v])=>k+' '+(v/tot*100).toFixed(0)+'%').join(' ')}`); }
