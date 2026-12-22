import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT} from '../physics.js';
import {sandWeight} from '../sand-shape.js';
import {createSandField} from '../sand-field.js';
import {SandEncounters} from '../sand-encounters.js';
import {CruisePlanner} from '../cruise-planner.js';
import {createTractionStory} from '../traction-story.js';
import {createRedistributionCue} from '../redistribution.js';
import {createSuspensionEvent} from '../suspension-event.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createTractionReference} from '../traction-reference.js';
import {START_HEADING} from '../world.js';

const car={X:0,Y:0,heading:START_HEADING},forward=.4+Math.PI/2;
const confirmed={sustained:()=>true};
function touch(p,tick=0){return {tick,wheels:[{X:p.X,Y:p.Y,sand:.9}]};}
test('every traversable site gets a route, one 90/10 decision controls actual confirmed stories',()=>{
  const field=createSandField(),patch=field.site(0,0);
  let stories=0,draws=0;
  for(let i=0;i<1000;i++){
    const policy=new SandEncounters(field,()=>true,()=>{draws++;return i/1000;});
    assert.ok(policy.select(car,()=>[patch]));
    const story=createTractionStory();
    policy.prepare(touch(patch),true);
    const played=policy.tryStory([patch],story,0x41,confirmed,0);
    assert.equal(played,i<900);
    stories+=Number(played);
  }
  assert.equal(draws,1000);
  assert.equal(stories,900);
});
test('an encounter needs visible, forward, traversable sand and draws only once per pass',()=>{
  const field=createSandField(),p=field.site(0,0);
  let draws=0,visible=false;
  const policy=new SandEncounters(field,patch=>visible&&patch===p,()=>{draws++;return .9;});
  const route=()=>[p];
  policy.select(car,route);
  visible=true;
  policy.select({...car,heading:car.heading+Math.PI},route);
  policy.select(car,()=>null);
  assert.equal(draws,0);
  policy.select(car,route);
  policy.start(true);
  for(let i=0;i<60;i++)policy.select(car,route);
  assert.equal(draws,1);
  policy.select({...car,X:100},()=>null);
  policy.select(car,route);
  assert.equal(draws,2);
});
test('opening remains fixed, a new site can play immediately, returning to a played site never replays it',()=>{
  const field=createSandField(),v=new Vehicle({grip:field.grip});
  let draws=0;
  const policy=new SandEncounters(field,()=>true,()=>{draws++;return .1;});
  const plan=new CruisePlanner(()=>.4,policy),ref=new CruisePlanner(()=>.4);
  plan.start(v,forward,true);ref.start(v,forward,true);
  assert.deepEqual(plan.points,ref.points);
  assert.equal(draws,0);
  const p=field.site(0,0),story=createTractionStory();
  policy.prepare(touch(p),true);
  assert.ok(policy.tryStory([p],story,0x41,confirmed,0));
  story.advance(8.1);
  const next={X:40*Math.cos(car.heading),Y:40*Math.sin(car.heading),heading:car.heading};
  const [q]=policy.select(next,q=>[q]);
  policy.prepare(touch(q),true);
  assert.ok(!policy.tryStory([p],story,0x41,confirmed,0));
  assert.ok(policy.tryStory([q],story,0x41,confirmed,0));
  assert.equal(draws,1);
  policy.select({...car,X:100},()=>null);
  policy.select(car,()=>[p]);
  assert.equal(policy.passes.get(p),'normal');
  assert.equal(draws,1);
  plan.start(v,forward,true);
  assert.notDeepEqual(plan.points,ref.points);
});
test('a missed transfer releases the comparison once and cannot interrupt it later',()=>{
  const field=createSandField(),p=field.site(0,0),policy=new SandEncounters(field,()=>true,()=>0);
  policy.select(car,()=>[p]);
  policy.prepare(touch(p),true);
  assert.equal(policy.pending,p);
  assert.ok(!policy.tryStory([p],createTractionStory(),0x41,{sustained:()=>false},20));
  policy.prepare(touch(p,900),true);
  assert.ok(!policy.pending);
  policy.prepare(touch(p,901),true);
  assert.ok(!policy.tryStory([p],createTractionStory(),0x41,confirmed,901));
});
test('normal and story passes drive identical paths',()=>{
  const field=createSandField();
  function run(draw){
    const v=new Vehicle({grip:field.grip});
    const policy=draw&&new SandEncounters(field,()=>true,draw);
    const plan=new CruisePlanner(()=>.4,policy);
    plan.start(v,forward,false);
    let sand=false;
    for(let k=0;k<10/DT;k++){
      v.step(plan.command(v,DT));
      sand||=v.wheels.some(w=>w.sand>.5);
      assert.ok(Math.cos(v.heading-forward)>0);
    }
    assert.equal(v.collisionCount,0);
    return {sand,X:v.X,Y:v.Y,mode:policy?.passes.get(field.site(0,0))};
  }
  const story=run(()=>.2),normal=run(()=>.9);
  assert.equal(story.mode,'story');
  assert.deepEqual(normal,{...story,mode:'normal',sand:true});

});

