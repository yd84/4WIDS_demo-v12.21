// Each close-up has its own counterfactual. Start at the accepted camera
// trigger, never at a predicted future pose and never from the previous turn.
export function forkPassive(source) {
  const car=source.fork();
  car.activeSuspension=false;
  // No residual actuator force, even at the first tick. Preserve spring
  // deflection, damper velocity, tyre state and every body velocity.
  for(const w of car.wheels) {
    w.actuatorForce=0;
    w.axialForce=0;
    w.suspensionPower=0;
  }
  car.packPower=car.wheels.reduce((sum,w)=>sum+w.busPower,0);
  return car;
}

export function createPassiveReference() {
  let passive=null,oldRoll=0,oldPitch=0;
  const pose={roll:0,pitch:0};
  return {
    start(source) {
      passive=forkPassive(source);
      oldRoll=passive.roll;
      oldPitch=passive.pitch;
    },
    step(command) {
      if(!passive)return;
      oldPitch=passive.pitch;
      oldRoll=passive.roll;
      passive.step(command);
    },
    sample(alpha) {
      if(!passive)return null;
      pose.pitch=oldPitch+(passive.pitch-oldPitch)*alpha;
      pose.roll=oldRoll+(passive.roll-oldRoll)*alpha;
      return pose;
    },
    reset() {passive=null;}
  };
}
