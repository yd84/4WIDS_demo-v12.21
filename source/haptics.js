// Renew finite effects while held. Follow changes faster than the keep-alive,
// and always let neutral cancel immediately, even between refreshes.
const CHANGE_MS=32,REFRESH_MS=80,DURATION_MS=200;
const RUMBLE_GAIN=.5;

function actuator(pad){
  try{
    const motor=pad.vibrationActuator;
    if(motor?.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble')))return motor;
    if(motor?.pulse)return motor;
    return pad.hapticActuators?.find(a=>typeof a?.pulse==='function')||null;
  }catch{return null;}
}

export function createHaptics(){
  let motor=null,index=null,id='',generation=0,playing=false,next=0,previous=0,lastSent=-Infinity;
  function stop(){
    generation++;
    if(playing){
      try{
        const result=motor.reset ? motor.reset() : motor.pulse ? motor.pulse(0,0)
          : motor.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0});
        Promise.resolve(result).catch(()=>{});
      }catch{} // The actuator may already have disconnected.
    }
    motor=null;index=null;playing=false;next=0;previous=0;lastSent=-Infinity;
  }
  function disconnect(i){if(index===i)stop();}
  function update(input,now){
    // Use the same calibrated left-stick travel as the drive indicators.
    // Brake, reverse and forward share one magnitude, even at standstill.
    const pad=input?.hardware;
    const travel=input?Math.max(input.up,input.down):0;
    const level=Number.isFinite(travel)?RUMBLE_GAIN*Math.min(1,travel):0;
    if(!pad||pad.connected===false||level<=0){
      if(index!==null)stop();
      return;
    }
    if(index!==pad.index||id!==pad.id){
      if(index!==null)stop();
      motor=actuator(pad);
      index=pad.index;id=pad.id;
    }
    if(!motor||now<next||(level===previous&&now-lastSent<REFRESH_MS))return;
    previous=level;
    lastSent=now;
    next=now+CHANGE_MS;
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
