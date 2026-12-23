// The actuator ends each pulse. Only the silent interval changes with travel.
const DURATION_MS=120, LEVEL=.35;
function quietMs(travel){
  // Smoothstep on calibrated travel keeps the rhythm steady near both ends.
  const u=Math.min(1,Math.max(0,travel));
  return 680-580*u*u*(3-2*u);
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
  let motor=null,index=null,id='',generation=0,playing=false,retryAt=0,lastSent=-Infinity;
  function stop(){
    generation++;
    if(playing){
      try{
        const result=motor.reset ? motor.reset() : motor.pulse ? motor.pulse(0,0)
          : motor.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0});
        Promise.resolve(result).catch(()=>{});
      }catch{} // The actuator may already have disconnected.
    }
    motor=null;index=null;playing=false;retryAt=0;lastSent=-Infinity;
  }
  function disconnect(i){if(index===i)stop();}
  function update(input,now){
    // Use the same calibrated left-stick travel as the drive indicators.
    // Brake, reverse and forward share one magnitude, even at standstill.
    const pad=input?.hardware;
    const travel=input?Math.max(input.up,input.down):0;
    if(!pad||pad.connected===false||!Number.isFinite(travel)||travel<=0){
      if(index!==null)stop();
      return;
    }
    if(index!==pad.index||id!==pad.id){
      if(index!==null)stop();
      motor=actuator(pad);
      index=pad.index;id=pad.id;
    }
    // Re-evaluate the gap even during silence; a deeper push responds
    // immediately once the new gap has elapsed. Never queue missed pulses.
    if(!motor||now<retryAt||now-lastSent<DURATION_MS+quietMs(travel)-1e-6)return;
    lastSent=now;
    const token=++generation;
    playing=true;
    function failed(){
      if(generation!==token)return;
      playing=false;
      retryAt=now+4000;
    }
    try{
      const result=motor.playEffect&&(!motor.effects?.length||motor.effects.includes('dual-rumble'))
        ?motor.playEffect('dual-rumble',{startDelay:0,duration:DURATION_MS,strongMagnitude:LEVEL,weakMagnitude:LEVEL})
        :motor.pulse(LEVEL,DURATION_MS);
      Promise.resolve(result).then(ok=>{if(ok===false)failed();},failed);
    }catch{failed();}
  }
  return {update,stop,disconnect};
}
