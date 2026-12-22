import {clearance,rockGap} from './rock-contact.js';

// Slow parking manoeuvres only. The faster cruise keeps its larger margins.
// Sample corners every 8 cm. Four substeps make one 32 cm cruise node.
const ds=.08, rad=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a));
function advance(p,d,k){
  const turn=d*k,h=p.heading+turn*.5;
  return {X:p.X+d*Math.cos(h),Y:p.Y+d*Math.sin(h),heading:p.heading+turn,curvature:k};
}
function gap(p,rocks){return clearance(p.X,p.Y,p.heading,rocks);}
const origin=v=>({X:v.X,Y:v.Y,heading:v.heading,curvature:0,speed:0});

// Check both flanks and a complete departure, not merely a free front bumper.
// The clearance requirement grows as the car pulls away from a touching face.
function departure(start,forward,rocks,attempt){
  let best=null;
  const initial=gap(start,rocks);
  for(const degrees of [0,23,-23,42,-42,59,-59,72,-72]){
    const goal=forward+degrees*rad;
    if(Math.abs(angle(goal-start.heading))>2.70)continue;
    let p=start,margin=1.5,valid=true;
    const path=[start];
    for(let i=1;i<=112;i++){
      const k=clamp(angle(goal-p.heading)*1.6,-.57,.57);
      p=advance(p,ds,k);
      const g=gap(p,rocks);
      const minimum=Math.min(.28,Math.max(0,initial-.02)+i*ds*.17);
      if(g<minimum-1e-5){valid=false;break;}
      margin=Math.min(margin,g+Math.max(0,1-i*ds)*.5);
      if(i%4===0){
        p.speed=Math.min(2.05,1.28+.17*Math.max(0,i*ds-2.8));
        path.push(p);
      }
    }
    if(!valid)continue;
    const side=Math.sign(angle(goal-start.heading));
    const score=Math.min(.85,margin)-.003*Math.abs(degrees)-.10*Math.abs(angle(goal-start.heading))
      +(attempt%2&&side<0?.04:0);
    if(!best||score>best.score)best={path,score};
  }
  return best;
}

function escapeRoute(v,forward,rocks,attempt){
  const start=origin(v);
  const free=departure(start,forward,rocks,attempt);
  if(free)return {exit:free.path};
  let best=null,partial=null;
  const startYaw=Math.abs(angle(v.heading-forward));
  for(const k of [0,.21,-.21,.43,-.43]){
    let p=start;
    const path=[start];
    const initial=gap(start,rocks);
    for(let i=1;i<=56;i++){
      // Back straight first so that the leading corners can clear the rock.
      const length=i*ds;
      p=advance(p,-ds,i<=5?0:k);
      const clearance=gap(p,rocks);
      if(clearance<Math.min(.26,Math.max(0,initial-.02)+.18*length)-1e-5 ||
         Math.abs(angle(p.heading-forward))>Math.max(73*rad,startYaw+.005))break;
      path.push(p);
      if(i%4||i<8)continue;
      const score=clearance-.36*Math.abs(k)-.06*length;
      if(!partial||score>partial.score)partial={path:path.slice(),score};
      if(best&&length>best.length+.65)break;
      const out=departure(p,forward,rocks,attempt);
      if(!out)continue;
      const cost=length+1.7*Math.abs(k)-.85*out.score;
      if(!best||cost<best.cost)best={path:path.slice(),cost,length};
      if(out.score>.28)break;
    }
  }
  if(best)return best;
  // A boulder at the flank can make every straight or curved retreat
  // impossible. Try a parallel four-wheel diagonal with the same swept
  // footprint. Prefer a complete exit over another parking adjustment.
  for(const degrees of [-25,25,-43,43,-54,54]){
    const crab=degrees*rad;
    const c=Math.cos(start.heading+crab),s=Math.sin(start.heading+crab);
    const path=[start];
    for(let i=1;i<=44;i++){
      const length=i*ds;
      const p={...start,X:start.X-length*c,Y:start.Y-length*s};
      const room=gap(p,rocks);
      if(room<Math.min(.18,.12*length)-1e-5)break;
      path.push(p);
      if(i%4||i<8)continue;
      const score=room-.12*length;
      if(!partial||score>partial.score)partial={path:path.slice(),score,crab};
      const out=departure(p,forward,rocks,attempt);
      if(!out)continue;
      const cost=length+.4*Math.abs(crab)-.85*out.score;
      if(!best||cost<best.cost)best={path:path.slice(),cost,length,crab};
      break;
    }
  }
  return best??partial;
}

