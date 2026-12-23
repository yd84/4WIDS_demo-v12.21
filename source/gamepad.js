// In the browser's standard layout, only left Y and right X drive the car.
// Independent hysteresis for each controller and axis, after centre calibration.
const finite=Number.isFinite;
const engage=.05,release=.03,axisEpsilon=1e-7; // tolerate float32 boundary samples
const value=b=>finite(b?.value)?b.value:Number(!!b?.pressed);
const pressed=b=>!!b?.pressed||value(b)>.5;
// Standard Gamepad uses *positions*. SN30 Pro face legends, clockwise
// from below, are B, Y, X, A. Only rising edges issue presentation commands.
const B=0,A=1,Y=2,X=3,L=4,R=5,SELECT=8,START=9;
const UP=12,DOWN=13,LEFT=14,RIGHT=15,HOME=16;
// If a driver exposes STAR, keep it neutral during cruise.
const STAR=17;
const arrows=(1<<UP)|(1<<LEFT)|(1<<RIGHT);
const suppressDirections=(1<<B)|(1<<START)|(1<<SELECT);
const displayButtons=[B,A,Y,X,SELECT,START,L,R,UP,DOWN,LEFT,RIGHT,HOME,STAR];
function buttonMask(p){
  let mask=0;
  for(let i=0;i<p.buttons.length&&i<32;i++)if(pressed(p.buttons[i]))mask|=1<<i;
  return mask;
}
function takeoverButton(button,i){
  return !displayButtons.includes(i)&&pressed(button);
}
const identity=p=>JSON.stringify([p.id||'',p.mapping,p.axes.length,p.buttons.length]);
const standard={drive:{axis:1,zero:0,sign:-1},steer:{axis:2,zero:0,sign:-1}};

function stick(p,{axis,zero,sign},previous=0){
  const raw=p.axes[axis];
  if(!finite(raw))return NaN;
  const delta=raw-zero;
  const range=1-zero*Math.sign(delta);
  const travel=Math.abs(delta)/range;
  const direction=sign*Math.sign(delta);
  // A sign change may have skipped the centre between polls. The opposite
  // direction must cross the entry threshold on its own.
  if(travel<=release+axisEpsilon)return 0;
  if(direction*previous<=0&&travel<engage-axisEpsilon)return 0;
  return direction*Math.min(1,(travel-release)/(1-release));
}

export function decodePad(p,profile,previous){
  if(!p||p.connected===false||!p.axes||!p.buttons)return null;
  if(!profile&&p.mapping==='standard')profile=standard;
  if(!profile||!profile.drive||!profile.steer)return null;
  const drive=stick(p,profile.drive,previous?.drive);
  const steer=stick(p,profile.steer,previous?.steer);
  if(!finite(drive)||!finite(steer))return null;
  const wake=p.mapping==='standard'?takeoverButton:pressed;
  return {index:p.index,steer,up:Math.max(0,drive),down:Math.max(0,-drive),
    active:!!(drive||steer||p.buttons.some(wake))};
}

export function snapshot(p){
  return {axes:Array.from(p.axes),buttons:Array.from(p.buttons,value)};
}

// Learn the positive command from a single centred stick pushed up or left.
// Both directions must come from the same axis, even on non-standard drivers.
export function learnBinding(rest,pose){
  if(pose.buttons.some(v=>v>.25))return null;
  const axes=pose.axes.map((x,i)=>({axis:i,zero:rest.axes[i],delta:x-rest.axes[i]}))
    .filter(a=>finite(a.delta)&&Math.abs(a.delta)>.55&&Math.abs(a.zero)<.25);
  if(axes.length!==1)return null;
  const {axis,zero,delta}=axes[0];
  return {axis,zero,sign:Math.sign(delta)};
}

export function validProfile(p,m){
  const valid=a=>a&&Number.isInteger(a.axis)&&a.axis>=0&&a.axis<p.axes.length&&
    finite(a.zero)&&Math.abs(a.zero)<.25&&(a.sign===1||a.sign===-1);
  return !!(m&&valid(m.drive)&&valid(m.steer)&&m.drive.axis!==m.steer.axis&&
    (p.mapping!=='standard'||(m.drive.axis===standard.drive.axis&&m.steer.axis===standard.steer.axis)));
}

