import { buildMap } from '../src/world/mapdata.js';
import { RoadNet } from '../src/world/roadnet.js';
import { Track, TRACKS } from '../src/world/track.js';
const net = new RoadNet(buildMap());
for (const d of TRACKS) { try { const t0=performance.now(); const t=new Track(net,d); const minW=Math.min(...t.L.map((l,i)=>l+t.R[i])); const vm=Math.min(...t.v);
 console.log(d.id.padEnd(10), (t.length/1000).toFixed(2)+'km', 'ref', t.refTime.toFixed(1)+'s', 'avg', (t.length/t.refTime*3.6).toFixed(0), 'minW', minW.toFixed(1), 'vmin', (vm*3.6).toFixed(0), 'gates', t.gates.length, (performance.now()-t0).toFixed(0)+'ms'); } catch(e){ console.log(d.id,'FAIL',e.message);} }