export function beginEscape(v,attempt){
  return {phase:'stop',elapsed:0,attempt,rocks:v.obstacles(v.X,v.Y,18),path:[],cursor:0,
    hits:v.collisionCount,stalled:0,wait:0,canProbe:attempt===0&&v.speed<.06&&Math.abs(v.drive)<.05};
}
const stop={direction:1,steer:0,crab:0,brake:.8,throttle:0};

// A resting nose close to a rock can still have a small gap after rebound.
// Ignore a flank or a rear contact even if it is the closest obstacle.
function frontGap(v,rocks){
  const c=Math.cos(v.heading),s=Math.sin(v.heading),normal={};
  let nearest=Infinity;
  for(const rock of rocks){
    const radius=1.5+Math.max(rock.rx,rock.ry);
    if((rock.X-v.X)**2+(rock.Y-v.Y)**2>radius*radius)continue;
    const d=rockGap(v.X,v.Y,c,s,rock,normal);
    if(normal.px>.75&&normal.nx<-.32)nearest=Math.min(nearest,d);
  }
  return nearest;
}

function probe(state,v,dt,cmd){
  const start=state.start;
  const range=frontGap(v,state.rocks);
  const contact=v.collisionCount!==state.hits&&range<.006;
  state.hits=v.collisionCount;
  // Count only sustained resistance under drive. Short breaks in contact
  // from the impulse solver should not restart the observation interval.
  if(contact)state.lastTouch=state.elapsed;
  const loaded=state.elapsed-state.lastTouch<.06&&range<.006&&v.drive>.20&&
    Math.abs(v.u)<.07&&v.wheels.some(w=>w.motorTorque>0);
  state.stalled=Math.max(0,state.stalled+(loaded?dt:-2*dt));
  // A glancing contact can slide along the rock without ever fully
  // stalling. Bound the push in time as well as displacement and yaw.
  if(state.unloadAt===undefined&&(state.stalled>=.78||state.elapsed>=2.2))state.unloadAt=state.elapsed;
  const release=state.unloadAt===undefined?0:(state.elapsed-state.unloadAt)/.26;
  const drift=Math.hypot(v.X-start.X,v.Y-start.Y);
  if(release>=1||range>.19||drift>.22||Math.abs(v.heading-start.heading)>.085||v.speed>.29){
    // Release, settle and plan again at the measured pose. The earlier
    // clearance check never commits the vehicle to a reverse path.
    state.phase='stop';state.elapsed=0;state.wait=.35;state.stalled=0;
    return;
  }
  cmd.brake=0;
  const ramp=clamp(state.elapsed/.82,0,1);
  const effort=.11+.37*ramp*ramp*(3-2*ramp);
  const creep=Math.min(.18,.11+.7*Math.max(0,range));
  const limit=clamp(.16+3*(creep-v.u),0,.48);
  cmd.throttle=Math.min(effort,limit)*(1-release*release*(3-2*release));
}

