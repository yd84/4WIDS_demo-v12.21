// Observe the exact motion request delivered to Vehicle.step(). The planner
// reuses its command object, so consume the scalars immediately, once per frame.
export function createCommandDisplay(legend) {
  function indicator(key,label) {
    const keycap=legend.querySelector('[data-key="'+key+'"]');
    const button=keycap.closest('button');
    keycap.dataset.glyph=keycap.textContent;
    let last=-1,lastKind='',lastDescription='';
    return (value,kind='')=>{
      if(value===last && kind===lastKind)return;
      keycap.style.setProperty('--level',String(value));
      if((value>0)!==(last>0))keycap.classList.toggle('engaged',value>0);
      if(kind!==lastKind)button.dataset.action=kind;
      const name=kind==='reverse'?'倒车':kind==='brake'?'制动':label;
      const description=name+'指令 '+Math.round(value*100)+'%';
      if(description!==lastDescription)button.setAttribute('aria-description',description);
      last=value;lastKind=kind;lastDescription=description;
    };
  }
  const forward=indicator('ArrowUp','前进'),down=indicator('ArrowDown','制动或倒车');
  const left=indicator('ArrowLeft','向左转'),right=indicator('ArrowRight','向右转');
  function show({throttle=0,brake=0,direction=1,steer=0}={}) {
    const reverse=direction<0 && throttle>0 && brake===0;
    forward(direction>0 && brake===0 ? throttle : 0);
    down(reverse?throttle:brake,reverse?'reverse':brake>0?'brake':'');
    left(Math.max(0,steer));
    right(Math.max(0,-steer));
  }
  show();
  return show;
}
