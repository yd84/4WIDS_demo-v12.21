// Keep the 800–220 ms onset intervals. Extend the pulse at high travel
// without increasing the motor commands beyond their normalized maximum.
const BASE_MS=120, FULL_MS=200, EXTEND_FROM=.75, BASE_LEVEL=.35;
const MIN_RATE=1000/(BASE_MS+680), MAX_RATE=1000/(FULL_MS+20);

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
    // Forward, braking and reverse use the same curve, even at standstill.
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
    if(!motor||now<retryAt)return;
    // Re-evaluate the next onset every frame. Let each pulse finish and
    // sample strength at the actual onset, without queuing missed pulses.
    const u=Math.min(1,travel);
    const rate=MIN_RATE+(MAX_RATE-MIN_RATE)*u;
    if(now-lastSent<1000/rate-1e-6)return;
    const level=BASE_LEVEL+(1-BASE_LEVEL)*u;
    const extension=Math.max(0,(u-EXTEND_FROM)/(1-EXTEND_FROM));
    const duration=Math.round(BASE_MS+(FULL_MS-BASE_MS)*extension);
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
        ?motor.playEffect('dual-rumble',{startDelay:0,duration,strongMagnitude:level,weakMagnitude:level})
        :motor.pulse(level,duration);
      Promise.resolve(result).then(ok=>{if(ok===false)failed();},failed);
    }catch{failed();}
  }
  return {update,stop,disconnect};
}
