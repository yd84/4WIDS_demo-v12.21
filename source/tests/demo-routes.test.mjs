// Use real terrain, planner, 240 Hz tyre solver, reference and event detectors.
// The selector must not require visibility, a favourable draw or an unplayed site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {CruisePlanner} from '../cruise-planner.js';
import {SandEncounters} from '../sand-encounters.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createTurnComparison} from '../turn-comparison.js';
import {createSuspensionEvent} from '../suspension-event.js';
import {createRedistributionCue} from '../redistribution.js';
import {createTractionStory} from '../traction-story.js';
import {routeToWorld,START_HEADING} from '../coordinates.js';
const forward=.40+Math.PI/2;
const initial={X:0,Y:0,heading:START_HEADING};
function simulate(task,pose){
  const field=createSandField(),car=new Vehicle({...pose,grip:field.grip});
  const encounters=new SandEncounters(field,()=>false,()=>{throw Error('Random draw during a request');});
  for(const patch of field.nearby(car.X,car.Y))encounters.played.add(patch.X+','+patch.Y);
  const planner=new CruisePlanner(()=>.32,encounters);
  const turn=createTurnComparison(),suspension=createSuspensionEvent();
  const story=createTractionStory(),cue=createRedistributionCue(),look=createShotLookahead();
  planner.start(car,forward,false,false,task);
  assert.deepEqual([car.X,car.Y,car.heading],[pose.X,pose.Y,pose.heading]);
  if(task==='sand')look.start(car,planner);
  let seen=0;
  for(let i=1;i<60/DT;i++){
    const recovering=!!planner.escape;
    const command=planner.command(car,DT);
    if(recovering!==!!planner.escape){
      suspension.reset();look.reset();
      if(!planner.escape&&task==='sand')look.start(car,planner);
    }
    if(task==='sand')encounters.prepare(car,!planner.escape,true);
    car.step(command,task==='sand'?cue.report:null);
    const event=suspension.update(car,command,DT);
    assert.ok(Math.cos(car.heading-forward)>0,'must remain in forward sector');
    if(task==='turn'){
      const active=turn.active;
      turn.advance(DT);
      if(active&&!turn.active){
        assert.ok(seen>4/DT);
        return;
      }
      turn.step(car,planner,true,true);
      if(active)assert.ok(turn.active,'interrupted by sand or collision');
      if(turn.active){
        assert.ok(car.wheels.every(w=>w.sand<.01));
        planner.requested=null;planner.presenting=true;
        ++seen;
      }
    }else if(task==='suspension'){
      if(event.entered&&Math.abs(car.p)>=.035&&!planner.escape){
        assert.ok(Math.abs(car.suspension.lean)>.01);
        return;
      }
    }else{
      cue.step(car,command,DT);look.step(car,planner,event,DT);
      if(cue.transfer&&encounters.tryStory(car.wheels,story,cue.transfer,look,car.tick)){
        const state=story.sample();
        assert.ok(state.limited&&state.recipients);
        assert.ok(car.wheels.some((w,j)=>w.sand>0&&(state.limited&(1<<j))));
        return;
      }
    }
  }
  assert.fail('No measured '+task+' in 60 s');
}
for(const kind of ['turn','suspension','sand']){
  test('on-demand '+kind+' from the start and a different approach',()=>{
    for(const pose of [initial,{...routeToWorld(35,1),heading:forward+.38}])simulate(kind,pose);
  });
}
