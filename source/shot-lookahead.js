// Rehearse the live cruise on an isolated copy, 120 physics ticks ahead.
// The authoritative vehicle, its clock, its planner and its PRNG are untouched.
import {CruisePlanner} from './cruise-planner.js';
import {createSuspensionEvent} from './suspension-event.js';
import {forecastMask} from './traction-story.js';
import {DT} from './physics.js';
import {turnEligible} from './turn-comparison.js';

const LEAD=Math.round(.5/DT), RING=LEAD+2;
const noop=()=>{};
function pathReader(live){
  const p=new CruisePlanner(noop);
  p.extendAhead=noop;
  p.forward=live.forward;
  p.points=live.points.slice();p.cursor=live.cursor;
  p.braking=live.braking;p.approachDecel=live.approachDecel;
  p.blocked=false;p.retryTime=0;
  return p;
}
function knownCommand(p,car,blocked){
  p.locate(car); // advance on committed points only, including index rebasing
  const count=p.points.length-p.cursor;
  if(count>=44 && !blocked)return true;
  if(count<12)return false; // steering target and local brake gradient need known nodes
  // A new leg can only append nodes. The original cruise references at most
  // 42 ahead; a further speed-limit node, even with zero speed, cannot lower
  // the demand when 2*a*distance >= the first node's speed². Check a possible
  // blocked terminal (the earliest is the presently known end) as well.
  // 0.32 m spacing, 1.15 m/s² preview braking and 1.5 m/s² stopping are from
  // CruisePlanner.command. Use the harsher case of a zero-speed unknown tail.
  const left=(p.points.length-1-p.projection(car))*.32;
  const first=p.points[p.cursor+1].speed**2;
  return 2*1.15*left>=first && 2*1.5*(left-.35)>=first;
}

export function createShotLookahead(){
  let ghost=null,reader=null,end=null,lastTick=-1;
  const detector=createSuspensionEvent();
  const transfers=new Uint8Array(RING);
  const report={lost:new Float64Array(4),extra:new Float64Array(4),added:new Float64Array(4)};
  // Test each participant against the same time window. Reject an early
  // partial group when another wheel will also be sustained in that window.
  const hits=new Uint8Array(8);
  function sustained(tick,transfer,steps=46){
    if(!(transfer&15)||!(transfer>>4))return false;
    hits.fill(0);
    for(let i=1;i<=steps;i++){
      const slot=(tick+i)%RING;
      if(ticks[slot]!==tick+i)return false;
      const bits=transfers[slot];
      for(let k=0;k<8;k++)hits[k]+=(bits>>k)&1;
    }
    let stable=0;
    for(let k=0;k<8;k++)if(hits[k]>=Math.ceil(steps*.82))stable|=1<<k;
    return stable===transfer;
  }
  // Audit predicted vehicle positions and event edges when the authoritative step arrives.
  const ticks=new Float64Array(RING).fill(-1), xs=new Float64Array(RING),
    ys=new Float64Array(RING), edges=new Uint8Array(RING);
  function reset(){
    ghost=null;reader=null;end=null;lastTick=-1;ticks.fill(-1);detector.reset();
  }
  function start(car,planner){
    reset();
    if(!planner.points.length)return;
    ghost=car.fork();reader=pathReader(planner);
    end=planner.points[planner.points.length-1];lastTick=car.tick;
  }
  function step(car,planner,actualEvent,dt){
    if(!ghost)return false;
    if(dt!==DT || lastTick+1!==car.tick){reset();return false;}
    lastTick=car.tick;
    const idx=car.tick%RING;
    if(ticks[idx]===car.tick &&
      (xs[idx]!==car.X || ys[idx]!==car.Y || edges[idx]!==+actualEvent.entered)){
      // An out-of-band change invalidates this rehearsal; never continue a
      // divergent forecast. A fresh cruise start creates a new isolated run.
      reset();return false;
    }
    const newEnd=planner.points[planner.points.length-1];
    if(end!==newEnd){
      const i=planner.points.indexOf(end);
      if(i<0){reset();return false;}
      for(let j=i+1;j<planner.points.length;j++)reader.points.push(planner.points[j]);
      end=newEnd;
    }
    if(ghost.tick<car.tick){
      // The forecast waited at an uncertain horizon and the actual vehicle
      // reached it. Use its completed step to advance the observer, preserving
      // its hysteresis and bend latch. Resume on newly committed path only.
      detector.update(car,planner.commandValue,dt);
      if(planner.points.length-planner.cursor<12)return false;
      ghost=car.fork();reader=pathReader(planner);
    }
    let fired=false;
    // Build the initial lead over several frames; no 120-step hitch at entry.
    for(let n=0;n<4 && ghost.tick<car.tick+LEAD;n++){
      if(!knownCommand(reader,ghost,planner.blocked))break;
      const cmd=reader.command(ghost,dt);
      ghost.step(cmd,report);
      const ev=detector.update(ghost,cmd,dt);
      const slot=ghost.tick%RING;
      transfers[slot]=ghost.splitGrip?forecastMask(ghost,report):0;
      ticks[slot]=ghost.tick;xs[slot]=ghost.X;ys[slot]=ghost.Y;edges[slot]=+ev.entered;
      // A very early event during warm-up or an ambiguous blocked route still
      // has the original real-time event as fallback. Do not flash a late preview.
      if(ev.entered && ghost.tick-car.tick>=LEAD-1)fired=true;
    }
    return fired;
  }
  // Consult the existing half-second prediction only at a competing cue.
  // A predicted turn cannot start a shot. The live wheels must confirm it.
  function turnAhead(){
    return !!ghost&&ghost.tick-lastTick>=LEAD-1&&turnEligible(ghost,reader,true);
  }
  return {start,step,reset,sustained,turnAhead};
}
