import {GOVERNED_SPEED} from './physics.js';

// Refresh overlapping, finite effects so changing speed feels continuous
// and a suspended tab cannot leave a motor running indefinitely.
const REFRESH_MS=80,DURATION_MS=200;
export function speedLevel(speed){
  if(!Number.isFinite(speed)||Math.abs(speed)*3.6<.05)return 0; // HUD reads 0.0
  return Math.min(1,Math.abs(speed)/GOVERNED_SPEED);
}

function actuator(pad){
  try{
    const motor=pad.vibrationActuator;
    if(motor?.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble')))return motor;
    if(motor?.pulse)return motor;
    return pad.hapticActuators?.find(a=>typeof a?.pulse==='function')||null;
  }catch{return null;}
}

export function createHaptics(){
  let motor=null,index=null,id='',generation=0,playing=false,next=0;
  function stop(){
    generation++;
    if(playing){
      try{
        const result=motor.reset ? motor.reset() : motor.pulse ? motor.pulse(0,0)
          : motor.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0});
        Promise.resolve(result).catch(()=>{});
      }catch{} // The actuator may already have disconnected.
    }
    motor=null;index=null;playing=false;next=0;
  }
  function disconnect(i){if(index===i)stop();}
  function update(pad,driving,speed,now){
    const level=speedLevel(speed);
    if(!pad||pad.connected===false||!level){
      if(index!==null)stop();
      return;
    }
    // Neutral sticks may prolong the current driver's feedback while the
    // car rolls. They cannot start vibration or hand it to an idle pad.
    if(index!==pad.index||id!==pad.id){
      if(index!==null)stop();
      if(!driving)return;
      motor=actuator(pad);
      index=pad.index;id=pad.id;
    }
    if(!motor||now<next)return;
    next=now+REFRESH_MS;
    const token=++generation;
    playing=true;
    function failed(){
      if(generation!==token)return;
      playing=false;
      next=now+4000;
    }
    try{
      const result=motor.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble'))
        ?motor.playEffect('dual-rumble',{startDelay:0,duration:DURATION_MS,strongMagnitude:level,weakMagnitude:level})
        :motor.pulse(level,DURATION_MS);
      Promise.resolve(result).then(ok=>{if(ok===false)failed();},failed);
    }catch{failed();}
  }
  return {update,stop,disconnect};
}
