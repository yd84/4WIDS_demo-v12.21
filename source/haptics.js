import {R} from './physics.js';

const clamp=x=>Math.min(1,Math.max(0,x));
function ramp(x,a,b){
  const t=clamp((x-a)/(b-a));
  return t*t*(3-2*t);
}

// Read only the live car's contact solve. The torque deficit is at the hubs,
// not electrical power or a count of highlighted wheels.
export function contactStress(wheels,report){
  let peak=0,lost=0,recovered=0;
  for(let i=0;i<wheels.length;i++){
    const w=wheels[i],capacity=w.mu*w.Fz;
    if(!(capacity>1))continue;
    const use=Math.hypot(w.Fx,w.Fy)/capacity;
    const slip=Math.abs(R*w.omega-w.vLong)/Math.max(1,Math.abs(w.vLong));
    const limit=ramp(use,.70,.99);
    peak=Math.max(peak,limit*(.45+.55*ramp(slip,.018,.085)));
    lost+=report.lost[i];
    if(w.Fx>0&&w.motorTorque>0){
      recovered+=Math.min(report.extra[i],Math.max(0,w.motorTorque-w.rawRequest));
    }
  }
  const relief=clamp(recovered/Math.max(1.6,lost));
  // Still convey a heavily loaded contact even if total thrust is restored.
  return Math.max(peak*(1-.60*relief),.85*ramp(lost-recovered,1.5,22));
}

function actuator(pad){
  try{
    const motor=pad.vibrationActuator;
    if(motor?.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble')))return motor;
    if(motor?.pulse)return motor;
    return pad.hapticActuators?.find(a=>typeof a?.pulse==='function')||null;
  }catch{return null;}
}

// One request per pulse, not one per render frame or simulation tick.
// Use finite pulses so a disconnected or suspended page cannot leave a
// continuous effect behind. No timers can wake up after manual control ends.
export function createHaptics(){
  let motor=null,index=null,id='',generation=0,playing=false;
  let inside=null,entry=0,level=0,until=0,next=0,rearm=0,retry=0;
  function stop(){
    if(!motor)return;
    generation++;
    if(playing){
      try{
        const result=motor.reset ? motor.reset() : motor.pulse ? motor.pulse(0,0)
          : motor.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0});
        Promise.resolve(result).catch(()=>{});
      }catch{} // Some drivers already removed the actuator.
    }
    motor=null;index=null;playing=false;inside=null;
    entry=level=until=next=rearm=retry=0;
  }
  function disconnect(i){if(index===i)stop();}
  function begin(pad,now){
    if(!pad||pad.connected===false){stop();return false;}
    if(index!==pad.index||id!==pad.id){
      stop();
      motor=actuator(pad);
      if(!motor)return false;
      index=pad.index;id=pad.id;
    }
    if(now>=until)playing=false;
    return now>=retry;
  }
  function step(car,report,dt){
    const speed=Math.hypot(car.u,car.v);
    let cover=0;
    for(const w of car.wheels)if(w.Fz>0)cover=Math.max(cover,w.sand);
    // Hysteresis and a single latch across all four tyres. Taking over in
    // mid-sand must not invent a crossing or repeat one for the rear axle.
    rearm=Math.max(0,rearm-dt);
    if(inside===null)inside=cover>=.12;
    if(cover<.025)inside=false;
    if(!inside&&cover>=.12){
      inside=true;
      if(!rearm&&speed>.15){
        entry=.13+.09*ramp(speed,0,5);
        rearm=1.4;
      }
    }
    const target=speed>.15?contactStress(car.wheels,report)*ramp(speed,.15,.8):0;
    level+=(target-level)*(1-Math.exp(-dt/(target>level ? .09 : .15)));
    if(speed<=.15){entry=level=0;}
  }
  function send(now,duration,strong,weak){
    const token=++generation;
    playing=true;until=now+duration;
    function failed(){
      if(generation!==token)return;
      playing=false;
      retry=now+4000;
      level=entry=0;inside=null;
    }
    try{
      const result=motor.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble'))
        ?motor.playEffect('dual-rumble',{startDelay:0,duration,strongMagnitude:strong,weakMagnitude:weak})
        :motor.pulse(Math.max(strong,weak),duration);
      Promise.resolve(result).then(ok=>{if(ok===false)failed();},failed);
    }catch{failed();}
  }
  function flush(now){
    if(!motor||now<retry)return;
    if(entry){
      if(now>=next){send(now,58,.065,entry);next=now+225;}
      entry=0;
    }else if(level>=.12&&now>=next){
      const t=clamp(level);
      send(now,Math.round(48+40*t),.09+.46*t,.12+.45*t);
      next=now+320-145*t;
    }
  }
  return {begin,step,flush,stop,disconnect};
}
