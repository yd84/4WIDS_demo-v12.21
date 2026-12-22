import {beginEscape,escapeStep,reverseGuide} from './escape.js';
import {bedHeight} from './bed.js';
// The ribbon and steering controller sample the same world-space path. Only the
// pedal and steering inputs enter the existing four-wheel physics solver.
import {sandWeight} from './sand-shape.js';
import { A, B, R } from './physics.js';
import { rocksNear, START_HEADING } from './world.js';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const signedAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));
const spacing=.32;
const radians=Math.PI/180;
const slowBend={gain:.88,maxCurvature:.64};
const tightDetour={gain:1.5,maxCurvature:.78};

// Obstacles are deliberately inflated to allow for the vehicle's swept corners.
function extension(start, goal, count, obstacles, arc, turnSteps=0) {
  const points=[];
  let {X,Y,heading}=start;
  let margin=Infinity, firstUnsafe=count;
  const changeNeeded=signedAngle(goal-heading);
  // A steering arc with a tighter centre and curved shoulders. The integral
  // is exactly one, so headings remain between the entry and exit tangents.
  const fraction=t=>{
    const u=clamp((t-.28)/.44,0,1);
    return .52*t+.48*(u-Math.sin(2*Math.PI*u)/(2*Math.PI));
  };
  for(let i=0;i<count;i++){
    // Spread the heading change along the bend so the entry and exit both
    // carry curvature. The extra horizon checks the exit tangent for hazards.
    const target=arc.sand ? start.heading+28*radians*clamp(((i+1)*spacing-11)/9,0,1) : goal;
    const error=signedAngle(target-heading);
    const curvature=clamp(turnSteps && i<turnSteps ? changeNeeded*(fraction((i+1)/turnSteps)-fraction(i/turnSteps))/spacing : error*arc.gain,
                          -arc.maxCurvature,arc.maxCurvature);
    const change=curvature*spacing;
    X+=spacing*Math.cos(heading+.5*change);
    Y+=spacing*Math.sin(heading+.5*change);
    heading+=change;
    points.push({X,Y,heading,curvature});
    for(const rock of obstacles){
      // On a tight detour use the swept body rectangle plus tracking margin.
      // The rock's bounding circle still contains every vertex of its footprint.
      const dx=rock.X-X,dy=rock.Y-Y,r=Math.max(rock.rx,rock.ry);
      let gap=Math.hypot(dx,dy)-r-1.6;
      if(arc===tightDetour && gap<2){
        const c=Math.cos(heading),s=Math.sin(heading);
        gap=Math.hypot(Math.max(0,Math.abs(c*dx+s*dy)-1.01),
                       Math.max(0,Math.abs(-s*dx+c*dy)-.77))-r-.24;
      }
      margin=Math.min(margin,gap);
      if(gap<0)firstUnsafe=Math.min(firstUnsafe,i);
    }
  }
  return {points,margin,firstUnsafe};
}

