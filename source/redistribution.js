// Read-only, per-step telemetry. lost, extra and added are N·m at the hub.
// The cue is only for live, forward split-grip propulsion on loose sand.
const sat=x=>Math.min(1,Math.max(0,x));
const smooth=x=>{const t=sat(x);return t*t*(3-2*t);};
const four=()=>new Float64Array(4);
// One byte carries the contributing groups. Low four bits are limited
// contacts, high four bits are the contacts actually accepting torque.
export const MIN_SHARE=.35, MIN_TOTAL=1.65;
export function createRedistributionCue(){
  const report={lost:four(),extra:four(),added:four()};
  const demand=four(),support=four(),rise=four();
  const amber=four(),boost=four(),paths=Array.from({length:4},()=>({
    packet:0,progress:0,arrival:0,drive:true
  }));
  const chip={chip:0,contraction:0,drive:true};
  const shown={amber,boost:four(),paths,chip};
  let transfer=0,age=Infinity,recipients=0,quiet=0;
  function reset(){
    for(const a of [demand,support,rise,amber,boost,shown.boost])a.fill(0);
    transfer=0;age=Infinity;recipients=quiet=0;
    chip.chip=chip.contraction=0;
    for(const p of paths)p.packet=p.progress=p.arrival=0;
  }
  function step(vehicle,cmd,dt){
    age+=dt;
    if(!(cmd.throttle>0)||cmd.direction<0||cmd.brake>0||vehicle.u<.12||vehicle.equalTorque){
      reset();return;
    }
    let constrained=0,helping=0,total=0;
    const alpha=1-Math.exp(-dt/.018);
    for(let i=0;i<4;i++){
      const w=vehicle.wheels[i];
      const pushing=w.Fz>0&&w.motorTorque>0&&w.Fx>0&&w.vLong>.12;
      const achieved=pushing?Math.max(0,w.motorTorque-w.rawRequest):0;
      demand[i]+=alpha*((w.Fz>0?report.lost[i]:0)-demand[i]);
      support[i]+=alpha*(Math.min(achieved,report.extra[i])-support[i]);
      rise[i]+=alpha*(Math.min(achieved,report.added[i])-rise[i]);
      if(demand[i]>1.6&&report.lost[i]>.5)constrained|=1<<i;
      if(pushing&&support[i]>MIN_SHARE&&rise[i]>.035&&report.extra[i]>MIN_SHARE&&achieved>MIN_SHARE){
        helping|=1<<i;
        total+=support[i];
      }
    }
    // One ECU launch per sustained episode. Further changes in membership
    // update the wheels immediately without starting a train of pulses.
    // Threshold the combined increase, so a shared deficit is not lost
    // just because each individual increment is smaller than the total.
    transfer=constrained&&helping&&total>MIN_TOTAL ? constrained|(helping<<4) : 0;
    if(transfer){
      if(!recipients || (quiet>.16&&age>1.1)){recipients=helping;age=0;}
      else if(age<.204)recipients=helping;
      quiet=0;
    }else quiet+=dt;
    const fast=1-Math.exp(-dt/.023),swap=1-Math.exp(-dt/.014),fade=1-Math.exp(-dt/.097);
    for(let i=0;i<4;i++){
      const bit=1<<i;
      const loss=transfer&&(constrained&bit) ? .78+.22*sat(demand[i]/8):0;
      const extra=transfer&&(helping&bit) ? .79+.21*sat(support[i]/8):0;
      amber[i]+=(loss-amber[i])*(loss>amber[i]?fast:helping&bit?swap:fade);
      boost[i]+=(extra-boost[i])*(extra>boost[i]?fast:constrained&bit?swap:fade);
      if(amber[i]<.008)amber[i]=0;
      if(boost[i]<.008)boost[i]=0;
    }
  }
  function sample(lag=0){
    const t=age-lag;
    chip.chip=smooth(t/.035)*(1-smooth((t-.07)/.115));
    chip.contraction=smooth(t/.16);
    for(let i=0;i<4;i++){
      const p=paths[i],sent=recipients&(1<<i);
      p.progress=sat((t-.032)/.172);
      p.packet=sent?smooth((t-.032)/.026)*(1-smooth((t-.204)/.045)):0;
      p.arrival=sent?smooth((t-.18)/.035)*(1-smooth((t-.225)/.074)):0;
      shown.boost[i]=boost[i]*smooth((t-.082)/.072);
    }
    return shown;
  }
  return {report,step,sample,reset,get transfer(){return transfer;}};
}
