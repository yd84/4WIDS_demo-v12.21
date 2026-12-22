import {RIDE_HEIGHT_LIFT} from './suspension-linkage.js';
import {wheelMotionRatio} from './suspension-transmission.js';

// Small-angle full-car vertical model. Each wheel carries an unsprung mass and
// a compliant unilateral tire. A parallel spring, damper and active actuator
// exert equal and opposite forces on that wheel and on the sprung chassis.
const HUB_MASS=5;
const SPRING=3300, DAMPER=190;
const TIRE_STIFFNESS=44000, TIRE_DAMPING=95;
const OLD_CG_ARM=.26, ROLL_ARM=OLD_CG_ARM+RIDE_HEIGHT_LIFT;
// Equivalent vertical forces at the wheel, after linkage leverage. The
// 6-degree bank alone needs about 229 N to oppose the passive spring.
const FORCE_LIMIT=315, FORCE_SLEW=3200;
const AXIAL_FORCE_LIMIT=1400;
const AXIAL_COPPER_LOSS=.000048; // illustrative W/N² at the motor's linear output
const MAX_LEAN=Math.tan(6*Math.PI/180);
const MAX_CORNERING_PITCH=Math.tan(4.5*Math.PI/180);
// At the most displaced corner both pitch and roll consume the same stroke.
// Keep a margin for rough terrain before the rebound and bump stops engage.
const ATTITUDE_TRAVEL=.080;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const blend=(dt,tau)=>1-Math.exp(-dt/tau);

// Positive wheel travel denotes compression. The low-rate height and road
// attitude references follow a long slope without copying a single-wheel bump.
export class Suspension {
  constructor(car,mass,radius,gravity) {
    this.radius=radius;
    this.g=gravity;
    this.sprungMass=mass-4*HUB_MASS;
    // Parallel-axis increment for raising the same body about the original
    // effective pitch and roll reaction axes; CG-centred inertia is unchanged.
    const inertiaShift=this.sprungMass*(ROLL_ARM**2-OLD_CG_ARM**2);
    this.pitchInertia=33+inertiaShift;this.rollInertia=23+inertiaShift;
    this.cornerWeight=mass*gravity/4;
    this.a=car.wheels[0].x;this.b=car.wheels[0].y;
    this.roadPitch=car.p;this.roadRoll=car.q;
    this.roadVz=0;this.ax=0;this.ay=0;
    this.lean=0;this.corneringPitch=0;
    for(const w of car.wheels) {
      w.hubH=w.h+radius;
      w.hubVz=0;w.travel=w.h+RIDE_HEIGHT_LIFT-car.z-car.pitch*w.x-car.roll*w.y;
      w.actuatorForce=0;w.suspensionPower=0;w.axialForce=0;
      w.motionRatio=wheelMotionRatio(car,w);
      w.roadVz=0;w.travelRate=0;
    }
  }