export class CruisePlanner {
  constructor(random=Math.random,encounters=null) {
    this.encounters=encounters;
    this.random=random;
    this.points=[];
    this.cursor=0;
    this.target={X:0,Y:0};
    this.commandValue={throttle:0,brake:0,steer:0,direction:1};
    this.preview=Array.from({length:25},()=>({X:0,Y:0}));
  }
  start(vehicle,forwardHeading,entry=false,turnPreview=false) {
    this.escape=null;this.stalled=0;this.attempts=0;
    this.lastCollision=vehicle.collisionCount;
    Object.assign(this.commandValue,{direction:1,crab:0,throttle:0,brake:0,steer:0});
    this.tail=null;
    this.randomTail=[];
    this.forward=forwardHeading;
    if(this.encounters)entry=this.encounters.start(entry);
    this.obstacles=vehicle.obstacles || rocksNear;
    this.points=[{X:vehicle.X,Y:vehicle.Y,heading:vehicle.heading,curvature:0,speed:0}];
    this.cursor=0;
    this.side=this.random()<.5?-1:1;
    this.leg=0;
    this.braking=false;
    this.approachDecel=0;
    this.blocked=false;
    this.retryTime=0;
    // Only the offline preview opens on this approach. These are steering
    // targets for the ordinary planner, never positions for either car.
    if(turnPreview){
      const hazards=this.obstacles(vehicle.X,vehicle.Y,22);
      const run=extension(vehicle,vehicle.heading,10,hazards,slowBend);
      const bend=extension(run.points.at(-1),this.forward-60*radians,41,hazards,
        {gain:1/spacing,maxCurvature:.455});
      if(run.firstUnsafe===10&&bend.firstUnsafe===41){
        for(const p of run.points.concat(bend.points)){
          p.speed=1.27;this.points.push(p);
        }
        this.side=1;this.leg++;
      }
    }
    // Only stage an oblique crossing at the original start. Follow a
    // shallow arc out of the bed before rejoining the random legs.
    if(entry && Math.hypot(vehicle.X,vehicle.Y)<.2 && vehicle.speed<.2 &&
        Math.abs(signedAngle(vehicle.heading-START_HEADING))<.04 &&
        Math.abs(signedAngle(vehicle.heading-forwardHeading))<.63){
      const n=104;
      const approach=extension(vehicle,vehicle.heading,n,this.obstacles(vehicle.X,vehicle.Y,n*spacing+4),{sand:true,gain:1/spacing,maxCurvature:.11});
      if(approach.firstUnsafe===n){
        this.encounters?.opening();
        // Accelerate across the split surface, then lift for the deep
        // middle and build speed again on the approach to the hard exit.
        for(const [i,pt] of approach.points.entries()){
          const f=(i+1)*spacing;
          pt.speed=f<6 ? 5.2 : f<12 ? 5.2-.44*(f-6)
                    : f<21 ? 2.56+.10*(f-12) : Math.min(4.6,3.46+.34*(f-21));
          this.points.push(pt);
        }
      }
    }
    this.extendAhead(vehicle);
  }
  // Append only beyond the committed preview. The forecast, steering and
  // visible ribbon must see exactly the same nodes, even while turning.
  crossing(start,p){
    const dx=p.X-start.X,dy=p.Y-start.Y,range=Math.hypot(dx,dy);
    if(range<6||range>33||dx*Math.cos(this.forward)+dy*Math.sin(this.forward)<4)return null;
    const aim=Math.atan2(dy,dx);
    const count=Math.ceil((range+25)/spacing);
    const obstacles=this.obstacles(start.X,start.Y,count*spacing+3);
    let best=null,score=-Infinity;
    for(const offset of [0,-9,9,-18,18,-27,27,-36,36]){
      const goal=aim+offset*radians;
      if(Math.abs(signedAngle(goal-this.forward))>65*radians||
         Math.abs(signedAngle(goal-start.heading))>108*radians)continue;
      const arc=extension(start,goal,count,obstacles,slowBend,Math.min(30,Math.ceil(.55*range/spacing)));
      let enter=-1,exit=0,split=0,deep=0;
      for(let i=0;i<arc.firstUnsafe;i++){
        const q=arc.points[i],w=sandWeight(p,q.X,q.Y);
        if(w>.05)exit=i;
        if(w>.55)deep++;
        if(enter<0||i-enter<10){
          const c=Math.cos(q.heading),s=Math.sin(q.heading);
          const x=q.X+A*c,y=q.Y+A*s;
          const l=sandWeight(p,x-B*s,y+B*c),r=sandWeight(p,x+B*s,y-B*c);
          if(enter<0&&Math.max(l,r)>.55)enter=i;
          split+=Math.abs(l-r);
        }
        if(exit&&i-exit>18)break;
      }
      // Both an approach and a dry exit with steering room must fit before
      // the first obstacle. Prefer a staggered entry over a head-on one.
      if(enter<6||deep<16)continue;
      // Accelerate into the turn as the first tyre crosses the boundary.
      // Score the actual rise along the bend and favour split contact.
      const bend=enter+1;
      const pivot=arc.points[bend];
      const direction=signedAngle(pivot.heading-this.forward)>0?-1:1;
      for(const turn of [direction,-direction,0]){
        let path=arc.points,limit=arc.firstUnsafe;
        if(turn){
          const rel=signedAngle(pivot.heading-this.forward);
          const goal=clamp(rel+turn*76*radians,-54*radians,54*radians);
          if(Math.abs(goal-rel)<45*radians)continue;
          const heading=this.forward+goal;
          const out=extension(pivot,heading,count-bend-1,obstacles,{gain:1/spacing,maxCurvature:0.49});
          path=arc.points.slice(0,bend+1).concat(out.points);
          limit=bend+1+out.firstUnsafe;
        }
        let last=0,full=0;
        for(let i=enter;i<limit;i++){
          const q=path[i],w=sandWeight(p,q.X,q.Y);
          if(w>.05)last=i;
          if(w>.55)full++;
        }
        if(full<16||last+22>=limit||last+13>156)continue;
        const a=path[bend],b=path[bend+9];
        const gain=bedHeight(b.X,b.Y)-bedHeight(a.X,a.Y);
        const quality=10*gain+split-.04*Math.abs(offset)+(turn?6:0);
        if(quality<=score)continue;
        score=quality;
        best=path.slice(0,last+13);
        for(let i=0;i<best.length;i++){
          const q=best[i],s=(i-bend)*spacing;
          const target=s<-1.4?Math.sqrt(1.5**2+2.3*(-s-1.4)):
                       s<7?5.1:Math.max(3.45,5.1-.38*(s-7));
          // Speed planner only. The physics solver retains the full
          // friction-circle, load, steering and motor constraints.
          q.lateral=turn&&s>=-1.4&&s<6?4.65:1.85;
          q.speed=Math.min(5.1,target,Math.sqrt(q.lateral/Math.max(.01,Math.abs(q.curvature))));
        }
      }
    }
    return best;
  }
  extendAhead(vehicle) {
    // Alternate the direction of travel across the forward sector. Choosing
    // both the length and the heading produces broad sweeps and tighter bends.
    while(!this.blocked && this.points.length-this.cursor<44){
      const start=this.points[this.points.length-1];
      if(this.tail?.length){this.points.push(...this.tail);this.tail=null;continue;}
      const crossing=this.encounters?.select(vehicle,p=>this.crossing(start,p));
      if(crossing){
        this.randomTail.length=0;
        // Bound the live preview at 200 nodes. Only append the far exit
        // later, never rebase the live cursor separately from the forecast.
        this.points.push(...crossing.slice(0,126));
        this.tail=crossing.slice(126);
        this.side=signedAngle(crossing.at(-1).heading-this.forward)>0?-1:1;
        this.leg++;
        continue;
      }
      // A long random leg used to postpone the next visibility check
      // by up to 28 m. Commit in short batches until a crossing is found.
      if(this.randomTail.length){
        this.points.push(...this.randomTail.splice(0,8));
        continue;
      }
      const broad=(this.leg%5===3);
      const commit=this.leg===0 ? 24+Math.floor(this.random()*8)
                               : broad? 76+Math.floor(this.random()*12) : 34+Math.floor(this.random()*12);
      const count=commit+22;
      const obstacles=this.obstacles(start.X,start.Y,count*spacing+3);
      const desired=this.side*(broad ? 29+this.random()*17 : 42+this.random()*17);
      const apex=(.42+.15*this.random())*commit*spacing;
      const slow=broad?3.35+.4*this.random():1.12+.26*this.random(), fast=(broad?4.95:4.55)+.33*this.random();
      const rate=1.05+.25*this.random();
      let best, bestScore=Infinity;
      for(const angle of [desired,0,-15,15,-30,30,-45,45,-57,57,-67,67]){
        const path=extension(start,this.forward+angle*radians,count,obstacles,slowBend,commit);
        const hazard=path.firstUnsafe<count ? 1000+(count-path.firstUnsafe)*18 : 0;
        const cost=hazard+Math.max(0,1.1-path.margin)*14+Math.abs(angle-desired)*.06;
        if(cost<bestScore){bestScore=cost;best=path;}
        if(cost===0)break;
      }
      if(best.firstUnsafe<commit+3){
        // A narrow approach can require turning sooner than a cruising arc.
        // Use a tighter first arc, then test its exit back toward the forward sector.
        for(const side of [1,-1])for(const angle of [77,59,40]){
          const goal=this.forward+side*angle*radians;
          const first=extension(start,goal,17,obstacles,tightDetour);
          if(first.firstUnsafe<17)continue;
          for(const exit of [0,side*36,side*63,-side*36]){
            const second=extension(first.points[16],this.forward+exit*radians,count-17,obstacles,tightDetour);
            const firstUnsafe=17+second.firstUnsafe;
            const margin=Math.min(first.margin,second.margin);
            const hazard=firstUnsafe<count?1000+(count-firstUnsafe)*18:0;
            const cost=hazard+Math.max(0,1.1-margin)*14+Math.abs(side*angle-desired)*.06+4;
            if(cost<bestScore){
              bestScore=cost;best={points:[...first.points,...second.points],firstUnsafe,margin};
            }
          }
        }
      }
      const safe=Math.max(0,best.firstUnsafe-2);
      const length=Math.min(commit,safe);
      for(let i=0;i<length;i++){
        const point=best.points[i];
        // Tyre lateral demand grows with speed squared. Slow a brisk leg too
        // when obstacle avoidance has selected a tighter path.
        const cornerSpeed=Math.sqrt(1.85/Math.max(.01,Math.abs(point.curvature)));
        // Enter on the brakes, reach a slower apex, then build speed while
        // the chassis is still cornering. v² = v_apex² + 2 a |s−s_apex|.
        const targetSpeed=Math.sqrt(slow*slow+2*rate*Math.max(0,Math.abs((i+1)*spacing-apex)-.65));
        point.speed=Math.min(fast,targetSpeed,cornerSpeed);
        if(this.encounters&&length===commit&&i>=8)this.randomTail.push(point);
        else this.points.push(point);
      }
      if(length===commit){
        this.leg++;
        this.side=-this.side;
      }
      if(length<commit)this.blocked=true;
    }
  }
  locate(state) {
    // Keep the cursor monotone. A driver can have residual reverse velocity
    // at handover, in which case the first segment stays available to rejoin.
    let i=this.cursor;
    while(i<this.points.length-2){
      const a=this.points[i], b=this.points[i+1];
      if((state.X-b.X)*(b.X-a.X)+(state.Y-b.Y)*(b.Y-a.Y)<0)break;
      i++;
    }
    if(i>=32){this.points.splice(0,i-1);i=1;}
    this.cursor=i;
    this.extendAhead(state);
  }
  projection(state) {
    const i=this.cursor,a=this.points[i],b=this.points[i+1];
    if(!b)return i;
    const t=((state.X-a.X)*(b.X-a.X)+(state.Y-a.Y)*(b.Y-a.Y))/(spacing*spacing);
    return i+clamp(t,0,1);
  }
  point(index,out) {
    const base=Math.min(Math.floor(index),this.points.length-1);
    const a=this.points[base],b=this.points[Math.min(base+1,this.points.length-1)];
    const t=clamp(index-base,0,1);
    out.X=a.X+t*(b.X-a.X);out.Y=a.Y+t*(b.Y-a.Y);
    return out;
  }
  recover(vehicle,dt){
    const v=this.commandValue;
    const exit=escapeStep(this.escape,vehicle,this.forward,dt,v);
    if(!exit)return v;
    this.escape=null;this.points=exit;this.cursor=0;
    this.blocked=false;this.stalled=0;this.retryTime=0;this.approachDecel=0;
    this.braking=false;this.side=signedAngle(exit.at(-1).heading-this.forward)>0?-1:1;
    this.lastCollision=vehicle.collisionCount;
    this.extendAhead(vehicle);
    return v;
  }
  command(vehicle,dt) {
    if(this.escape)return this.recover(vehicle,dt);
    // Only the live planner may replace a route. The lookahead replays
    // previously committed points and never makes a recovery decision.
    if(this.obstacles){
      const end=this.blocked&&(this.points.length-1-this.projection(vehicle))*spacing<.90;
      const contact=vehicle.collisionCount!==this.lastCollision;
      this.lastCollision=vehicle.collisionCount;
      const trying=this.commandValue.throttle>.05||end;
      this.stalled=trying&&vehicle.speed<.20?this.stalled+dt:0;
      if((end&&vehicle.speed<.24)||(contact&&vehicle.speed<.5)||this.stalled>1.2){
        this.escape=beginEscape(vehicle,this.attempts++);
        this.encounters?.release();
        this.tail=null;this.randomTail.length=0;
        return this.recover(vehicle,dt);
      }
      if(vehicle.speed>1.5)this.attempts=0;
    }
    if(this.blocked){
      this.retryTime+=dt;
      if(this.retryTime>=1.25){
        this.blocked=false;
        this.retryTime=0;
      }
    }
    this.locate(vehicle);
    const progress=this.projection(vehicle);
    const immediate=this.points[Math.min(this.points.length-1,this.cursor+4)];
    const lookahead=Math.abs(immediate.curvature)>.4 ? 1.15 : 1.75+.25*Math.min(vehicle.speed,4);
    const point=this.point(progress+lookahead/spacing,this.target);
    const dx=point.X-vehicle.X,dy=point.Y-vehicle.Y;
    const lateral=-Math.sin(vehicle.heading)*dx+Math.cos(vehicle.heading)*dy;
    const curvature=2*lateral/Math.max(.35,dx*dx+dy*dy);
    const tangent=Math.tan(vehicle.limit);
    const available=Math.min(tangent/(A+B*tangent),1.02/(1+.16*vehicle.speed**2));
    const steer=clamp(curvature/available,-1,1);
    // Brake before a change in speed or curvature. The stopping-distance
    // envelope links the speed schedule to distance travelled, not wall time.
    const first=Math.min(this.points.length-1,this.cursor+1);
    let speedSquared=this.points[first].speed**2;
    const end=Math.min(this.points.length,first+42);
    for(let i=first;i<end;i+=2){
      const ahead=this.points[i],range=Math.max(0,(i-progress)*spacing);
      speedSquared=Math.min(speedSquared,ahead.speed**2+2*1.15*range);
    }
    let speed=Math.sqrt(Math.min(speedSquared,(immediate.lateral??2.1)/Math.max(.01,Math.abs(curvature))));
    if(Math.abs(immediate.curvature)>.67)speed=Math.min(speed,1.1);
    if(this.blocked){
      const toEnd=Math.max(0,(this.points.length-1-progress)*spacing-.35);
      speed=Math.min(speed,Math.sqrt(2*1.5*toEnd));
    }
    const cmd=this.commandValue;
    cmd.direction=1;cmd.steer=steer;
    // Sand slip can keep turning the body after the path straightens.
    // Lead the steering correction by the estimated yaw over half a second.
    if(immediate.lateral){
      const yaw=signedAngle(vehicle.heading-this.forward)+.5*vehicle.r;
      const side=Math.sign(yaw);
      const bound=clamp((64*radians-Math.abs(yaw))/(16*radians),-.55,1);
      if(steer*side>bound)cmd.steer=side*bound;
    }
    // A falling speed schedule calls for the disc brakes even before an
    // appreciable speed error develops. Estimate -½ d(v²)/ds over one metre;
    // speed feedback eases off the pedal if the car is already too slow.
    const aheadIndex=Math.min(this.points.length-1,first+3);
    const plannedDecel=clamp((this.points[first].speed**2-this.points[aheadIndex].speed**2)
                            /(2*spacing*Math.max(1,aheadIndex-first)),0,1.5);
    this.approachDecel+=(1-Math.exp(-dt/.16))*(plannedDecel-this.approachDecel);
    this.speedTarget=speed;
    this.braking=pedalsForSpeed(cmd,speed,vehicle.u,this.approachDecel,this.braking);
    return cmd;
  }
  guidePoints(rendered) {
    if(this.escape)return reverseGuide(this.escape,rendered);
    if(!this.points.length)return [];
    const progress=this.projection(rendered);
    const nose=1.08, index=progress+nose/spacing;
    const count=Math.min(this.preview.length,1+Math.floor((this.points.length-1-index)*spacing/.25));
    if(count<2){
      // The drivable path can end beneath the vehicle when an obstacle closes the route.
      // Keep a heading cue between the front wheel contact patches, inside the tyre footprint.
      for(let i=0;i<2;i++){
        const ahead=i===0 ? A-R : A+R;
        this.preview[i].X=rendered.X+ahead*Math.cos(rendered.heading);
        this.preview[i].Y=rendered.Y+ahead*Math.sin(rendered.heading);
      }
      return this.preview.slice(0,2);
    }
    const first=this.point(index,this.preview[0]);
    const shiftX=rendered.X+nose*Math.cos(rendered.heading)-first.X;
    const shiftY=rendered.Y+nose*Math.sin(rendered.heading)-first.Y;
    for(let i=0;i<count;i++) {
      const distance=i*.25,p=this.point(index+distance/spacing,this.preview[i]);
      const blend=Math.max(0,1-distance/2.5)**2;
      p.X+=shiftX*blend;p.Y+=shiftY*blend;
    }
    return count===this.preview.length?this.preview:this.preview.slice(0,count);
  }
}

// Share the speed schedule, while each branch closes its own speed loop.
export function pedalsForSpeed(cmd,speed,forwardSpeed,decel,braking){
  const error=speed-forwardSpeed;
  const brakeDemand=.64*decel-2.2*error;
  if(error<-.37 || (decel>.35 && brakeDemand>.45))braking=true;
  else if(error>-.10 && (decel<.16 || brakeDemand<.18))braking=false;
  cmd.brake=braking?clamp(Math.max((-error-.04)*.76,brakeDemand/4.8),0,1):0;
  cmd.throttle=braking||speed<.05||error<-.12?0:clamp(.14+error*.83,0,1);
  return braking;
}
