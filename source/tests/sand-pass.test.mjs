import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Vehicle,DT,MU} from '../physics.js';
import {createSandField,hardGrip,LOOSE_MU} from '../sand-field.js';
import {sandWeight} from '../sand-shape.js';
import {createTractionReference,rearMidpoint} from '../traction-reference.js';
import {CruisePlanner} from '../cruise-planner.js';

const dist=(a,b)=>Math.hypot(a.X-b.X,a.Y-b.Y);
const entry=()=>new Vehicle({grip:createSandField().grip});

test('松沙覆盖与轮端采样在同一世界坐标下保持一致，离开渲染区再回来不改变地面',()=>{
  const world=createSandField();
  const initial=world.nearby(0,0);
  const p=initial.find(p=>Math.hypot(p.X,p.Y)<17);
  assert.equal(p.halfLength,15);assert.equal(p.halfWidth,7.5);
  assert.ok(Math.abs(world.grip(p.X,p.Y)-LOOSE_MU)<1e-12);
  assert.equal(world.grip(0,0),hardGrip(0,0));
  for(let n=0;n<450;n++){
    const X=740*Math.cos(n/9),Y=-1240*Math.sin(n/5);
    const patches=world.nearby(X,Y);
    for(const q of patches){
      const x=q.X+Math.cos(n*7),y=q.Y+Math.sin(n*7);
      assert.ok(Math.abs(world.grip(x,y)-(hardGrip(x,y)+(LOOSE_MU-hardGrip(x,y))*sandWeight(q,x,y)))<1e-10);
    }
  }
  assert.deepEqual(world.nearby(0,0),initial);
});

test('起点智能演示先后压到左前和左后，轨迹是两车实算的后轴中点，对照不干预主车',()=>{
  const car=entry(),control=entry(),comparison=createTractionReference();
  const plan=new CruisePlanner(()=>.4);
  plan.start(car,.4+Math.PI/2,true);
  let first=-1,rear=-1,ref=null,maxGap=0,seen=0,active=false;
  for(let k=0;k<13/DT;k++){
    const cmd=plan.command(car,DT);
    comparison.step(car,cmd);
    if(comparison.active&&!active){
      seen++;
      ref=car.fork();
      ref.equalTorque=true;
    }
    active=comparison.active;
    car.step(cmd);control.step(cmd);
    assert.equal(car.X,control.X);
    assert.equal(car.Y,control.Y);
    assert.equal(car.packPower,control.packPower);
    if(first<0&&car.wheels[0].mu<.3)first=k;
    if(rear<0&&car.wheels[2].mu<.3)rear=k;
    if(!active)continue;
    ref.step(cmd);
    const paths=comparison.sample(car,1);
    assert.ok(dist(paths.liveEnd,rearMidpoint(car))<1e-10);
    assert.ok(dist(paths.referenceEnd,rearMidpoint(ref))<1e-10);
    if(paths.weight>.99)maxGap=Math.max(maxGap,dist(paths.liveEnd,paths.referenceEnd));
    assert.ok(paths.actual.length<164&&paths.equal.length<164);
  }
  assert.ok(first>0&&rear>first);
  assert.equal(seen,1);
  assert.ok(maxGap>.1);
  assert.equal(comparison.sample(car,1),null);
});

test('手动驶过松沙只触发一次，平地、松开油门和倒车不会误触发',()=>{
  const manual=entry(),plain=new Vehicle(),soft=new Vehicle({grip:()=>LOOSE_MU,ground:()=>0});
  const comparison=createTractionReference(),other=createTractionReference();
  let starts=0;
  for(let k=0;k<7/DT;k++){
    const cmd={throttle:1};
    const before=comparison.active;
    comparison.step(manual,cmd);
    if(!before&&comparison.active)starts++;
    other.step(plain,cmd);assert.ok(!other.active);
    manual.step(cmd);plain.step(cmd);
  }
  assert.equal(starts,1);
  comparison.reset();
  assert.equal(comparison.sample(manual,1),null);
  soft.u=1;
  for(const w of soft.wheels)w.sand=1;
  for(const cmd of [{},{throttle:0},{throttle:1,direction:-1},{throttle:1,brake:1}]){
    other.step(soft,cmd);assert.ok(!other.active);
  }
});

test('分离附着坡道制动能重新分担接地力，合力不足时不强行锁住车身',()=>{
  for(const time of [1.6,1.8]){
    const car=entry();
    for(let k=0;k<Math.round(time/DT);k++)car.step({throttle:1});
    for(let k=0;k<4/DT;k++)car.step({brake:1});
    const {X,Y,heading}=car;
    for(let k=0;k<2/DT;k++){
      car.step({brake:1});
      assert.ok(car.speed<1e-8&&Math.abs(car.r)<1e-8);
      for(const w of car.wheels)assert.ok(Math.hypot(w.Fx,w.Fy)<=w.Fz*w.mu+1e-8);
    }
    assert.ok(dist(car,{X,Y})<1e-8 && Math.abs(car.heading-heading)<1e-8);
    assert.ok(car.wheels.some(w=>w.mu<.3));
  }
  const slick=new Vehicle({grip:()=>.05,ground:x=>.23*x,heading:0,obstacles:()=>[]});
  for(let k=0;k<1/DT;k++)slick.step({brake:1});
  assert.ok(slick.u<-.1);
});

test('自动和手动斜穿均逐轮进入、逐轮驶出松沙',()=>{
  for(const auto of [true,false]){
    const car=entry(),plan=new CruisePlanner(()=>.4);
    if(auto)plan.start(car,.4+Math.PI/2,true);
    const sequence=[];
    for(let k=0;k<9.5/DT;k++){
      car.step(auto?plan.command(car,DT):{throttle:1});
      const mask=car.wheels.reduce((sum,w,j)=>sum+(w.sand>.5?1<<j:0),0);
      if(sequence.at(-1)!==mask)sequence.push(mask);
    }
    assert.deepEqual(sequence,[0,1,5,7,15,14,12,8,0]);
  }
});

test('相同附着下，松沙沉陷随轮载变化，附加滚阻进入电池端功耗',()=>{
  const run=sand=>{
    const grip=()=>.7;
    if(sand)grip.coverage=()=>1;
    const car=new Vehicle({grip,ground:()=>0,obstacles:()=>[]});
    car.u=2;
    for(const w of car.wheels)w.omega=2/.245;
    let energy=0;
    for(let k=0;k<2/DT;k++){car.step({throttle:.4});energy+=car.packPower*DT;}
    return {energy,wheels:car.wheels};
  };
  const dry=run(false),soft=run(true);
  assert.ok(dry.wheels.every(w=>!w.sinkage&&w.rollingCoefficient===.007));
  const [front,,rear]=soft.wheels;
  assert.ok(rear.Fz>front.Fz&&rear.sinkage>front.sinkage&&front.sinkage>0);
  assert.ok(rear.rollingCoefficient>front.rollingCoefficient&&front.rollingCoefficient>.007);
  assert.ok(soft.energy>dry.energy);
});
