import { buildMap } from '../src/world/mapdata.js';
import { RoadNet } from '../src/world/roadnet.js';
import { Track, TRACKS } from '../src/world/track.js';
import { World, STEP } from '../src/sim/world.js';
import { Race } from '../src/sim/race.js';
import { Vehicle } from '../src/sim/vehicle.js';
import { CAR } from '../src/sim/carspecs.js';
import { Driver } from '../src/ai/driver.js';
import { RIVAL } from '../src/ai/rivals.js';
const [tid='kanto', who='atlas', from='0', to='40'] = process.argv.slice(2);
const net = new RoadNet(buildMap()); const track = new Track(net, TRACKS.find(t=>t.id===tid));
const world = new World(net); world.setGates(track.gateWalls);
const race = new Race(world, { track, laps:2, countdown:0.2 });
const r=RIVAL[who]; const v=new Vehicle(CAR[r.car],{name:r.name}); world.add(v); const e=race.addEntry(v,r.name,new Driver(v,r,race,world,1));
world.systems.push(race); race.grid(); race.start();
for(let t=0;t<+to;t+=STEP){ world.step(STEP);
  for(const ev of world.events) if(ev.type==='respawn') console.log('   RESPAWN t',t.toFixed(1),'lost',e.driver.lost,'dist',e.driver.loc.dist.toFixed(0)); else if(ev.type==='wall') console.log('   WALL t',t.toFixed(2),'rel',ev.rel.toFixed(1),'along',ev.along.toFixed(0),ev.kind);
  world.events.length=0;
  if(t>=+from && world.tick%24===0){ const D=e.driver,i=D.loc.i; console.log(`${D.cut?'CUT ':''}t${t.toFixed(1)} s${D.loc.s.toFixed(0)} v${(v.speed*3.6).toFixed(0)} allow${(D.vAllow*3.6).toFixed(0)} ref${(track.v[i]*3.6).toFixed(0)} d${D.loc.d.toFixed(1)} line${track.line[i].toFixed(1)} L${(-track.L[i]).toFixed(0)} R${track.R[i].toFixed(0)} off${D.target} steer${v.steer.toFixed(2)} sa${(v.steerAngle*57.3).toFixed(0)} b${(v.beta*57.3).toFixed(0)} thr${v.throttle.toFixed(1)} brk${v.brake.toFixed(1)} gl${v.gLat.toFixed(2)} g${v.gear} nos${v.nosActive?1:0}`); } }