  step(car,dt) {
    const follow=blend(dt,.32), sense=blend(dt,.075);
    this.roadPitch+=follow*(car.p-this.roadPitch);
    this.roadRoll+=follow*(car.q-this.roadRoll);
    this.ax+=sense*(car.ax-this.ax);this.ay+=sense*(car.ay-this.ay);
    const deckNormalLength=Math.hypot(1,car.pitch,car.roll);
    const roadNormalLength=Math.hypot(1,car.p,car.q);
    // With a positive pitch (roll), the elevated CG shifts aft (right).
    // Gravity through this offset contributes an overturning moment even in
    // a steady bank or while stationary on a grade.
    const pitchGravity=this.g*car.pitch/deckNormalLength;
    const rollGravity=this.g*car.roll/deckNormalLength;
    let roadSpeed=0,warp=0,warpRate=0,reserve=1;
    for(const w of car.wheels) {
      w.roadVz=(w.h-w.previousH)/dt;
      const bodyZ=car.z+car.pitch*w.x+car.roll*w.y;
      const bodyVz=car.heaveRate+car.pitchRate*w.x+car.rollRate*w.y;
      w.travel=w.hubH-this.radius+RIDE_HEIGHT_LIFT-bodyZ;w.travelRate=w.hubVz-bodyVz;
      // R denotes the loaded tire radius. At rest the tire carries its
      // quarter weight. Beyond the free radius there can be no tire force.
      const deflection=this.cornerWeight/TIRE_STIFFNESS+w.h+this.radius-w.hubH;
      w.verticalContact=deflection>0 ? Math.max(0,TIRE_STIFFNESS*deflection+TIRE_DAMPING*(w.roadVz-w.hubVz)) : 0;
      // The vertical tire model uses world height. Resolve its resultant into
      // the normal and tangent frame used by the planar tires, using the last
      // solved tire shear. The road tangent plane is linearized on this step.
      const c=Math.cos(w.delta),s=Math.sin(w.delta);
      const shearSlope=car.p*(c*w.Fx-s*w.Fy)+car.q*(s*w.Fx+c*w.Fy);
      w.Fz=w.verticalContact>0 ? Math.max(0,roadNormalLength*w.verticalContact-shearSlope) : 0;
      const diagonal=Math.sign(w.x*w.y);
      roadSpeed+=w.roadVz/4;
      warp+=diagonal*w.travel/4;warpRate+=diagonal*w.travelRate/4;
      reserve=Math.min(reserve,clamp((w.Fz/this.cornerWeight-.12)/.42,0,1),
        clamp((w.travel+.104)/.035,0,1),clamp((.13-w.travel)/.035,0,1));
    }
    this.roadVz+=follow*(roadSpeed-this.roadVz);
    // Positive ay is a left turn; lowering the left side banks the deck inward.
    const requestedLean=clamp(-.039*this.ay,-MAX_LEAN,MAX_LEAN);
    // Retain anti-dive in straight travel. In a turn, allow a bounded pitch
    // response to measured body-x acceleration (braking forward lowers the nose).
    const turn=clamp((Math.abs(this.ay)-.12)/1.05,0,1);
    const turnWeight=turn*turn*(3-2*turn);
    const requestedPitch=turnWeight*clamp(.048*this.ax,-MAX_CORNERING_PITCH,MAX_CORNERING_PITCH);
    const cornerDisplacement=this.a*Math.abs(requestedPitch)+this.b*Math.abs(requestedLean);
    const scale=reserve*Math.min(1,ATTITUDE_TRAVEL/Math.max(1e-6,cornerDisplacement));
    const response=blend(dt,.14);
    this.lean+=response*(scale*requestedLean-this.lean);
    this.corneringPitch+=response*(scale*requestedPitch-this.corneringPitch);
    const targetRoll=this.roadRoll+this.lean;
    const targetPitch=this.roadPitch+this.corneringPitch;
    let lift=0,pitchMoment=0,rollMoment=0;
    for(const w of car.wheels) {
      const heave=-120*(car.heaveRate-this.roadVz);
      const pitch=w.x*(SPRING*this.corneringPitch+2300*(targetPitch-car.pitch)-115*car.pitchRate
        -this.sprungMass*ROLL_ARM*(this.ax+pitchGravity)/(4*this.a*this.a));
      const roll=w.y*(SPRING*this.lean+2300*(targetRoll-car.roll)-115*car.rollRate
        -this.sprungMass*ROLL_ARM*(this.ay+rollGravity)/(4*this.b*this.b));
      // A diagonal pair of forces has zero resultant, pitch and roll moment.
      // Yield locally on crossed bumps to reduce diagonal tire-load variation.
      const diagonal=-Math.sign(w.x*w.y)*(.62*SPRING*warp+.30*DAMPER*warpRate);
      const compressionMargin=clamp((.13-w.travel)/.025,0,1);
      const extensionMargin=clamp((w.travel+.105)/.025,0,1);
      w.motionRatio=wheelMotionRatio(car,w);
      const leverage=Math.abs(w.motionRatio);
      const forceCap=Math.min(FORCE_LIMIT,AXIAL_FORCE_LIMIT*leverage);
      const target=car.activeSuspension && w.Fz>0
        ? clamp(heave+pitch+roll+diagonal,-forceCap*compressionMargin,forceCap*extensionMargin) : 0;
      const next=w.actuatorForce+clamp(target-w.actuatorForce,-FORCE_SLEW*dt,FORCE_SLEW*dt);
      w.actuatorForce=clamp(next,-forceCap,forceCap);
      w.axialForce=leverage>1e-9?w.actuatorForce/w.motionRatio:0;

      // Electromechanical actuator, no electrical regeneration. Equivalent
      // wheel-coordinate force and velocity preserve work through the linkage.
      // 84% positive-work conversion plus a winding loss based on axis force:
      // less favourable leverage costs more current for the same wheel force.
      const mechanical=-w.actuatorForce*w.travelRate;
      w.suspensionPower=Math.max(0,mechanical)/.84+AXIAL_COPPER_LOSS*w.axialForce**2;
      const stop=22000*(Math.max(0,w.travel-.095)+Math.min(0,w.travel+.082));
      const support=this.sprungMass*this.g/4+SPRING*w.travel+DAMPER*w.travelRate+stop+w.actuatorForce;
      w.hubVz+=dt*((w.verticalContact-support)/HUB_MASS-this.g);
      w.hubH+=dt*w.hubVz;
      lift+=support;pitchMoment+=w.x*support;rollMoment+=w.y*support;
    }
    car.heaveRate+=dt*(lift/this.sprungMass-this.g);
    car.pitchRate+=dt*(pitchMoment+this.sprungMass*ROLL_ARM*(car.ax+pitchGravity))/this.pitchInertia;
    car.rollRate+=dt*(rollMoment+this.sprungMass*ROLL_ARM*(car.ay+rollGravity))/this.rollInertia;
    car.z+=dt*car.heaveRate;car.pitch+=dt*car.pitchRate;car.roll+=dt*car.rollRate;
    for(const w of car.wheels)w.travel=w.hubH-this.radius+RIDE_HEIGHT_LIFT-car.z-car.pitch*w.x-car.roll*w.y;
  }
}
