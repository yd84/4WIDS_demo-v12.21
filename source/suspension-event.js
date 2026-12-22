// Observes completed physics steps, without mutating vehicle or input state.
// Positive wheel travel is compression; wheel order is LF, RF, LR, RR.
const DEG=Math.PI/180;
const IDLE=Object.freeze({entered:false,active:false});
const START=Object.freeze({entered:true,active:true});
const ON=Object.freeze({entered:false,active:true});

export function createSuspensionEvent(){
  let bend=0, eventPitch=0, pendingSide=0, pendingPedal=0, dwell=0, clearTime=0, release=0, active=false;
  function reset(){
    bend=0;eventPitch=0;pendingSide=0;pendingPedal=0;dwell=0;clearTime=0;release=0;active=false;
  }
  function update(car,command,dt){
    if(!car.activeSuspension){reset();return IDLE;}
    if(!(dt>0))return active?ON:IDLE;
    const s=car.suspension, ws=car.wheels;
    const speed=car.speed, yawAccel=car.r*car.u; // v × yaw rate, signed lateral acceleration
    const side=Math.sign(car.steer);
    const straight=Math.abs(car.steer)<.055 && Math.abs(yawAccel)<.20 && Math.abs(s.ay)<.25;
    // Keep the bend latched through a pedal change or apex. Re-arm after a
    // sustained straight, a stop, or a qualified turn in the opposite direction.
    clearTime=straight || speed<.22 ? clearTime+dt : 0;
    if(clearTime>=.65)bend=0;
    const direction=car.u<0?-1:1, along=s.ax*direction;
    const pedal=(command.brake||0)>.055?-1:
      (command.throttle||0)>.07 && (command.direction<0?-1:1)===direction?1:0;
    const longitudinal=pedal*along;
    const pSign=pedal*direction, rSign=-side; // nose-up / left-side-up
    // Two independent components of measured corner stroke. Their signed sum
    // is half the extension-to-compression span of the appropriate diagonal.
    // Common heave and crossed-axle warp cancel in both differences.
    const lf=ws[0].travel,rf=ws[1].travel,lr=ws[2].travel,rr=ws[3].travel;
    const pitchStroke=(lr+rr-lf-rf)*.25, pStroke=pSign*pitchStroke, rStroke=rSign*(rf+rr-lf-lr)*.25;
    const pTarget=pSign*s.corneringPitch, rTarget=rSign*s.lean;
    const pBody=pSign*(car.pitch-s.roadPitch), rBody=rSign*(car.roll-s.roadRoll);
    const force=Math.max(Math.abs(ws[0].actuatorForce),Math.abs(ws[1].actuatorForce),
                         Math.abs(ws[2].actuatorForce),Math.abs(ws[3].actuatorForce));
    const turning=side!==0 && side*command.steer>.095 && side*car.steer>.095 &&
                  side*yawAccel>.40 && side*s.ay>.45;
    const qualifies=pedal!==0 && speed>.85 && turning && longitudinal>.46 &&
      pTarget>.50*DEG && rTarget>.78*DEG && pBody>.30*DEG && rBody>.34*DEG &&
      pStroke>.004 && rStroke>.004 && pStroke+rStroke>.018 && force>18;

    if(active){
      // Relax entry thresholds; let a short pedal transition or contact ripple pass.
      const sustaining=bend===side && speed>.60 && side*yawAccel>.21 && side*s.ay>.24 &&
        eventPitch*s.corneringPitch>.23*DEG && rTarget>.40*DEG &&
        eventPitch*(car.pitch-s.roadPitch)>.10*DEG && rBody>.12*DEG &&
        eventPitch*pitchStroke>.0015 && rStroke>.0015 && force>8;
      release=sustaining?0:release+dt;
      if(release>=.24){active=false;release=0;}
    }
    if(qualifies && bend!==side){
      if(pendingSide!==side || pendingPedal!==pedal){pendingSide=side;pendingPedal=pedal;dwell=0;}
      dwell+=dt;
      if(dwell+1e-9>=.13){
        bend=side;eventPitch=pSign;active=true;release=0;dwell=0;pendingSide=0;pendingPedal=0;
        return START;
      }
    }else{dwell=0;pendingSide=0;pendingPedal=0;}
    return active?ON:IDLE;
  }
  return {update,reset};
}