// Commands only: no correction to vehicle position, yaw, wheel speed or time.
// Return a new committed forward path after coming to rest in the clear.
export function escapeStep(state,v,forward,dt,cmd){
  Object.assign(cmd,stop);
  state.elapsed+=dt;
  if(state.phase==='probe')return probe(state,v,dt,cmd);
  if(state.phase==='stop'){
    if(v.speed>.06||Math.abs(v.r)>.08)return;
    // The static tyre solver holds the car while the brake actuator releases.
    cmd.brake=0;
    if(state.elapsed<.18)return;
    if((state.wait-=dt)>0)return;
    state.rocks=v.obstacles(v.X,v.Y,18);
    const route=escapeRoute(v,forward,state.rocks,state.attempt);
    if(route?.exit)return route.exit;
    if(!route){state.wait=1;return;}
    if(state.canProbe&&frontGap(v,state.rocks)<=.16){
      state.canProbe=false;state.phase='probe';state.start=origin(v);
      state.elapsed=0;state.lastTouch=-Infinity;state.hits=v.collisionCount;
      return probe(state,v,dt,cmd);
    }
    state.canProbe=false;state.attempt++;
    state.crab=route.crab||0;state.phase=state.crab?'align':'reverse';state.path=route.path;
    state.cursor=0;state.elapsed=0;state.stalled=0;state.hits=v.collisionCount;
  }
  cmd.crab=state.crab;
  if(state.phase==='align'){
    cmd.brake=0;
    if(state.elapsed<.5&&v.wheels.some(w=>Math.abs(w.delta-state.crab)>.04))return;
    state.phase='reverse';state.elapsed=0;
  }
  const path=state.path;
  while(state.cursor<path.length-1){
    const p=path[state.cursor],q=path[state.cursor+1];
    if((v.X-q.X)*(q.X-p.X)+(v.Y-q.Y)*(q.Y-p.Y)<0)break;
    state.cursor++;
  }
  const next=path[Math.min(path.length-1,state.cursor+1)];
  const left=Math.max(0,path.length-2-state.cursor)*ds+Math.hypot(v.X-next.X,v.Y-next.Y);
  const aim=path[Math.min(path.length-1,state.cursor+10)];
  const x=aim.X-v.X,y=aim.Y-v.Y;
  const lateral=-Math.sin(v.heading)*x+Math.cos(v.heading)*y;
  const k=state.crab?clamp(angle(v.heading-path[0].heading)*1.4,-.19,.19):clamp(2*lateral/Math.max(.28,x*x+y*y),-.60,.60);
  const speed=Math.max(0,-v.u*Math.cos(state.crab)-v.v*Math.sin(state.crab));
  const limit=Math.min(state.crab?.76:1.05,Math.sqrt(2*1.20*Math.max(0,left-.06)));
  state.stalled=speed<.055?state.stalled+dt:0;
  // Re-check rear swept corners against the actual pose, including steering
  // lag and sideways slip. Stop early if there is no longer braking room.
  const stopping=.09+speed*.15+speed*speed/4;
  let safe=true;
  for(let d=.08;d<stopping+.08;d+=.08){
    const pose=state.crab?{X:v.X-d*Math.cos(v.heading+state.crab),Y:v.Y-d*Math.sin(v.heading+state.crab),
      heading:v.heading-d*k}:advance(v,-d,k);
    if(gap(pose,state.rocks)<Math.min(.10,d*.105)){safe=false;break;}
  }
  if(!safe||left<.095||state.cursor===path.length-1||state.elapsed>7||
      state.stalled>1.05||(state.hits!==v.collisionCount&&state.cursor>0)){
    state.phase='stop';state.elapsed=0;state.path=[];return;
  }
  state.hits=v.collisionCount;
  cmd.steer=clamp(k/(1.02/(1+.16*speed*speed)),-1,1);
  cmd.direction=-1;
  cmd.brake=speed>limit+.05?clamp(.17+(speed-limit)*1.15,0,1):0;
  cmd.throttle=cmd.brake?0:clamp(.11+(limit-speed)*1.22,0,1);
}

export function reverseGuide(state,v){
  if(state.phase!=='reverse')return [];
  const path=state.path,i=state.cursor;
  // The first visible mark sits just behind the rear wheels. As on the
  // forward route, show fascia travel through the last planned centre.
  const points=[];
  for(let n=i;n<path.length;n+=2){
    const p=n===i?v:path[n];
    points.push({X:p.X-1.08*Math.cos(p.heading),Y:p.Y-1.08*Math.sin(p.heading)});
  }
  return points;
}
