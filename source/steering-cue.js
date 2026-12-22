// This observer consumes only the four commanded angles. No state from the
// presentation is read by the controller, reference car or shot predictor.
const DEG = Math.PI / 180;
const THRESHOLD = 2.5 * DEG;
const COOLDOWN = 1.55;
const LAUNCH = .16, TRANSIT = .51, ARRIVAL = LAUNCH + TRANSIT;
function smooth(u) {
  const t=Math.max(0,Math.min(u,1));
  return t*t*(3-2*t);
}

export function createSteeringCue(wheels) {
  const turns = wheels.map(w=>({peak:w.target, direction:0, anchor:w.target, quiet:0}));
  const cue = {chip:0, contraction:0, progress:0, packet:0, arrival:0};
  let age = Infinity;
  function reset() {
    age=Infinity;
    for (let i=0;i<turns.length;i++) {
      const t=turns[i];
      t.anchor=t.peak=wheels[i].target;
      t.direction=t.quiet=0;
    }
  }
  function step(dt) {
    age+=dt;
    let event=false;
    for (let i=0;i<turns.length;i++) {
      const t=turns[i], angle=wheels[i].target;
      if (Math.abs(angle-t.anchor)>.18*DEG) {
        t.anchor=angle;t.quiet=0;
      } else if ((t.quiet+=dt)>.55) {
        t.direction=0;t.peak=angle;
      }
      // One event per sweep. Track its extremum until a meaningful reversal
      // or a settled command. Movement during lockout is never queued.
      const travel=angle-t.peak;
      if (travel*t.direction>0) t.peak=angle;
      else if (Math.abs(travel)>=THRESHOLD) {
        t.direction=Math.sign(travel);t.peak=angle;
        event=true;
      }
    }
    if (event && age>=COOLDOWN) age=0;
  }
  function sample(lag=0) {
    // Slow enough to read on a display. The times here are illustrative and
    // never delay the gauges, actuator state or actual control calculation.
    const t=age-lag;
    cue.chip=smooth(t/.068)*(1-smooth((t-.15)/.17));
    cue.contraction=smooth(t/.28);
    cue.progress=Math.max(0,Math.min(1,(t-LAUNCH)/TRANSIT));
    cue.packet=smooth((t-LAUNCH)/.044)*(1-smooth((t-ARRIVAL)/.16));
    cue.arrival=smooth((t-ARRIVAL+.024)/.081)*(1-smooth((t-ARRIVAL-.067)/.20));
    return cue;
  }
  return {step,reset,sample};
}
