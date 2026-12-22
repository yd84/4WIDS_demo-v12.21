import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT} from '../physics.js';
import {FixedClock} from '../timing.js';
import {CruisePlanner} from '../cruise-planner.js';
import {createSandField} from '../sand-field.js';
import {createTurnComparison,preferTurnShot,turnEligible} from '../turn-comparison.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createSuspensionEvent} from '../suspension-event.js';
import {createSuspensionShot} from '../suspension-shot.js';

const forward=.4+Math.PI/2;
function run({hz=60,allow=true,grip=createSandField().grip,abort}={}){
  const settings={grip,X:-16,Y:48,heading:forward+1.058};
  const car=new Vehicle(settings),baseline=new Vehicle(settings);
  const plan=new CruisePlanner(()=>.38),turn=createTurnComparison(),clock=new FixedClock();
  plan.start(car,forward,false,true);
  let reference=null,starts=0,length=0,gap=0,rate=0,frames=0,ticks=0,first=false;
  const fork=car.fork.bind(car);
  car.fork=()=>reference=fork();
  for(let n=0;n<15*hz;n++){
    const dt=turn.advance(1/hz);
    assert.ok(dt>0&&dt<=1/hz);
    if(turn.active)frames++;
    clock.advance(dt,()=>{
      const cmd=plan.command(car,DT);
      car.step(cmd);baseline.step(cmd);
      const before=turn.active;
      turn.step(car,plan,allow);
      if(!turn.active)return;
      ticks++;
      if(!before){
        starts++;
        const f=turn.sample(car,1);
        assert.deepEqual(f.liveEnd,f.referenceEnd);
        assert.deepEqual([car.X,car.Y,car.u,car.v,car.r],[reference.X,reference.Y,reference.u,reference.v,reference.r]);
        first=true;
      }
      assert.equal(reference.tick,car.tick);
      for(let j=0;j<4;j++){
        const w=reference.wheels[j];
        assert.equal(w.target,j<2?car.wheels[j].target:0);
        assert.equal(w.delta,j<2?car.wheels[j].delta:0);
        assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-7);
      }
      const f=turn.sample(car,1);
      length=Math.max(length,f.actual.at(-1).s);
      assert.ok(f.actual.length<164&&f.equal.length<164);
      gap=Math.max(gap,Math.hypot(f.liveEnd.X-f.referenceEnd.X,f.liveEnd.Y-f.referenceEnd.Y));
      if(Math.abs(car.r)>.5)rate=Math.max(rate,Math.abs(car.r)-Math.abs(reference.r));
      if(abort&&ticks===240){
        abort(turn,car,plan,reference);
        assert.equal(turn.active,false);
        assert.equal(turn.sample(car,1),null);
        assert.equal(turn.advance(.02),.02);
        allow=false;
      }
    });
  }
  assert.equal(turn.focus,0);
  assert.equal(turn.active,false);
  assert.deepEqual([car.X,car.Y,car.heading,car.drawWh],[baseline.X,baseline.Y,baseline.heading,baseline.drawWh]);
  return {starts,gap,length,rate,first,duration:frames/hz};
}

test('same front steering, straight reference rears, distinct front-axle arcs without changing live physics',()=>{
  for(const hz of [15,60]){
    const result=run({hz});
    assert.equal(result.starts,1);
    assert.ok(result.duration>7&&result.duration<12);
    assert.ok(result.gap>1.5&&result.length>5&&result.rate>.15);
  }
});

test('no dry comparison without permission or on low grip',()=>{
  assert.equal(run({allow:false}).starts,0);
  assert.equal(run({grip:()=>.75}).starts,0);
});

test('one opening sand story leaves the first bend alone, preference expires after catching up',()=>{
  assert.equal(preferTurnShot(0,0,1),false);
  assert.equal(preferTurnShot(0,1,1),true);
  assert.equal(preferTurnShot(1,1,1),false);
  assert.equal(preferTurnShot(1,1,3),true);
  assert.equal(preferTurnShot(2,1,3),false);
  assert.equal(preferTurnShot(3,3,3),false);
  const shot=createSuspensionShot();
  shot.afterTurn(20);
  assert.equal(shot.observe({entered:true},29.999),undefined);
  assert.equal(shot.status(29.999).phase,'cooldown');
  assert.equal(shot.observe({entered:true},30),true);
});

test('earlier admission still requires a real low speed, opposite rear steer and a dry sustained bend on either side',()=>{
  for(const sign of [-1,1]){
    const car=new Vehicle({ground:()=>0,heading:0});
    car.u=car.speed=1.8;car.r=.13*car.u*sign;
    for(const w of car.wheels){w.Fz=200;w.delta=(w.x>0?.11:-.10)*sign;}
    const plan={cursor:0,commandValue:{steer:.23*sign},
      points:Array.from({length:18},(_,i)=>({X:i*.32,Y:0,heading:sign*i/17*Math.PI/4}))};
    assert.equal(turnEligible(car,plan),false);
    assert.equal(turnEligible(car,plan,true),true);
    const turn=createTurnComparison();
    turn.step(car,plan,false,true);assert.equal(turn.active,false);
    plan.points[15].lateral=1.85;assert.equal(turnEligible(car,plan,true),false);
    delete plan.points[15].lateral;
    car.speed=3;assert.equal(turnEligible(car,plan,true),false);
    car.speed=1.8;car.wheels[0].sand=.5;assert.equal(turnEligible(car,plan,true),false);
    car.wheels[0].sand=0;car.wheels[2].delta=car.wheels[3].delta=0;
    assert.equal(turnEligible(car,plan,true),false);
    car.wheels[2].delta=car.wheels[3].delta=-.10*sign;
    for(const p of plan.points)p.heading*=.8;
    assert.equal(turnEligible(car,plan,true),false);
  }
});

test('the existing half-second forecast can reserve a turn but does not start the comparison early',()=>{
  const car=new Vehicle({grip:createSandField().grip,X:-16,Y:48,heading:forward+1.058});
  const plan=new CruisePlanner(()=>.38),turn=createTurnComparison();
  const detector=createSuspensionEvent(),look=createShotLookahead();
  plan.start(car,forward,false,true);look.start(car,plan);
  let predicted=0;
  for(let i=1;i<=5/DT;i++){
    const cmd=plan.command(car,DT);
    car.step(cmd);
    look.step(car,plan,detector.update(car,cmd,DT),DT);
    if(!predicted&&look.turnAhead())predicted=i;
    turn.step(car,plan,true,true);
    if(turn.active){
      assert.ok(predicted>0);
      assert.equal(i-predicted,Math.round(.5/DT));
      break;
    }
  }
  assert.ok(turn.active);
  look.reset();assert.equal(look.turnAhead(),false);
});

test('takeover, collision on either branch and escape stop the comparison and time dilation',()=>{
  for(const abort of [
    t=>t.interrupt(),
    (t,c,p)=>{c.collisionCount++;t.step(c,p,true);},
    (t,c,p,r)=>{r.collisionCount++;t.step(c,p,true);},
    (t,c,p)=>{p.escape={};t.step(c,p,true);p.escape=null;}
  ])assert.ok(run({abort}).first);
});
