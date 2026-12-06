import { buildMap } from '../src/world/mapdata.js';
import { RoadNet } from '../src/world/roadnet.js';
const t=performance.now();
const net = new RoadNet(buildMap());
console.log('built in', (performance.now()-t).toFixed(0),'ms');
console.log('nodes',net.nodes.length,'edges',net.edges.length,'loops',net.loops.length,'walls',net.walls.length);
console.log('road km', (net.edges.reduce((s,e)=>s+e.len,0)/1000).toFixed(1));
const kinds={}; net.loops.forEach(l=>kinds[l.kind]=(kinds[l.kind]||0)+1); console.log(kinds);
const bad = net.loops.filter(l=>l.verts.some(v=>!Number.isFinite(v.ix+v.iz+v.h))); console.log('bad loops',bad.length);
