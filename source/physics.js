import {rockGap} from './rock-contact.js';
import {fragmentsNear,samplePebbles} from './pebble-contact.js';
import {MU} from './sand-field.js';
export {MU};
import {staticContact} from './static-contact.js';
import {allocate} from './allocator.js';
import {settleElectricalStep} from './energy.js';
import {Suspension} from './suspension.js';
import {RIDE_HEIGHT_LIFT} from './suspension-linkage.js';
import {groundHeight,rocksNear,START_HEADING} from './world.js';

export const DT=1/240, A=.78, B=.66, R=.245, M=88, IZ=31, IW=.16, G=9.81;
const deg=Math.PI/180;
export const GOVERNED_SPEED=20/3.6; // m/s
export const STEER_RATE=2.5, MAX_STEER=70*deg;
// Unsaturated lateral tire demand for one physics step in the steered wheel frame.
export function lateralForceDemand(vLong,vLat,arm) {
  const cy=2200/Math.max(.75,Math.abs(vLong));
  return -cy*vLat/(1+DT*cy*(1/M+arm*arm/IZ));
}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>clamp(t,0,1)**2*(3-2*clamp(t,0,1));
const toward=(x,y,n)=>x+clamp(y-x,-n,n);
const MAX_WHEEL_TORQUE=42;
export function steeringLimit(kmh) {
  return (kmh<=10?70-35*smooth(kmh/10):35-20*smooth((kmh-10)/10))*deg;
}
function makeWheel(x,y) {
  return {x,y,X:0,Y:0,h:0,hubH:0,mu:MU,sand:0,sinkage:0,rollingCoefficient:.007,Fz:M*G/4,Fx:0,Fy:0,vLong:0,vLat:0,slip:0,powerLoss:0,
    travel:0,delta:0,target:0,torque:0,request:0,rawRequest:0,omega:0,angle:0,activity:0,
    applied:0,contact:{},motorTorque:0,brakeTorque:0,powerOmega:0,motorPower:0,busPower:0,electricalLossPower:0,brakeHeatPower:0};
}

