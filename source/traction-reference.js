import {DT} from './physics.js';

const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const touchesSand=car=>car.wheels.some(w=>w.sand>.045 && w.Fz>0);

// The two polylines trace the same physical point on each model, the
// projection of the rear axle midpoint. All positions stay in world space.
export function rearMidpoint(car){
  const left=car.wheels[2],right=car.wheels[3];
  return {X:(left.X+right.X)/2,Y:(left.Y+right.Y)/2};
}
function record(path,car) {
  const point=rearMidpoint(car);
  if(!path.length){path.push({...point,s:0});return;}
  const head=path[path.length-1];
  const ds=Math.hypot(point.X-head.X,point.Y-head.Y);
  if(ds<.045)return;
  point.s=head.s+ds;
  path.push(point);
  while(path[0].s<point.s-7)path.shift();
}

export function createTractionReference() {
  const actual=[],equal=[];
  let other=null,age=0,visibleAge=0,clear=0,still=0,armed=true,cooldown=0;
  let before=null;
  function finish() {
    other=null;before=null;
    actual.length=0;equal.length=0;
  }
  function reset() {
    finish();age=clear=still=cooldown=0;armed=true;
  }
  // Called immediately before the main car integrates this same command.
  // Only the comparison car is advanced here. Never close the planner's
  // steering or throttle feedback loop on the position of this reference.
  function step(car,command,defer=false) {
    const sand=touchesSand(car);
    clear=sand?0:clear+DT;
    if(!other){
      cooldown=Math.max(0,cooldown-DT);
      if(clear>.7)armed=true;
      if(!armed||cooldown||!sand||car.u<.12||(command.throttle||0)<.05||
         command.direction<0||command.brake>0)return;
      other=car.fork();other.equalTorque=true;
      age=visibleAge=still=0;armed=false;
    }
    // Keep both numerical trajectories in sync during narration, then
    // give the surviving comparison its own fade-in after camera return.
    visibleAge=defer?0:visibleAge+DT;
    age+=DT;
    still=car.speed<.12?still+DT:0;
    if(age>16.0||clear>2.95||still>.95||car.u<-.08){
      finish();cooldown=5;return;
    }
    record(actual,car);
    record(equal,other);
    before=rearMidpoint(other);
    other.step(command);
  }
  function sample(rendered,alpha) {
    if(!other||!visibleAge)return null;
    const at=rearMidpoint(other);
    at.X=before.X+alpha*(at.X-before.X);
    at.Y=before.Y+alpha*(at.Y-before.Y);
    const weight=smooth(visibleAge/.32)*smooth(Math.min(16.0-age,2.95-clear,.95-still)/.66);
    return {actual,equal,liveEnd:rearMidpoint(rendered),referenceEnd:at,weight};
  }
  return {step,reset,sample,get active(){return !!other;}};
}
