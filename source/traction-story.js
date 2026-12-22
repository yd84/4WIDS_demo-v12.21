import {MIN_SHARE,MIN_TOTAL} from './redistribution.js';
// Presentation seconds and simulation seconds have different jobs. Keep the
// 240 Hz integration step and the live commands intact, integrating only the
// playback rate here. The optical and annotation cues follow viewing time.
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);};
const ease=x=>{const t=clamp(x);return t*t*t*(10+t*(6*t-15));};
// Each caption gets a reading beat before its corresponding visual cue.
const DISPATCH=2.1, ASSIST=DISPATCH+2.3, FINISH=ASSIST+2.6;
const ENTER=.115, OUT=FINISH-.2, END=OUT+1.3;
// Keep the original 0.16935 s of physics through the start of the return.
// The smooth entry contributes ENTER/2 at each of the two playback rates.
const SLOW=(.1693475-ENTER/2)/(OUT-ENTER/2);
const names=['左前','右前','左后','右后'];
// Integral of smoothstep, extended with a constant unit slope at the end.
function ramp(t,d){
  const x=clamp(t/d);
  return d*x*x*x*(1-.5*x)+Math.max(0,t-d);
}
function elapsed(t,enter,slow){
  return t+(1-slow)*(ramp(t-OUT,END-OUT)-ramp(t,enter));
}
const mask=i=>1<<i;
const wheelNames=Array.from({length:16},(_,bits)=>names.filter((_,i)=>bits&mask(i)).join('、')+'轮');

export function createTractionStory(){
  let enter=ENTER,slow=SLOW;
  let t=END,release=0,initialZoom=0;
  const cue={amber:new Float32Array(4),boost:new Float32Array(4),
    paths:Array.from({length:4},()=>({drive:true,story:true,packet:0,arrival:0,progress:0})),
    chip:{drive:true,chip:0,contraction:0}};
  const state={stage:0,limited:0,recipients:0,zoom:0,opacity:0,highlight:0,progress:0,text:'',cue:null};
  const badge=['','limit','dispatch','assist'];
  function interrupt(immediate=false){
    if(t<END){
      initialZoom=state.zoom;
      release=.48;
    }
    if(immediate)release=0;
    t=END;
    sample();
  }
  function begin(transfer,brief=false){
    if(t<END||release>0||!transfer)return false;
    const limited=transfer&15,recipients=transfer>>4;
    if(!limited||!recipients||recipients>15||(limited&recipients))return false;
    // Fit the same captions into a shorter confirmed transfer by slowing
    // simulation time further. Never extend the actual forces or alter DT.
    enter=brief ? .045 : ENTER;
    slow=brief?(.065-enter/2)/(OUT-enter/2):SLOW;
    state.limited=limited;state.recipients=recipients;
    release=t=0;
    return true;
  }
  function advance(dt){
    release=Math.max(0,release-dt);
    if(t>=END)return dt;
    const before=t;
    t+=dt;
    return elapsed(t,enter,slow)-elapsed(before,enter,slow);
  }
  function sample(){
    state.zoom=release?initialZoom*ease(release/.48):ease(t/1.16)*(1-ease((t-OUT)/(END-OUT)));
    state.stage=t<DISPATCH?1:t<ASSIST?2:t<FINISH?3:0;
    state.cue=null;
    if(!state.stage){
      state.highlight=state.opacity=0;
      state.text='';
      return state;
    }
    const {stage,limited,recipients}=state;
    const start=stage===1 ? .095 : stage===2 ? DISPATCH : ASSIST;
    const end=stage===1?DISPATCH:stage===2?ASSIST:FINISH;
    state.progress=clamp((t-start)/(end-start));
    state.opacity=smooth((t-start)/.13)*smooth((end-t)/.115);
    state.text=stage===1?wheelNames[limited]+'附着受限':stage===2?'ECU 重新分配驱动转矩':wheelNames[recipients]+'增加转矩';
    state.kind=badge[stage];
    const dispatch=t-DISPATCH,assist=t-ASSIST,remaining=FINISH-t;
    const lit=smooth((t-.35)/.36)*(1-smooth(dispatch/.5)*.48)*smooth((remaining-.12)/.58);
    const boost=smooth((assist-.45)/.4)*smooth((remaining-.03)/.35);
    state.highlight=stage===1?lit*smooth((end-t)/.20):stage===3?boost:0;
    cue.recipients=recipients;
    cue.chip.chip=smooth((dispatch-.24)/.32)*(1-smooth((dispatch-1.15)/.62));
    cue.chip.contraction=smooth((dispatch-.34)/.85);
    for(let i=0;i<4;i++){
      const p=cue.paths[i],receiving=recipients&mask(i);
      cue.amber[i]=(limited&mask(i))?lit:0;
      cue.boost[i]=receiving?boost:0;
      p.progress=smooth((dispatch-.74)/1.42);
      p.packet=receiving?smooth((dispatch-.69)/.14)*(1-smooth((dispatch-2.10)/.20)):0;
      p.arrival=receiving?smooth((dispatch-2.04)/.17)*(1-smooth((assist-.18)/.47)):0;
    }
    state.cue=cue;
    return state;
  }
  return {begin,advance,sample,interrupt,get active(){return t<END;},get ready(){return t>=END&&release<=0;}};
}

