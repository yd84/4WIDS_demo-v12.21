// Camera and badge use one monotonic timeline (seconds). The preview is an
// edge, never a queued request. Only the authoritative detector confirms it.
export const SHOT=Object.freeze({zoom:1.4,approach:1.35,minHold:2.2,maxHold:3.35,linger:.65,release:1.65,cooldown:10});
const focusLimit=SHOT.approach+SHOT.maxHold;
const clamp=t=>Math.min(1,Math.max(0,t));
const ease=x=>{const t=clamp(x);return t*t*t*(10+t*(-15+6*t));};
export const FOCUS_ARC=1/3;
export function createSuspensionShot(){
  let phase='ready',start=0,out=0,readyAt=0,confirmed=false,endedAt=Infinity,previewAge=0;
  const info={phase:'ready',progress:1,seconds:0};
  function advance(now){
    if(phase==='return' && now>=out+SHOT.release)phase='cooldown';
    if(phase==='cooldown' && now>=readyAt)phase='ready';
  }
  function release(now){
    if(phase!=='focus')return;
    phase='return';out=now;readyAt=now+SHOT.release+SHOT.cooldown;
  }
  const inProgress=age=>.24*clamp(age/focusLimit);
  return {
    observe(event,now,early=false,dt=0){
      advance(now);
      if(phase==='ready' && (early||event.entered)){
        phase='focus';start=now;confirmed=event.entered;endedAt=Infinity;previewAge=0;return true;
      }
      if(phase!=='focus')return;
      if(!confirmed){
        if(event.entered)confirmed=true;
        else if((previewAge+=dt)>.8)release(now);
      }else if(!event.active||event.entered)endedAt=Math.min(endedAt,now);
    },
    interrupt:release,
    // An explicit request may skip a cooldown, never the active lens return.
    skipCooldown(){if(phase==='cooldown')phase='ready';},
    afterTurn(now){
      if(phase==='ready'){phase='cooldown';readyAt=now+SHOT.cooldown;}
    },
    reset(now){
      if(phase==='focus'||phase==='return'){phase='cooldown';readyAt=now+SHOT.cooldown;}
      advance(now);
    },
    frame(now){
      advance(now);
      if(phase==='focus'){
        // Count viewing time from full magnification. A second event cannot
        // restart the clock, and interrupt() remains independent of the hold.
        const leaveAt=Math.min(start+focusLimit,Math.max(start+SHOT.approach+SHOT.minHold,endedAt+SHOT.linger));
        if(now>=leaveAt)release(now);
      }
      if(phase==='focus')return ease((now-start)/SHOT.approach);
      if(phase!=='return')return 0;
      const t=Math.max(0,now-out);
      // The short continuation matches the incoming position, velocity AND
      // acceleration at an interrupted approach, then gently arrests it.
      const age=out-start+.11*Math.tanh(t/.11);
      return ease(age/SHOT.approach)*(1-ease(t/SHOT.release));
    },
    status(now){
      const returning=phase==='return',cooling=phase==='cooldown';
      info.phase=returning?'focus':phase;
      info.seconds=cooling?Math.min(SHOT.cooldown,Math.max(1,Math.ceil(readyAt-now))):0;
      if(cooling)info.progress=FOCUS_ARC+(1-FOCUS_ARC)*clamp(1-(readyAt-now)/SHOT.cooldown);
      else if(returning){
        const at=inProgress(out-start);
        info.progress=at+(FOCUS_ARC-at)*clamp((now-out)/SHOT.release);
      }else info.progress=phase==='ready'?1:inProgress(now-start);
      return info;
    }
  };
}
