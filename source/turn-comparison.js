import {pedalsForSpeed} from './cruise-planner.js';
import {FOCUS_ARC} from './suspension-shot.js';

const smooth=x=>x<=0?0:x>=1?1:x*x*x*(10+x*(6*x-15));
const hard=car=>car.wheels.every(w=>w.sand<.01&&w.mu>1);
const front=car=>({X:(car.wheels[0].X+car.wheels[1].X)*.5,
                   Y:(car.wheels[0].Y+car.wheels[1].Y)*.5});
function append(path,p){
  const a=path.at(-1),ds=a?Math.hypot(p.X-a.X,p.Y-a.Y):0;
  if(a&&ds<.047)return;
  path.push({X:p.X,Y:p.Y,s:a?a.s+ds:0});
  while(path[0].s<path.at(-1).s-7)path.shift();
}

// Choose only between eligible shots. A single opening sand encounter
// does not break a tie, so the first dry bend keeps its normal criterion.
export function preferTurnShot(turns,suspensions,sandStories){
  return turns<suspensions||(turns===suspensions&&sandStories>=turns+2);
}

const bendThreshold=Math.sin(40*Math.PI/180);

// A bend must already have begun. Check the committed route for a sustained
// change in heading and avoid promising a dry comparison over an upcoming bed.
export function turnEligible(car,planner,preferTurn=false){
  if(planner.requested==='turn'&&!planner.points[planner.cursor+3]?.turnSite)return false;
  const minCurvature=preferTurn ? .11 : .15;
  if(car.u<.74||car.speed>2.8||Math.abs(car.r)<minCurvature*car.u||!hard(car)||car.wheels.some(w=>w.Fz<=0))return false;
  const side=Math.sign(car.r),w=car.wheels;
  if(side*planner.commandValue.steer<(preferTurn ? .21 : .28)||side*(w[0].delta+w[1].delta)<.19||
     side*(w[2].delta+w[3].delta)>-.14)return false;
  let bend=0;
  for(let i=planner.cursor+1;i<=planner.cursor+17;i++){
    const p=planner.points[i];
    if(!p||p.lateral||car.grip.coverage?.(p.X,p.Y)>.01)return false;
    bend=Math.max(bend,side*Math.sin(p.heading-car.heading));
  }
  return bend>(preferTurn ? bendThreshold : .84);
}

export function createTurnComparison(){
  const actual=[],equal=[],pedals={direction:1,steer:0};
  let other=null,braking=false,previous,livePrevious,collisions,entry,side,age=0,focus=0,release=0;
  let distance=10;
  let lastFocus=0,progress=0,progressOut=0,fadeTime=0;
  const ring={phase:'focus',progress:0,seconds:0,turn:true};
  function interrupt(immediate=false){
    if(other){
      lastFocus=focus;
      release=.8;
    }
    other=null;
    if(immediate)focus=release=0;
  }
  // Called just AFTER the live tick. Both axles of the comparison model
  // have their own tyre forces. Only the two front servo targets are copied.
  function step(car,planner,allowed,preferTurn=false){
    if(!allowed||planner.escape||planner.blocked){
      if(other)interrupt();
      return;
    }
    if(!other){
      if(release||!turnEligible(car,planner,preferTurn))return;
      other=car.fork();
      for(let i=2;i<4;i++)other.wheels[i].delta=other.wheels[i].target=0;
      braking=planner.braking;
      previous=livePrevious=front(other);collisions=car.collisionCount;
      entry=car.heading;side=Math.sign(car.r);
      actual.length=equal.length=0;
      append(actual,previous);append(equal,previous);
      age=progress=focus=fadeTime=ring.progress=0;distance=10;
      return;
    }
    previous=front(other);
    pedals.steer=planner.commandValue.steer;
    braking=pedalsForSpeed(pedals,planner.speedTarget,other.u,planner.approachDecel,braking);
    other.step(pedals,null,car.wheels);
    // Contact, loss of grip, or recovery would compare different manoeuvres.
    if(car.collisionCount!==collisions||other.collisionCount!==collisions||
       car.u<.28||other.u<.28||!hard(car)||!hard(other)){
      interrupt();return;
    }
    // Record completed steps only. The interpolated tip occupies the
    // remaining fraction of the new step and must never double back.
    append(actual,livePrevious);append(equal,previous);
    livePrevious=front(car);
    const length=actual.at(-1).s;
    if(!fadeTime){
      progress=Math.max(progress,Math.min(.78,.78*Math.max(length/5.18,age/9.5)));
      if(length>=5.18||age>=9.5||Math.abs(car.heading-entry)>2.16||
         (age>1.2&&side*car.r<-.05*car.u)){
        fadeTime=age;progressOut=progress;
      }
    }
  }
  // Time dilation changes presentation only. Both solvers still use DT,
  // and a keyboard or gamepad takeover resumes real time immediately.
  function advance(seconds){
    if(!other){
      release=Math.max(0,release-seconds);
      focus=lastFocus*smooth(release/.8);
      return seconds;
    }
    age+=seconds;
    const out=fadeTime?(age-fadeTime)/1.45:0;
    if(out>=1){interrupt(true);return seconds;}
    if(fadeTime)progress=progressOut+(1-progressOut)*out;
    ring.progress=progress*FOCUS_ARC;
    focus=smooth(age/1.45)*(1-smooth(out));
    const dx=livePrevious.X-actual[0].X,dy=livePrevious.Y-actual[0].Y;
    distance=10+2.55*smooth((Math.hypot(dx,dy)-1.5)/3);
    const metresPerSecond=.85-.49*smooth((actual.at(-1).s-2.6)/1.25);
    const rate=Math.min(.76,metresPerSecond/Math.max(1,other.speed));
    return seconds*(1-(1-rate)*smooth(age/.64)*(1-smooth(out)));
  }
  function sample(car,alpha){
    if(!other)return null;
    const at=front(other);
    at.X=previous.X+alpha*(at.X-previous.X);
    at.Y=previous.Y+alpha*(at.Y-previous.Y);
    return {actual,equal,turn:true,side,liveEnd:front(car),referenceEnd:at,
      weight:smooth(age/.66)*(1-smooth(fadeTime?(age-fadeTime)/1.16:0))};
  }
  return {step,advance,sample,interrupt,ring,get active(){return !!other;},
    get focus(){return focus;},get distance(){return distance;}};
}
