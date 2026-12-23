import {decodePad,snapshot,learnBinding,validProfile} from './gamepad.js';

// An optional setup view. Only read raw inputs here, never drive the vehicle.
export function createPadPanel(reader,onToggle,frozen=()=>false){
  const panel=document.createElement('section');
  panel.id='pad-panel';
  panel.hidden=true;
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','手柄检测与校准');
  panel.innerHTML=`<div class="pad-sheet">
    <header><strong>手柄检测</strong><span>已暂停驾驶</span></header>
    <p class="pad-name"></p>
    <div class="pad-bars">${['左杆 ↑ 前进','左杆 ↓ 制动 / 倒车','右杆 ← 左转','右杆 → 右转'].map(n=>
      '<div><span>'+n+'</span><b>0%</b><i></i></div>').join('')}</div>
    <p class="pad-info" role="status"></p><footer></footer></div>`;
  document.body.append(panel);
  const name=panel.querySelector('.pad-name'),info=panel.querySelector('.pad-info');
  const foot=panel.querySelector('footer'),bars=Array.from(panel.querySelectorAll('.pad-bars div'));
  const set=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
  let slot=0,selected='',setup=null,notice='',lastDraw=-Infinity;
  const steps=['左摇杆向上推到底','右摇杆向左推到底'];
  function select(p){
    const next=p?p.index+' '+reader.identity(p):'';
    if(next!==selected){selected=next;setup=null;notice='';}
  }
  function show(time,force=false){
    if(panel.hidden||(!force&&time-lastDraw<40))return;
    lastDraw=time;
    const list=reader.devices();
    if(slot>=list.length)slot=0;
    const p=list[slot];
    select(p);
    const mapping=p&&reader.profile(p);
    const state=p&&decodePad(p,mapping);
    const levels=state?[state.up,state.down,Math.max(state.steer,0),Math.max(-state.steer,0)]:[0,0,0,0];
    bars.forEach((el,i)=>{
      const percent=Math.round(levels[i]*100)+'%';
      if(el.children[1].textContent===percent)return;
      set(el.children[1],percent);
      el.style.setProperty('--fill',percent);
    });
    set(name,p?(p.id||'USB 手柄')+'  ·  '+(mapping?'已校准':state?'标准映射':'未映射'):'等待手柄连接');
    const help=!p?reader.reason()||'插入 USB 手柄，按一下任意按键，再松开。'
      :setup? (setup.step+1)+'/'+steps.length+'　'+steps[setup.step]+'，同时按 Enter 确认。'
      :state?'左杆上下、右杆左右分别试推，回中时四项应为零。':'请松开所有按键，让摇杆回中，再按 Enter 校准。';
    set(info,notice||help);
    set(foot,(p?(setup?'Esc 取消':'Enter 校准　R 恢复默认')+(list.length>1?'　Tab 换手柄':'')+'　':'')+'P 返回演示');
  }
  function toggle(){
    panel.hidden=!panel.hidden;
    setup=null;notice='';selected='';slot=0;
    if(panel.hidden)reader.waitForRelease();
    onToggle(!panel.hidden);
    show(performance.now(),true);
  }
  function capture(p){
    const pose=snapshot(p);
    if(!setup){
      if(pose.buttons.some(x=>x>.25)){notice='请先松开按键，再按 Enter 开始。';return;}
      setup={rest:pose,step:0,map:{}};return;
    }
    const {rest,step,map}=setup;
    const binding=learnBinding(rest,pose);
    if(!binding){
      notice='未识别。请只做一个动作，'+steps[step]+'并按 Enter。';return;
    }
    map[step===0?'drive':'steer']=binding;
    if(++setup.step<steps.length)return;
    setup=null;
    if(!validProfile(p,map)){notice='摇杆方向不匹配。请让双杆回中，按 Enter 重新校准。';return;}
    notice=reader.save(p,map)?'校准已保存。松开手柄后按 P 返回。':'已校准，仅本次打开有效。松开手柄后按 P 返回。';
  }
  window.addEventListener('keydown',e=>{
    if(frozen()||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
    const key=e.code||(/^[pr]$/i.test(e.key)?'Key'+e.key.toUpperCase():e.key);
    if(panel.hidden&&(key!=='KeyP'||e.shiftKey))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat)return;
    if(key==='KeyP'||(key==='Escape'&&!setup)){toggle();return;}
    const list=reader.devices(),p=list[slot];
    select(p);
    notice='';
    if(key==='Tab'&&list.length)slot=(slot+1)%list.length;
    else if(key==='Escape')setup=null;
    else if(p&&key==='Enter')capture(p);
    else if(p&&key==='KeyR'&&!setup){
      notice=reader.save(p,null)?'已恢复默认映射。':'本次打开已恢复默认映射。';
    }
    show(performance.now(),true);
  },true);
  return {show};
}
