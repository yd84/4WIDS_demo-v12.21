// Use the browser's physical layout, even when the USB controller reports
// a generic XInput name. Never guess trigger indices on an unmapped device.
const finite=Number.isFinite;
const clamp=x=>Math.min(1,Math.max(0,x));
const travel=(x,zone)=>clamp((x-zone)/(1-zone));
const value=b=>finite(b?.value)?clamp(b.value):Number(!!b?.pressed);
const pressed=b=>!!b?.pressed||value(b)>.5;
const identity=p=>JSON.stringify([p.id||'',p.mapping,p.axes.length,p.buttons.length]);
const standard={steer:{axis:0,zero:0,sign:-1},up:{button:7},down:{button:6}};

function pedal(p,binding){
  if(binding.button!=null)return value(p.buttons[binding.button]);
  const {axis,zero,sign}=binding;
  return clamp((p.axes[axis]-zero)*sign/(1-zero*sign));
}
export function decodePad(p,profile){
  if(!p||p.connected===false||!p.axes||!p.buttons)return null;
  const mapped=p.mapping==='standard';
  if(!profile){
    if(!mapped||!p.buttons[6]||!p.buttons[7])return null;
    for(const b of [p.buttons[6],p.buttons[7]]){
      if(!finite(b.value)&&typeof b.pressed!=='boolean')return null;
    }
    profile=standard;
  }
  const {axis,zero,sign}=profile.steer;
  const x=p.axes[axis]-zero;
  const rt=pedal(p,profile.up),lt=pedal(p,profile.down);
  if(!finite(x)||!finite(rt)||!finite(lt))return null;
  const b=p.buttons;
  // A D-pad direction replaces the analogue request on that axis.
  const left=mapped&&pressed(b[14]),right=mapped&&pressed(b[15]);
  const steer=left||right ? Number(left)-Number(right)
    : sign*Math.sign(x)*travel(Math.abs(x)/(1-zero*Math.sign(x)),.10);
  const up=mapped&&pressed(b[12]) ? 1 : travel(rt,.04);
  const down=mapped&&pressed(b[13]) ? 1 : travel(lt,.04);
  const buttonDown=b.some((button,i)=>i!==profile.up.button&&i!==profile.down.button&&pressed(button));
  return {index:p.index,steer:steer||0,up,down,active:!!(steer||up||down||buttonDown)};
}

export function snapshot(p){
  return {axes:Array.from(p.axes),buttons:Array.from(p.buttons,value)};
}

// Compare a deliberate full stroke with the same device at rest. Some
// drivers report triggers as axes that rest at -1, or share one axis.
export function learnBinding(rest,pose,steering=false){
  const axes=pose.axes.map((x,i)=>({axis:i,zero:rest.axes[i],delta:x-rest.axes[i]}))
    .filter(a=>Math.abs(a.delta)>.55&&(!steering||Math.abs(a.zero)<.25))
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  const buttons=pose.buttons.map((x,i)=>x-rest.buttons[i]>.55?i:-1).filter(i=>i>=0);
  if(!steering&&buttons.length===1)return {button:buttons[0]};
  if(buttons.length||!axes.length||axes.length>1&&Math.abs(axes[1].delta)>.75*Math.abs(axes[0].delta))return null;
  const {axis,zero,delta}=axes[0];
  return {axis,zero,sign:Math.sign(delta)};
}
export function validProfile(p,m){
  const inRange=(i,n)=>Number.isInteger(i)&&i>=0&&i<n;
  const axis=a=>a&&inRange(a.axis,p.axes.length)&&finite(a.zero)&&Math.abs(a.zero)<=1&&
    Math.abs(a.sign)===1&&typeof a.sign==='number'&&1-a.sign*a.zero>.4;
  const pedal=a=>a&&(a.button!=null ? inRange(a.button,p.buttons.length)&&
    !(p.mapping==='standard'&&a.button>=12&&a.button<=15) : axis(a)&&a.axis!==m.steer.axis);
  return !!(m&&axis(m.steer)&&Math.abs(m.steer.zero)<.25&&pedal(m.up)&&pedal(m.down)&&
    (m.up.button!==m.down.button||m.up.axis!==m.down.axis||m.up.sign!==m.down.sign));
}

export function createGamepadReader(browser){
  const profiles=new Map();
  let current=null,blocked=false,reason='';
  function devices(){
    if(typeof browser.getGamepads!=='function'){
      reason='浏览器未提供手柄接口，请尝试新版 Chrome 或 Edge';return [];
    }
    try {
      const list=browser.getGamepads();
      reason='';
      return Array.from(list||[]).filter(p=>p&&p.connected!==false&&p.axes&&p.buttons);
    }catch{
      reason='网页无法读取手柄，请在独立浏览器窗口打开';return [];
    }
  }
  const key=p=>'4wids.pad.v1.'+identity(p);
  function profile(p){
    const k=key(p);
    if(!profiles.has(k)){
      let data=null;
      try{data=JSON.parse(localStorage.getItem(k));}catch{}
      profiles.set(k,validProfile(p,data)?data:null);
    }
    return profiles.get(k);
  }
  function save(p,data){
    const k=key(p);
    if(data&&!validProfile(p,data))throw Error('Invalid controller layout');
    profiles.set(k,data);
    try{
      if(data)localStorage.setItem(k,JSON.stringify(data));
      else localStorage.removeItem(k);
      return true;
    }catch{return false;}
  }
  function read(){
    let best=null,rank=-1,unmapped=false;
    for(const p of devices()){
      const state=decodePad(p,profile(p));
      if(!state){unmapped=true;continue;}
      // Do not let an idle controller in slot 0 mask an active second pad.
      // Select one complete command. No cross-device mixing.
      const score=(state.up||state.down||state.steer?4:state.active?2:0)+Number(p.index===current);
      if(score>rank){rank=score;best=state;best.hardware=p;}
    }
    current=best?.index??null;
    if(!best){
      blocked=false;
      return unmapped?{unmapped:true,active:false}:null;
    }
    if(blocked){
      blocked=best.active;
      if(blocked)return {...best,active:false,up:0,down:0,steer:0};
    }
    return best;
  }
  return Object.assign(read,{devices,profile,save,identity,reason:()=>reason,
    waitForRelease(){blocked=devices().some(p=>decodePad(p,profile(p))?.active);current=null;}});
}
