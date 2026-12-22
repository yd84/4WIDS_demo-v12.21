import test from 'node:test';
import assert from 'node:assert/strict';
import {createTractionStory,forecastMask} from '../traction-story.js';
import {createRedistributionCue} from '../redistribution.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createSuspensionEvent} from '../suspension-event.js';
import {Vehicle,DT} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {CruisePlanner} from '../cruise-planner.js';
import {FixedClock} from '../timing.js';

test('three captions select the actual pair, mutually exclusive highlights and one signal',()=>{
  const story=createTractionStory();
  assert.ok(!story.begin(0));
  assert.ok(story.begin(0x82));
  story.advance(.74);
  let frame=story.sample();
  assert.equal(frame.text,'右前轮附着受限');
  assert.equal(frame.cue.amber[1],1);
  assert.ok(!frame.cue.boost.some(Boolean)&&!frame.cue.chip.chip);
  story.advance(2.46);
  frame=story.sample();
  assert.equal(frame.text,'ECU 重新分配驱动转矩');
  assert.ok(frame.cue.chip.chip>.9);
  assert.deepEqual(frame.cue.paths.map(p=>!!p.packet),[false,false,false,true]);
  story.advance(2.5);
  frame=story.sample();
  assert.equal(frame.text,'右后轮增加转矩');
  assert.equal(frame.cue.boost[3],1);
  assert.ok(frame.cue.paths.every(p=>!p.packet));
  story.advance(2.5);
  assert.equal(story.sample().stage,0);
  assert.equal(story.sample().zoom,0);
  assert.ok(story.ready);
  assert.ok(story.begin(0x41));
});

test('smooth playback time is independent of render rate and integrates fixed physics steps',()=>{
  for(const hz of [10,30,60,120,144]){
    const story=createTractionStory(),clock=new FixedClock();
    story.begin(0x41);
    let ticks=0;
    for(let k=0;k<9*hz;k++){
      const dt=story.advance(1/hz);
      assert.ok(dt>0&&dt<=1/hz+1e-12);
      clock.advance(dt,()=>ticks++);
    }
    const slow=(.1693475-.115/2)/(6.8-.115/2);
    const expected=.1693475+1.3*(1+slow)/2+.90;
    assert.ok(Math.abs(ticks*DT+clock.remainder-expected)<1e-9);
    assert.equal(story.sample().zoom,0);
    assert.equal(story.advance(1/hz),1/hz);
  }
});

test('takeover returns full simulation time on the first input, even during dispatch',()=>{
  for(const time of [.7,3.6,5.8,7.6]){
    const story=createTractionStory();
    story.begin(0x41);story.advance(time);
    const before=story.sample().zoom;
    story.interrupt();
    assert.equal(story.sample().stage,0);
    assert.equal(story.sample().cue,null);
    assert.equal(story.sample().zoom,before);
    assert.equal(story.advance(.02),.02);
    assert.ok(!story.begin(0x41));
    story.advance(.48);
    assert.equal(story.sample().zoom,0);
    assert.ok(story.ready);
  }
});

test('a live, sustained FL to three wheels event passes the existing forecast without changing the car',()=>{
  const car=new Vehicle({grip:createSandField().grip}),ref=car.fork();
  const plan=new CruisePlanner(()=>.4),cue=createRedistributionCue();
  plan.start(car,.4+Math.PI/2,true);
  const ahead=createShotLookahead(),detector=createSuspensionEvent();
  ahead.start(car,plan);
  assert.equal(ahead.sustained(car.tick,0xe1),false);
  let when=0;
  for(let k=0;k<575;k++){
    const cmd=plan.command(car,DT);
    car.step(cmd,cue.report);ref.step(cmd);cue.step(car,cmd,DT);
    ahead.step(car,plan,detector.update(car,cmd,DT),DT);
    if(!when&&cue.transfer&&ahead.sustained(car.tick,cue.transfer)){
      assert.equal(cue.transfer,0xe1);
      when=k*DT;
      assert.equal(ahead.sustained(car.tick,0x41),false);
    }
    if(k===480)assert.equal(forecastMask(car,cue.report),0xe1);
  }
  assert.ok(when>1.8&&when<1.95);
  assert.deepEqual(car.wheels,ref.wheels);
  assert.equal(car.packPower,ref.packPower);
  ahead.reset();
  assert.ok(!ahead.sustained(car.tick,0xe1));
});

test('each caption leads its moving cue and remains visible after the eye returns to the car',()=>{
  const story=createTractionStory();
  story.begin(0x41);
  let now=0;
  function at(t){
    story.advance(t-now);now=t;
    const frame=story.sample();
    assert.equal(frame.opacity,1);
    return frame.cue;
  }
  assert.equal(at(.3).amber[0],0);
  assert.equal(at(1.8).amber[0],1);
  assert.equal(at(2.7).paths[2].packet,0);
  assert.ok(at(3.35).paths[2].packet>.95);
  assert.ok(at(4.14).paths[2].progress>.95);
  assert.equal(at(4.76).boost[2],0);
  assert.equal(at(6.57).boost[2],1);
  story.advance(.23);
  assert.equal(story.sample().stage,3);
  story.advance(.21);
  assert.equal(story.sample().stage,0);
});

test('every disjoint combination uses the complete source and recipient sets',()=>{
  const names=['左前','右前','左后','右后'];
  const flags=bits=>names.map((_,i)=>!!(bits&(1<<i)));
  const caption=bits=>names.filter((_,i)=>flags(bits)[i]).join('、')+'轮';
  for(let from=0;from<16;from++)for(let to=0;to<16;to++){
    const story=createTractionStory();
    const valid=!!(from&&to&&!(from&to));
    assert.equal(story.begin(from|(to<<4)),valid);
    if(!valid)continue;
    story.advance(1);
    const state=story.sample();
    assert.equal(state.text,caption(from)+'附着受限');
    assert.deepEqual(Array.from(state.cue.amber,Boolean),flags(from));
    story.advance(2.4);
    assert.deepEqual(story.sample().cue.paths.map(p=>!!p.packet),flags(to));
    story.advance(2.5);
    assert.equal(story.sample().text,caption(to)+'增加转矩');
    assert.deepEqual(Array.from(state.cue.boost,Boolean),flags(to));
  }
});