// The v2 namespace keeps old trigger calibrations out of the dual-stick setup.
export function createGamepadReader(browser){
  const profiles=new Map(),heldButtons=new Map(),motions=new Map(),ignoredArrows=new Map();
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
  const key=p=>'4wids.pad.v2.'+identity(p);
  function profile(p,k=key(p)){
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
    motions.delete(p.index);
    try{
      if(data)localStorage.setItem(k,JSON.stringify(data));
      else localStorage.removeItem(k);
      return true;
    }catch{return false;}
  }
  function sample(p){
    const k=key(p),mapping=profile(p,k);
    let previous=motions.get(p.index);
    if(previous&&(previous.key!==k||previous.mapping!==mapping))previous=null;
    const state=decodePad(p,mapping,previous);
    if(state&&(state.up||state.down||state.steer)){
      if(!previous){
        previous={key:k,mapping};
        motions.set(p.index,previous);
      }
      previous.drive=state.up-state.down;
      previous.steer=state.steer;
    }else motions.delete(p.index);
    return state;
  }
  function buttonPresses(p){
    const held=buttonMask(p),previous=heldButtons.get(p.index)||0;
    if(held)heldButtons.set(p.index,held);
    else heldButtons.delete(p.index);
    return held&~previous;
  }
  // A D-pad press used to wake the display stays consumed until that
  // direction is released. Track this per controller, even when not selected.
  function directions(p,suppress){
    const buttons=p.mapping==='standard'?(heldButtons.get(p.index)||0):0;
    const held=buttons&arrows;
    // A diagonal while pressing Down must not interrupt the return animation.
    const ignored=(suppress||(buttons&(1<<DOWN)))?held:held&(ignoredArrows.get(p.index)||0);
    if(ignored)ignoredArrows.set(p.index,ignored);
    else ignoredArrows.delete(p.index);
    return held&~ignored;
  }
  function read(suppressView=false){
    let best=null,rank=-1,unmapped=false,buttonTap=false;
    const pads=devices();
    for(const i of heldButtons.keys())if(!pads.some(p=>p.index===i))read.disconnect(i);
    for(const i of motions.keys())if(!pads.some(p=>p.index===i))motions.delete(i);
    for(const p of pads){
      const edges=buttonPresses(p);
      if(edges)buttonTap=true;
      const taps=p.mapping==='standard'?edges:0;
      const dpad=directions(p,suppressView||!!(taps&suppressDirections));
      const state=sample(p);
      if(!state){unmapped=true;continue;}
      // Do not let an idle controller in slot 0 mask an active second pad.
      // Select one complete command. No cross-device mixing.
      state.toggleDashboard=!blocked&&!!(taps&(1<<L));
      state.toggleDetails=!blocked&&!!(taps&(1<<R));
      state.glassPage=taps&(1<<START)?'saver':taps&(1<<SELECT)?'info':null;
      state.freeze=!!(taps&(1<<B));
      state.orbitX=Number(!!(dpad&(1<<RIGHT)))-Number(!!(dpad&(1<<LEFT)));
      state.orbitY=Number(!!(dpad&(1<<UP)));
      state.fullscreen=!!(taps&(1<<HOME));
      state.resetView=!!(taps&(1<<DOWN));
      state.demo=taps&(1<<Y)?'turn':taps&(1<<X)?'suspension':taps&(1<<A)?'sand':null;
      const score=(state.freeze?10:state.up||state.down||state.steer?8:state.active?6:taps?4:dpad?2:0)+Number(p.index===current);
      if(score>rank){rank=score;best=state;best.hardware=p;}
    }
    current=best?.index??null;
    if(!best){
      blocked=false;
      return unmapped?{unmapped:true,active:false,buttonTap}:null;
    }
    // A fresh button can wake the saver while an old stick is still held.
    best.buttonTap=buttonTap;
    if(blocked){
      blocked=best.active;
      if(blocked)return {...best,active:false,up:0,down:0,steer:0};
    }
    return best;
  }
  return Object.assign(read,{devices,profile,save,sample,identity,reason:()=>reason,
    disconnect(index){heldButtons.delete(index);motions.delete(index);ignoredArrows.delete(index);},
    resetAxes(){motions.clear();},
    waitForRelease(){
      const pads=devices();
      heldButtons.clear();
      ignoredArrows.clear();
      blocked=false;
      for(const p of pads){
        buttonPresses(p);
        directions(p,true);
        if(sample(p)?.active)blocked=true;
      }
      current=null;
    }});
}