test('the comparison keeps calculating invisibly, fades in after camera return and expires normally',()=>{
  const field=createSandField(),v=new Vehicle({grip:field.grip});
  const plan=new CruisePlanner(()=>.4),normal=createTractionReference(),deferred=createTractionReference();
  plan.start(v,forward,true);
  let hidden=false,shown=false;
  for(let i=0;i<14/DT;i++){
    const cmd=plan.command(v,DT),hold=i<3/DT;
    normal.step(v,cmd);deferred.step(v,cmd,hold);
    v.step(cmd);
    const a=normal.sample(v,1),b=deferred.sample(v,1);
    if(hold&&a){assert.equal(b,null);hidden=true;}
    if(!hold&&a&&!shown){
      assert.deepEqual(b.referenceEnd,a.referenceEnd);
      assert.deepEqual(b.equal,a.equal);
      assert.ok(b.weight<.01&&a.weight>.9);
      shown=true;
    }
  }
  assert.ok(hidden&&shown);
  assert.equal(deferred.sample(v,1),null);
});
test('brief real transfers keep the reading time and use a smaller simulation interval',()=>{
  const story=createTractionStory();
  assert.ok(story.begin(0x41,true));
  const dt=story.advance(6.8);
  assert.ok(Math.abs(dt-.065)<1e-8);
  assert.equal(story.sample().stage,3);
  story.advance(1.31);
  assert.ok(story.ready);
});
test('later real transfers start only with a reservation and a matching forecast',()=>{
  let seed=7719;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const field=createSandField(),v=new Vehicle({grip:field.grip});
  const policy=new SandEncounters(field,()=>true,()=>.1),plan=new CruisePlanner(rng,policy);
  const story=createTractionStory(),cue=createRedistributionCue();
  const ahead=createShotLookahead(),detector=createSuspensionEvent();
  plan.start(v,forward,true);ahead.start(v,plan);
  const seen=new Set();
  for(let k=0;k<160/DT;k++){
    const cmd=plan.command(v,DT);
    policy.prepare(v,story.ready);
    v.step(cmd,cue.report);cue.step(v,cmd,DT);
    ahead.step(v,plan,detector.update(v,cmd,DT),DT);
    const transfer=cue.transfer;
    if(!transfer)continue;
    const p=policy.pending;
    if(policy.tryStory(v.wheels,story,transfer,ahead,v.tick)){
      assert.ok(!seen.has(p));
      assert.ok(ahead.sustained(v.tick,transfer)||ahead.sustained(v.tick,transfer,20));
      seen.add(p);
      story.advance(8.1);
    }
  }
  assert.ok(seen.has(field.site(0,0))&&seen.size>=2);
});

test('a thin site retains its centre and its outline while the rim becomes softer',()=>{
  const p={X:0,Y:0,heading:0,halfLength:15,halfWidth:7.5,seed:42,thickness:.76};
  const full={...p,thickness:1};
  assert.equal(sandWeight(p,0,0),.76);
  let rim=0;
  for(let x=0;x<20;x+=.04){
    const original=sandWeight(full,x,0),current=sandWeight(p,x,0);
    if(x<10)assert.equal(current,.76);
    assert.equal(current===0,original===0);
    assert.ok(current<=original+1e-12&&current>=.76*original-1e-12);
    rim=Math.max(rim,current);
  }
  assert.ok(rim>.93);
});
