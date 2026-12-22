import {SandEncounters} from '../sand-encounters.js';
// Repeatable, accelerated headless cruise. The production camera starts
// at 0.40 rad. Keep the planner reference identical to the browser's.
import assert from 'node:assert/strict';
import {createSandField} from '../sand-field.js';
import {createTractionReference} from '../traction-reference.js';
import {Vehicle, DT} from '../physics.js';
import {CruisePlanner} from '../cruise-planner.js';
import {createHistory} from '../pack-chart.js';
import {estimateEnvelopes} from '../envelope.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createSuspensionEvent} from '../suspension-event.js';
const duration=Number(process.argv[2]??600);
const forward=.40+Math.PI/2;
const seeds=process.argv.slice(3).length ? process.argv.slice(3).map(Number) : [7719,55,216];
for(const seed of seeds){
  let x=seed,slow=0,stall=0,maxTurn=0,events=0,points=0,passes=0;
  const rng=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/2**32);
  const field=createSandField(),policy=new SandEncounters(field,()=>true,rng);
  const traction=createTractionReference(),car=new Vehicle({grip:field.grip}),plan=new CruisePlanner(rng,policy),chart=createHistory();
  const look=createShotLookahead(),detector=createSuspensionEvent();
  plan.start(car,forward,true);look.start(car,plan);
  for(let k=0;k<duration/DT;k++){
    const cmd=plan.command(car,DT);
    const previous=traction.active;
    traction.step(car,cmd);
    if(!previous&&traction.active)passes++;
    car.step(cmd);
    for(const w of car.wheels)assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-7);
    if(k%24===0&&traction.active){
      const {actual,equal,referenceEnd}=traction.sample(car,1);
      assert.ok(actual.length<164 && equal.length<164 && Number.isFinite(referenceEnd.X+referenceEnd.Y));
    }
    const e=detector.update(car,cmd,DT);
    look.step(car,plan,e,DT);
    if(e.entered)events++;
    chart.sample(car.packPower,DT);
    slow=car.speed<.1?slow+DT:0;stall=Math.max(stall,slow);
    maxTurn=Math.max(maxTurn,Math.acos(Math.cos(car.heading-forward))*180/Math.PI);
    points=Math.max(points,plan.points.length);
    if(k%240===0){
      const r=estimateEnvelopes(car);
      assert.ok(r.every(c=>c.bands.every(([a,b])=>Number.isFinite(a+b)&&a<=b)));
      assert.ok(Number.isFinite(car.packPower+car.speed+car.X+car.Y+car.heading+car.z));
    }
  }
  const round=x=>+x.toFixed(3);
  const result={duration,seed,steps:car.tick,metres:round(car.distance),maxTurnDeg:round(maxTurn),collisions:car.collisionCount,
    longestStop:round(stall),largestPath:points,passes,events,drawWh:round(car.drawWh),recoveredWh:round(car.recoveredWh)};
  console.log(JSON.stringify(result));
  if(stall>5||maxTurn>90||points>200||car.collisionCount)process.exitCode=1;
}
