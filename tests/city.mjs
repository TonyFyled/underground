import { buildMap } from '../src/world/mapdata.js';
import { RoadNet } from '../src/world/roadnet.js';
import { City } from '../src/world/citygen.js';
const net=new RoadNet(buildMap()); const t=performance.now(); const c=new City(net); console.log('city ms',(performance.now()-t).toFixed(0));
for (const k of ['buildings','lamps','signs','trees','signals','props','pillars','steam','containers','beacons']) console.log(k,c[k].length);
const s={}; c.buildings.forEach(b=>s[b.style]=(s[b.style]||0)+1); console.log('styles',s, 'tallest', Math.max(...c.buildings.map(b=>b.y+b.h)).toFixed(0));
