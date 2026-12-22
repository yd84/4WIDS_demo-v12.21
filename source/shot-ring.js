import {FOCUS_ARC} from './suspension-shot.js';
const phases={ready:'特写就绪',focus:'悬架特写进行中',cooldown:'特写冷却中'};
export function createShotRing(el){
  const blue=el.querySelector('.ring-focus'),muted=el.querySelector('.ring-cool'),seconds=el.querySelector('.ring-seconds');
  let previous='',p=-1,sec=-1;
  return (enabled,state)=>{
    if(el.hidden===enabled)el.hidden=!enabled;
    if(!enabled)return;
    const label=state.turn?'转弯半径对照进行中':phases[state.phase];
    if(previous!==label){
      previous=label;el.dataset.phase=state.phase;
      el.setAttribute('aria-label',label);el.title=label;
    }
    const n=Math.round(state.progress*10000);
    if(n!==p){
      p=n;el.dataset.progress=(n/10000).toFixed(4);
      const a=Math.min(FOCUS_ARC*100,n/100),b=Math.max(0,n/100-FOCUS_ARC*100);
      blue.setAttribute('stroke-dasharray',a.toFixed(3)+' 100');
      muted.setAttribute('stroke-dasharray',b.toFixed(3)+' 100');
    }
    if(sec!==state.seconds){sec=state.seconds;seconds.textContent=sec?String(sec):'';}
  };
}
