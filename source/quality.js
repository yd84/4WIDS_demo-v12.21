// The Pi file sets this value at bundle time. No device fingerprinting.
export const compact=typeof PI4_BUILD!=='undefined' && PI4_BUILD;

// Resolution changes only after sustained misses. Slow upward recovery avoids
// oscillating on the threshold. Layout and the physics clock are independent.
export function createBudget(pi=compact){
  const limits=pi?[.24,.34,.46,.60]:[.85,1.18,1.68,2.25];
  let level=pi?2:3,frames=0,drops=0,good=0,since=0;
  function reset(t){since=t;frames=drops=good=0;}
  return {
    get pixels(){return limits[level]*1e6;},
    reset,
    observe(ms,t){
      if(ms<3||ms>125){reset(t);return false;}
      frames++;if(ms>22)drops++;
      if(t-since<1400||frames<12)return false;
      const previous=level;
      if(drops/frames>.19){level=Math.max(0,level-1);good=0;}
      else if(drops/frames<.04 && frames*1000/(t-since)>55){
        if(++good>=6){level=Math.min(limits.length-1,level+1);good=0;}
      }else good=0;
      frames=drops=0;since=t;
      return previous!==level;
    }
  };
}
