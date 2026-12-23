// Point requests change the path and speed targets only. Positions, steering
// angles, suspension stroke and wheel forces still come from the live solver.
import {clamp,extension,spacing,radians,signedAngle,slowBend} from './route-arcs.js';
import {bedHeight} from './bed.js';

const bearing=(from,to)=>Math.atan2(to.Y-from.Y,to.X-from.X);
const degrees=(a,b)=>signedAngle(a-b)/radians;
const step=(p,along,left=0)=>({
  X:p.X+along*Math.cos(p.heading)-left*Math.sin(p.heading),
  Y:p.Y+along*Math.sin(p.heading)+left*Math.cos(p.heading)
});
const height=p=>bedHeight(p.X,p.Y);
function dry(field,p,outside=0){
  for(const offset of outside?[0,-1.15,1.15,2.1*outside,3.1*outside]:[0,-1.15,1.15]){
    const q=step(p,0,offset);
    if(field.coverage(q.X,q.Y)>.005)return false;
  }
  return true;
}
// The front-steer-only chassis follows the outside of a four-wheel turn.
// Check its swept corridor too, especially near the rim of a sand patch.
function clearExit(field,rocks,path,n,side,grade){
  for(let i=n-4;i<path.length;i+=2){
    const outside=!grade&&i>=n+4?side:0;
    const p=path[i];
    if(!dry(field,p,outside))return false;
    if(outside){
      const q=step(p,0,2.4*outside);
      if(rocks.some(r=>Math.hypot(q.X-r.X,q.Y-r.Y)<1.65+Math.max(r.rx,r.ry)))return false;
    }
  }
  return true;
}

// Avoid a tight bend until the controller has enough distance to slow down.
// Search from near to far. Score the rise over a wheelbase, not a single
// triangle that might be on a stone or beside a patch of sand.
function bend(planner,start,vehicle,grade){
  const field=planner.encounters.field;
  const rocks=planner.obstacles(start.X,start.Y,32);
  const rel=degrees(start.heading,planner.forward);
  const lead=planner.points.length===1?Math.max(8,Math.ceil((vehicle.speed**2-2)/(2*1.15*spacing))):8;
  const side=rel<0?-1:1;
  for(let n=lead;n<=lead+30;n+=6){
    let best=null,score=-Infinity;
    for(const dir of [side,-side]){
      for(const angle of new Set([clamp(rel*dir,24,48),48,32])){
        const approach=planner.forward+angle*dir*radians;
        if(Math.abs(degrees(approach,start.heading))>n*6)continue;
        const line=extension(start,approach,n,rocks,{gain:1/spacing,maxCurvature:.31},n);
        if(line.firstUnsafe<n)continue;
        const exit=planner.forward-dir*57*radians;
        const turn=extension(line.points.at(-1),exit,32,rocks,{gain:1/spacing,maxCurvature:grade ? .41 : .455});
        if(turn.firstUnsafe<29)continue;
        const path=line.points.concat(turn.points.slice(0,25));
        if(!clearExit(field,rocks,path,n,dir,grade))continue;
        const p=turn.points[3];
        const slope=Math.abs(height(step(p,.85))-height(step(p,-.85)))/1.7;
        if(grade&&slope<.046)continue;
        const quality=(grade?Math.min(slope,.15)*16:0)+Math.min(1,turn.margin)
          -.012*Math.abs(degrees(approach,start.heading));
        if(quality<=score)continue;
        for(const [i,q] of path.entries()){
          if(!grade&&i>=n-3&&i<=n+10)q.turnSite=true;
          // Build genuine combined pitch and roll by driving through the
          // bend under load, or hold a steady crawl for the radius comparison.
          const before=Math.max(0,(n-i-1)*spacing);
          q.speed=grade?(i<n?Math.sqrt(1.42**2+1.85*before):3.6)
            :Math.sqrt(1.32**2+1.9*before);
          q.speed=Math.min(q.speed,4.3,Math.sqrt((grade?3.25:1.85)/Math.max(.01,Math.abs(q.curvature))));
        }
        best=path;score=quality;
      }
    }
    if(best)return best;
  }
  return null;
}

// Advance a short distance toward the nearest viable site. Retest the
// approach from the new heading, with a full obstacle buffer past the join.
function approach(planner,start,heading,steps=18){
  const rocks=planner.obstacles(start.X,start.Y,(steps+19)*spacing+4);
  let best=null,score=Infinity;
  for(const offset of [0,-18,18,-36,36,-58,58]){
    const angle=clamp(degrees(heading,planner.forward)+offset,-61,61);
    const goal=planner.forward+angle*radians;
    const arc=extension(start,goal,steps+19,rocks,slowBend,steps);
    if(arc.firstUnsafe<steps+15)continue;
    const cost=Math.abs(degrees(goal,heading))+.18*Math.abs(degrees(goal,start.heading))-Math.min(6,arc.margin);
    if(cost>=score)continue;
    best=arc.points.slice(0,steps);score=cost;
    for(const q of best)q.speed=Math.min(4.7,Math.sqrt(2/Math.max(.01,Math.abs(q.curvature))));
  }
  return best;
}

function sand(planner,start){
  const field=planner.encounters.field;
  const sites=field.ahead(start,planner.forward);
  for(const p of sites){
    const range=Math.hypot(p.X-start.X,p.Y-start.Y);
    if(range<6)continue;
    if(range<=33){
      const path=planner.crossing(start,p);
      if(path)return path;
    }
    if(range>23){
      const path=approach(planner,start,bearing(start,p),Math.min(26,Math.ceil((range-21)/spacing)));
      if(path)return path;
    }
  }
  return approach(planner,start,planner.forward);
}

export function demoRoute(planner,start,vehicle){
  if(planner.requested==='sand')return sand(planner,start);
  return bend(planner,start,vehicle,planner.requested==='suspension')||
    approach(planner,start,planner.forward);
}