// Resolve the wheel inertia and the same combined-slip tire law used by v6.
// Total braking can oppose rotation or lock the wheel. If the full requested
// brake would reverse it, solve for the smaller static reaction at zero speed.
function prepareWheel(w,s,c) {
  const initial=w.omega;
  w.applied=toward(w.torque,w.request,110*DT);
  const rolling=w.rollingCoefficient*w.Fz*R*Math.tanh(.35*initial);
  const cx=1650/Math.max(.75,Math.abs(w.vLong)),lx=w.x*s-w.y*c,ly=w.x*c+w.y*s;
  const gain=cx/(1+DT*cx*(R*R/IW+1/M+lx*lx/IZ));
  const lateral=lateralForceDemand(w.vLong,w.vLat,ly);
  let side=lateral,offset=gain*(R*initial-w.vLong-DT*R*rolling/IW);
  // On a rock, the stationary contact can be carrying a large preload.
  // Retain that shear at brake release: zero angular velocity alone would
  // otherwise erase it instantly and kick the vehicle into the obstacle.
  if(w.contact.preload){
    const {preload,hx,hy}=w.contact;
    offset+=preload*(c*hx+s*hy)*(1-gain*DT*R*R/IW);
    side+=preload*(c*hy-s*hx);
    w.contact.preload=w.Fz>0?preload*Math.exp(-DT*(12+90*Math.abs(w.vLong))):0;
    if(w.contact.preload<1e-5)w.contact.preload=0;
  }
  Object.assign(w.contact,{gain,side,rolling,offset});
}
function advanceWheel(w,driveDirection) {
  const initial=w.omega,demand=w.applied;
  const {gain,side:lateral,rolling,offset}=w.contact,capacity=w.mu*w.Fz;
  function response(torque) {
    const applied=torque-rolling;
    const longitudinal=offset+gain*DT*R*torque/IW;
    const magnitude=Math.hypot(longitudinal,lateral);
    const scale=magnitude>capacity?capacity/magnitude:1;
    w.Fx=longitudinal*scale;w.Fy=lateral*scale;
    return initial+(applied-R*w.Fx)*DT/IW;
  }
  w.motorTorque=0;w.brakeTorque=0;
  const free=response(0);
  w.omega=free;
  const propel=driveDirection*demand>0 && driveDirection*initial>=0 && driveDirection*w.vLong>=-.12;
  const powered=propel?response(demand):free;
  if (propel && driveDirection*powered>=0) {
    w.motorTorque=demand;w.omega=powered;
  } else if (free*demand<0 && initial*demand<=0) {
    w.brakeTorque=demand;
    w.omega=response(demand);
    if (free*w.omega<0) {
      let low=0, high=1;
      for(let i=0;i<32;i++) {
        const mid=(low+high)/2;
        if(response(mid*demand)*free>0)low=mid;else high=mid;
      }
      w.brakeTorque=high*demand;
      response(w.brakeTorque);w.omega=0;
    }
  } else if (propel) w.omega=response(0);
  w.torque=w.motorTorque+w.brakeTorque;
  const midpoint=(initial+w.omega)/2;
  w.powerOmega=midpoint; // time-centred shaft speed for torque × angular displacement
  w.angle+=midpoint*DT;
}
export class Vehicle {
  constructor({ground=groundHeight,obstacles=rocksNear,pebbles=ground===groundHeight?fragmentsNear:null,grip=()=>MU,X=0,Y=0,heading=START_HEADING,activeSuspension=true,equalTorque=false}={}) {
    Object.assign(this,{ground,obstacles,pebbles,grip,activeSuspension,equalTorque,X,Y,heading,u:0,v:0,r:0,z:0,pitch:0,roll:0,p:0,q:0,
      speed:0,tick:0,heaveRate:0,pitchRate:0,rollRate:0,ax:0,ay:0,steer:0,drive:0,brake:0,
      limit:steeringLimit(0),yawMomentRequest:0,activity:0,collisionCount:0,lastImpact:0,distance:0,packPower:0,drawWh:0,recoveredWh:0});
    this.wheels=[makeWheel(A,B),makeWheel(A,-B),makeWheel(-A,B),makeWheel(-A,-B)];
    this.fragments=[];this.fragmentX=Infinity;this.fragmentY=Infinity;
    this.locate();
    this.sampleGrip();
    this.z=this.wheels.reduce((v,w)=>v+w.h,0)/4+RIDE_HEIGHT_LIFT;
    this.pitch=this.p;this.roll=this.q;
    this.suspension=new Suspension(this,M,R,G);
    for(const w of this.wheels) w.previousH=w.h;
    this.hitNormal={};this.nearby=[];this.rockX=Infinity;this.rockY=Infinity;
  }
  // A branch shares the terrain functions and immutable rocks only. Each
  // wheel's tyre solve, the suspension integrator and the DC ledger are private.
  fork() {
    const other=Object.assign(Object.create(Object.getPrototypeOf(this)),this);
    other.wheels=this.wheels.map(w=>({...w,contact:{...w.contact}}));
    other.suspension=Object.assign(Object.create(Object.getPrototypeOf(this.suspension)),this.suspension);
    other.nearby=this.nearby.slice();other.hitNormal={};
    return other;
  }
  locate(dt=0) {
    // One local broad phase per metre. 2.5 m covers the body's half diagonal,
    // the tyre envelope and the next metre of motion, in either direction.
    if(this.pebbles&&(this.X-this.fragmentX)**2+(this.Y-this.fragmentY)**2>1){
      this.fragments=this.pebbles(this.X,this.Y,2.5,this.obstacles);
      this.fragmentX=this.X;this.fragmentY=this.Y;
    }
    const c=Math.cos(this.heading),s=Math.sin(this.heading);
    for(const w of this.wheels){
      w.X=this.X+c*w.x-s*w.y;w.Y=this.Y+s*w.x+c*w.y;
      w.previousH=w.h;
      if(this.grip.coverage){
        w.sand=this.grip.coverage(w.X,w.Y);
        // Shallow contact approximation. Support length grows with sqrt(z)
        // and pressure with z^1.1. At nominal load the settlement is 21 mm.
        const slip=Math.min(1,Math.abs(R*w.omega-w.vLong)/Math.max(1,Math.abs(w.vLong)));
        const target=w.sand*Math.min(.045,.021*(Math.max(0,w.Fz)/(M*G/4))**.625*(1+.55*slip));
        w.sinkage+=dt?(1-Math.exp(-dt/.065))*(target-w.sinkage):target-w.sinkage;
        if(w.sinkage<1e-7)w.sinkage=0;
        // Soil compaction acts as an extra resisting moment at the hub.
        w.rollingCoefficient=.007+w.sand*(.015+.38*w.sinkage/R);
      }
      w.bedH=w.h=this.ground(w.X,w.Y)-w.sinkage;
      samplePebbles(w,this.heading,R,this.fragments,this.ground);
    }
    const [a,b,d,e]=this.wheels;
    // A single stone changes one unsprung mass, not the whole road grade.
    this.p=(a.bedH+b.bedH-d.bedH-e.bedH)/(4*A);
    this.q=(a.bedH+d.bedH-b.bedH-e.bedH)/(4*B);
  }
  // Keep the contact coefficient paired with the force it limited. Sample
  // once at the start of each integration step, just like the slip velocity.
  sampleGrip() {
    this.splitGrip=false;
    for(const w of this.wheels){
      w.mu=this.grip(w.X,w.Y);
      if(w.mu!==MU)this.splitGrip=true;
    }
  }
  control(input,frontOnly=null) {
    const dt=2*DT;
    this.steer=toward(this.steer,clamp(input.steer||0,-1,1),2*dt);
    this.brake=toward(this.brake,clamp(input.brake||0,0,1),6*dt);
    const requested=(input.direction<0?-1:1)*clamp(input.throttle||0,0,1);
    this.drive=toward(this.drive,input.brake>0?0:requested,2.5*dt);
    const t=Math.tan(this.limit);
    let k=this.steer*Math.min(t/(A+B*t),1.02/(1+.16*this.speed**2));
    if(frontOnly){
      // With a straight rear axle, each front knuckle implies curvature
      // tan(delta)/(wheelbase + y*tan(delta)) at the rear axle centre.
      // The yaw controller must not try to reproduce the four-steer yaw.
      const l=Math.tan(frontOnly[0].target),r=Math.tan(frontOnly[1].target);
      k=.5*(l/(2*A+B*l)+r/(2*A-B*r));
    }
    // At parking speed a common steering offset lets all four corners
    // back diagonally out of a confined gap, with yaw still closed-loop.
    const crab=clamp(input.crab||0,-this.limit,this.limit);
    const drift=this.v-(frontOnly?A*this.r:this.u*Math.tan(crab));
    const frontLoad=this.wheels[0].Fz+this.wheels[1].Fz;
    const rearLoad=this.wheels[2].Fz+this.wheels[3].Fz;
    const sumLoad=frontLoad+rearLoad;
    const meanMu=this.splitGrip ? this.wheels.reduce((sum,w)=>sum+w.mu*w.Fz,0)/Math.max(1,sumLoad) : MU;
    const maxR=.88*meanMu*G/Math.max(.7,this.speed);
    const rGoal=clamp(this.u*k,-maxR,maxR), err=rGoal-this.r;
    const mz=IZ*3.3*err,fyTotal=M*(this.u*rGoal-1.8*drift);
    this.yawMomentRequest=mz;
    const assist=clamp(.9*(Math.abs(drift)-.12)+.8*(Math.abs(err)-.25),0,1)*smooth((this.speed-.12)/.68);
    const gf=G*this.p/Math.hypot(1,this.p,this.q),governor=clamp((GOVERNED_SPEED-this.speed)/.9,0,1);
    // Both coast and uphill drive must balance the *same* gravity component.
    // The pedal crossfade below already controls the onset of propulsion.
    // Scaling grade compensation with pedal position a second time can
    // actually send a lightly driven vehicle backwards on a moderate incline.
    const uphill=Math.sign(this.drive)*gf>0 ? gf : 0;
    // Extend hill-start compensation to local wheel normals at crawl speed.
    // The required extra torque remains subject to grip, slew and motor limits.
    let climb=0,climbMoment=0;
    if(this.speed<.85&&requested){
      for(const w of this.wheels){
        climb+=w.verticalContact*w.stoneSlopeX/M;
        climbMoment+=w.verticalContact*(w.x*w.stoneSlopeY-w.y*w.stoneSlopeX);
      }
      const blend=1-smooth((this.speed-.2)/.65);
      climb*=blend;climbMoment*=blend;
    }
    const driveAccel=2.4*this.drive*governor+uphill;
    const coast=gf-2.05*Math.tanh(6*this.u),braking=gf-4.8*Math.tanh(7*this.u)*this.brake;
    // Crossfade coast to pedal commands. Full throttle leaves downhill gravity unopposed.
    const driveMix=requested===0?Math.abs(this.drive)**4:smooth(Math.abs(this.drive)*4);
    const brakeMix=smooth(this.brake*5);
    const accel=(1-brakeMix)*(driveMix*driveAccel+(1-driveMix)*coast+
      (climb*requested>0?clamp(climb,-3.5,3.5):0))+brakeMix*braking;
    this.activity=0;
    for(const w of this.wheels){
      const geom=Math.atan2(k*w.x+Math.tan(crab),1-k*w.y),U=this.u-this.r*w.y,W=this.v+this.r*w.x;
      // Resolve the desired axle side force between its two contact patches.
      // Actual normal loads include the active struts and the local road input.
      const axleLoad=w.x>0?frontLoad:rearLoad;
      const axleDemand=fyTotal/2+.75*mz*w.x/(2*A*A);
      const sideReserve=Math.sqrt(Math.max(0,(w.mu*w.Fz)**2-w.Fx**2));
      const fy=clamp(axleDemand*w.Fz/Math.max(axleLoad,1),-.92*sideReserve,.92*sideReserve);
      const rollDirection=Math.sign(U)||Math.sign(requested)||1;
      const velocityHeading=Math.atan2(W*rollDirection,Math.max(.3,Math.abs(U)));
      // Invert the same unsaturated lateral tire law used for the contact force.
      // Reverse travel reverses the steering correction for the same side force.
      const arm=w.x*Math.cos(w.delta)+w.y*Math.sin(w.delta);
      const sideGain=lateralForceDemand(w.vLong,-1,arm);
      const speed=Math.hypot(U,W);
      const slipAngle=Math.asin(clamp(fy/(sideGain*Math.max(.3,speed)),-.25,.25));
      const correction=assist*clamp(velocityHeading-geom,-.9,.9)
        +rollDirection*smooth((speed-.35)/1.2)*slipAngle;
      w.target=frontOnly ? (w.x>0?frontOnly[w.y>0?0:1].target:0)
                         : clamp(geom+correction,-this.limit,this.limit);
      const yawFx=-(.25*mz*assist+climbMoment)*w.y/(4*B*B);
      const fxCap=Math.sqrt(Math.max(0,(w.mu*w.Fz)**2-fy**2));
      const demand=M*accel*w.Fz/Math.max(sumLoad,1)+yawFx;
      const rolling=w.rollingCoefficient*w.Fz*Math.tanh(.35*w.omega), slip=assist*12*(R*w.omega-w.vLong);
      // Preserve the original demand even when this corner cannot deliver it.
      w.rawRequest=R*(demand+rolling-slip);
      w.request=clamp(R*(clamp(demand,-fxCap,fxCap)+rolling-slip),-MAX_WHEEL_TORQUE,MAX_WHEEL_TORQUE);
      w.activity=clamp(Math.abs(correction)*3+Math.abs(yawFx)/25,0,1);
      this.activity=Math.max(this.activity,w.activity);
    }
  }
  step(input={},report=null,frontOnly=null) {
    const dt=DT;
    // End-of-last-step wheel positions already equal the current rigid pose.
    this.sampleGrip();
    this.suspension.step(this,dt);
    if((this.tick++%2)===0) this.control(input,frontOnly);
    const driveDirection=input.throttle>0 && !(input.brake>0) ? (input.direction<0?-1:1) : 0;
    const gScale=G/Math.hypot(1,this.p,this.q);
    // Horizontal components of the support normals act at the individual
    // contact patches. They are separate from friction-limited tyre shear.
    let bumpX=0,bumpY=0,bumpYaw=0;
    for(const w of this.wheels){
      const x=-w.verticalContact*w.stoneSlopeX,y=-w.verticalContact*w.stoneSlopeY;
      bumpX+=x;bumpY+=y;bumpYaw+=w.x*y-w.y*x;
    }
    const holdX=(M*gScale*this.p-bumpX)/4,holdY=(M*gScale*this.q-bumpY)/4;
    const holdForce=Math.hypot(holdX,holdY);
    // Static contact must balance the slope and leave no yaw moment.
    // A weak corner need not carry a full quarter of the load. Keep the
    // previous dry-road solution when all four corners can support it.
    // Hill-start assist keeps the holding brakes engaged while a launch
    // request builds against the grade or a loaded stone. A light command
    // must release too, as soon as it reaches its own smaller setpoint.
    const startHold=driveDirection && driveDirection*(4*holdX)>0 &&
      (Math.abs(this.p)>.02||bumpX||bumpYaw) &&
      this.speed<.002 && this.wheels.every(w=>!w.omega) &&
      driveDirection*this.drive<Math.min(input.throttle,.21)-1e-6;
    const nearRest=(!driveDirection||startHold) && Math.hypot(this.u,this.v)<(this.splitGrip ? .055 : .035) &&
      Math.abs(this.r)<.035 && this.wheels.every(w=>Math.abs(R*w.omega)<.07);
    const balanced=nearRest && !bumpYaw && holdForce*R<=MAX_WHEEL_TORQUE &&
      this.wheels.every(w=>w.Fz>0 && w.mu*w.Fz>=holdForce);
    const holding=balanced || (nearRest && (this.splitGrip||bumpYaw!==0) &&
      staticContact(this.wheels,4*holdX,4*holdY,MAX_WHEEL_TORQUE/R,-bumpYaw));
    if (holding) {this.u=0;this.v=0;this.r=0;}
    let Fx=bumpX,Fy=bumpY,Mz=bumpYaw;
    for(const w of this.wheels){
      w.delta=toward(w.delta,w.target,STEER_RATE*dt);
      const c=Math.cos(w.delta),s=Math.sin(w.delta),U=this.u-this.r*w.y,W=this.v+this.r*w.x;
      w.vLong=U*c+W*s;w.vLat=-U*s+W*c;
      prepareWheel(w,s,c);
    }
    this.referenceLimited=!!allocate(this.wheels,driveDirection,dt,R,MAX_WHEEL_TORQUE,MU,IW,110,this.splitGrip,this.equalTorque,report);
    for(const w of this.wheels){
      const c=Math.cos(w.delta),s=Math.sin(w.delta);
      if(holding) {
        const hx=balanced?holdX:w.contact.holdX,hy=balanced?holdY:w.contact.holdY;
        w.Fx=c*hx+s*hy;w.Fy=-s*hx+c*hy;
        w.contact.preload=(startHold||bumpX||bumpY||bumpYaw)?1:0;
        w.contact.hx=hx;w.contact.hy=hy;
        w.brakeTorque=R*w.Fx;w.torque=w.brakeTorque;
        w.omega=0;w.motorTorque=0;w.powerOmega=0;
      } else advanceWheel(w,driveDirection);
      const vSlip=R*w.omega-w.vLong;
      w.slip=Math.hypot(vSlip,w.vLat);
      w.powerLoss=Math.max(0,w.Fx*vSlip-w.Fy*w.vLat);
      const bx=c*w.Fx-s*w.Fy,by=s*w.Fx+c*w.Fy;
      Fx+=bx;Fy+=by;Mz+=w.x*by-w.y*bx;
    }
    settleElectricalStep(this,input.brake>0,dt);
    this.ax=Fx/M-gScale*this.p-.4*this.u*Math.abs(this.u)/M;
    this.ay=Fy/M-gScale*this.q-.35*this.v*Math.abs(this.v)/M;
    // The tyre impulse is resolved in the axes at the start of the step.
    // Integrate that frozen force in inertial space, then rotate velocity into
    // the new body axes. A turn alone must not create translational energy.
    const u=this.u+dt*this.ax,v=this.v+dt*this.ay;
    const c=Math.cos(this.heading),s=Math.sin(this.heading);
    const dx=dt*(this.u+u)/2,dy=dt*(this.v+v)/2;
    this.X+=c*dx-s*dy;this.Y+=s*dx+c*dy;
    const dr=dt*Mz/IZ,turn=dt*(this.r+dr/2);
    this.r+=dr;this.heading+=turn;
    const ct=Math.cos(turn),st=Math.sin(turn);
    this.u=ct*u+st*v;this.v=ct*v-st*u;
    this.collide();
    // Phase the guide arrows by actual integrated travel (exclude any overlap
    // correction). The dashboard and planner read the same end-of-step limit.
    this.distance+=Math.hypot(dx,dy);
    this.speed=Math.hypot(this.u,this.v);
    this.limit=steeringLimit(this.speed*3.6);
    this.locate(dt);

  }
  collide() {
    if(Math.hypot(this.X-this.rockX,this.Y-this.rockY)>4){
      this.nearby=this.obstacles(this.X,this.Y,10);
      this.rockX=this.X;this.rockY=this.Y;
    }
    const c=Math.cos(this.heading),s=Math.sin(this.heading);
    for(const rock of this.nearby){
      const dx=rock.X-this.X,dy=rock.Y-this.Y;
      if(Math.hypot(dx,dy)>1.32+Math.max(rock.rx,rock.ry))continue;
      const depth=-rockGap(this.X,this.Y,c,s,rock,this.hitNormal);
      if(depth<=0)continue;
      const {nx,ny,px,py}=this.hitNormal;
      this.X+=(c*nx-s*ny)*(depth+1e-7);this.Y+=(s*nx+c*ny)*(depth+1e-7);
      const arm=px*ny-py*nx,vn=(this.u-this.r*py)*nx+(this.v+this.r*px)*ny;
      if(vn>=0)continue;
      const impulse=-1.04*vn/(1/M+arm*arm/IZ);
      this.u+=nx*impulse/M;this.v+=ny*impulse/M;this.r+=impulse*arm/IZ;
      this.collisionCount++;this.lastImpact=impulse;
    }
  }
}
