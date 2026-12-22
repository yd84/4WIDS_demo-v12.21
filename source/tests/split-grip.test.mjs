import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT,MU} from '../physics.js';
import {estimateEnvelopes} from '../envelope.js';

const flat={ground:()=>0,obstacles:()=>[],heading:0};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const drive={throttle:1};

test('同一轮心坐标决定接触附着，跟随轮端进入和离开，轮胎力受各自摩擦圆约束',()=>{
  const grip=(x,y)=>x>1.6 && x<3 && y>0 ? .11 : MU;
  const car=new Vehicle({...flat,grip});
  const sequence=[];
  for(let i=0;i<3/DT;i++){
    const expected=car.wheels.map(w=>grip(w.X,w.Y));
    car.step(drive);
    const soft=car.wheels.findIndex(w=>w.mu<MU);
    if(sequence.at(-1)!==soft)sequence.push(soft);
    for(const [j,w] of car.wheels.entries()){
      assert.equal(w.mu,expected[j]);
      assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-8);
      assert.ok(Math.abs(w.torque)<=42+1e-8);
    }
  }
  assert.deepEqual(sequence,[-1,0,-1,2,-1]);
});

test('主车保留限幅前的总需求并协调横摆，四等分参考车只做局部限幅',()=>{
  const grip=(x,y)=>x>=1.6 && x<=5.6 && y>0 ? .11 : MU;
  const car=new Vehicle({...flat,grip});
  for(let i=0;i<1/DT;i++)car.step(drive);
  const ref=car.fork();
  ref.equalTorque=true;
  let rearCompensated=false,independentContact=false;
  for(let i=0;i<3/DT;i++){
    const previous=car.wheels.map(w=>w.torque);
    car.step(drive);ref.step(drive);
    if(car.wheels.some((w,j)=>w.mu!==ref.wheels[j].mu))independentContact=true;
    if(i===96){ // Left front inside, left rear still on high-grip ground.
      const [fl,fr,rl,rr]=ref.wheels;
      const share=ref.wheels.reduce((sum,w)=>sum+w.rawRequest,0)/4;
      assert.ok(fl.torque<share*.6);
      for(const w of [fr,rl,rr])near(w.torque,share);
      const total=car.wheels.reduce((sum,w)=>sum+w.rawRequest,0);
      const actual=car.wheels.reduce((sum,w)=>sum+w.torque,0);
      assert.ok(Math.abs(actual-total)<.01*total);
      rearCompensated=car.wheels[2].torque>rl.torque+4;
    }
    for(const [j,w] of car.wheels.entries()){
      // Losing grip can force immediate torque reduction. Increases are slew-limited.
      assert.ok(w.torque-previous[j]<=110*DT+1e-8);
    }
  }
  assert.ok(independentContact&&rearCompensated);
  assert.ok(car.X>ref.X && Math.abs(car.Y)<Math.abs(ref.Y));
  assert.ok(Math.abs(car.heading)<Math.abs(ref.heading));
});

test('四等分只作用于驱动，同一初态下的制动和能量回收保持一致',()=>{
  const car=new Vehicle({...flat,grip:(x,y)=>y>0 ? .16 : MU});
  for(let i=0;i<2/DT;i++)car.step(drive);
  const ref=car.fork();
  ref.equalTorque=true;
  for(let i=0;i<2/DT;i++){
    const cmd={brake:.7,steer:.2};
    car.step(cmd);ref.step(cmd);
    for(const key of ['X','Y','heading','speed','packPower','drawWh','recoveredWh'])assert.equal(car[key],ref[key]);
    for(const w of car.wheels)assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-8);
  }
  assert.ok(car.recoveredWh>0);
});

test('保持姿态、纵向力与轮载，单轮附着降低会收窄该轮的可行转角',()=>{
  const car=new Vehicle(flat);
  for(let i=0;i<470;i++)car.step(drive);
  const width=r=>r.bands.reduce((sum,[a,b])=>sum+b-a,0);
  const dry=estimateEnvelopes(car);
  car.wheels[0].mu=.30;
  const split=estimateEnvelopes(car);
  assert.ok(width(split[0])>0 && width(split[0])<.4*width(dry[0]));
  assert.ok(width(split[1])>width(split[0]));
});
