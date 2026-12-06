import { Vehicle } from '../src/sim/vehicle.js';
import { CARS, CAR } from '../src/sim/carspecs.js';
const flat = { ground(x,z,y,o){ o.y=0;o.nx=0;o.ny=1;o.nz=0;o.kind=0;o.e=null;o.node=null;return o; } };
const dt=1/120;
function run(car, secs, fn){ for(let t=0;t<secs;t+=dt){ if(fn(t)===false) return t; car.step(dt,flat);} return secs; }
const only = process.argv[2];
for (const spec of CARS){ if(only&&spec.id!==only) continue;
  let c=new Vehicle(spec); c.place(0,0,0,0); run(c,1,()=>{});
  const rest=c.py; let t100,t200,top;
  c.throttle=1; run(c,60,(t)=>{ const k=c.vLong*3.6; if(!t100&&k>=100)t100=t; if(!t200&&k>=200)t200=t; }); top=c.vLong*3.6;
  // braking
  c=new Vehicle(spec); c.place(0,0,0,0,100/3.6); run(c,0.3,()=>{c.throttle=0.3}); let x0=null;
  c.throttle=0;c.brake=1; const v0=c.vLong; x0=c.px; const tb=run(c,10,()=>c.vLong>0.5); const bd=c.px-x0;
  // skidpad: hold 110km/h and full steer
  const pad=(kmh)=>{ const d=new Vehicle(spec); d.place(0,0,0,0,kmh/3.6); let maxg=0,beta=0; run(d,4,(t)=>{ d.steer=1; d.throttle=d.vLong*3.6<kmh?0.6:0; if(t>2){maxg=Math.max(maxg,Math.abs(d.gLat));beta=Math.max(beta,Math.abs(d.beta));} }); return `${maxg.toFixed(2)}g/${(beta*57.3).toFixed(0)}° yr${d.yawRate.toFixed(2)} v${(d.speed*3.6).toFixed(0)}`; };
  // handbrake drift through a corner
  const sim=(f,T=3.2,v=95)=>{const d=new Vehicle(spec); d.place(0,0,0,0,v/3.6); let log=[],h0=0; run(d,T,(t)=>{ f(d,t); if(Math.round(t/dt)%48===0) log.push((d.beta*57.3).toFixed(0)); }); return `β ${log.join(' ')} turn ${(d.heading*57.3).toFixed(0)}° exit ${(d.speed*3.6).toFixed(0)}`;};
  const A=sim((d,t)=>{ d.steer=t<1.5?1:0; d.handbrake=t>0.15&&t<0.5?1:0; d.throttle=t>0.4?1:0.4; });
  const B=sim((d,t)=>{ d.steer=t<1.0?1:t<1.5?-1:0; d.handbrake=t>0.1&&t<0.4?1:0; d.throttle=1; });
  const C=sim((d,t)=>{ d.steer=1; d.handbrake=t>0.1&&t<0.4?1:0; d.throttle=1; },4.5);
  console.log(`${spec.id.padEnd(9)} rest=${rest.toFixed(3)} 0-100 ${t100?.toFixed(2)}s 0-200 ${t200?.toFixed(2)}s top ${top.toFixed(0)} brake100 ${bd.toFixed(1)}m | pad80 ${pad(80)} pad140 ${pad(140)} pad220 ${pad(220)} \n      corner: ${A}\n      catch : ${B}\n      hold  : ${C}`);
}