// Record only the wheel masks in the existing half-second suspension forecast.
// Require an actual measured transfer as well as sustained support ahead.
// No independent path generation, second driver, or additional vehicle solve.
export function forecastMask(car,report){
  let bits=0,total=0;
  for(let i=0;i<4;i++){
    const w=car.wheels[i];
    if(report.lost[i]>1.6)bits|=mask(i);
    const extra=Math.min(report.extra[i],w.motorTorque-w.rawRequest);
    if(extra>MIN_SHARE&&w.Fz>0&&w.motorTorque>0&&w.Fx>0&&w.vLong>.12){
      bits|=mask(i+4);
      total+=extra;
    }
  }
  return total>MIN_TOTAL&&(bits&15)?bits:0;
}

export function createStoryDisplay(){
  const box=document.querySelector('#traction-story'),label=box.querySelector('strong');
  const cards=[...document.querySelectorAll('#wheel-grid .wheel')];
  const marks=[...box.querySelectorAll('i')];
  const icons=[...box.querySelectorAll('.story-wheels rect')];
  let previous=0;
  return state=>{
    const {stage,limited,recipients,kind,progress}=state;
    const group=stage===1?limited:stage===3?recipients:0;
    if(stage!==previous){
      box.hidden=!stage;
      for(const card of cards){delete card.dataset.emphasis;card.style.removeProperty('--strength');}
      label.textContent=state.text;
      previous=stage;
      if(stage){
        box.dataset.stage=kind;
        // Set one width at entry so the caption never jumps between steps.
        box.style.width=Math.max(302,88+23*Math.max(wheelNames[limited].length+4,wheelNames[recipients].length+4))+'px';
        icons.forEach((rect,i)=>rect.classList.toggle('active',!!(group&mask(i))));
        for(let i=0;i<3;i++)marks[i].style.setProperty('--fill',i+1<stage?1:0);
        cards.forEach((card,i)=>{if(group&mask(i))card.dataset.emphasis=kind;});
      }
    }
    if(!stage)return;
    box.style.opacity=(stage===1?smooth(progress*10):stage===3?smooth((1-progress)*11):1).toFixed(3);
    label.parentElement.style.opacity=state.opacity.toFixed(3);
    marks[stage-1].style.setProperty('--fill',progress.toFixed(3));
    for(let i=0;i<4;i++)if(group&mask(i))cards[i].style.setProperty('--strength',state.highlight.toFixed(3));
  };
}
