import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT,R} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {createRedistributionCue} from '../redistribution.js';
import {createHaptics,contactStress} from '../haptics.js';

const neutral=()=>({lost:[0,0,0,0],extra:[0,0,0,0]});
const wheel=()=>({Fz:100,mu:1,Fx:10,Fy:0,vLong:3,omega:3/R,sand:0,motorTorque:3,rawRequest:3});
const rig=()=>({u:3,v:0,wheels:Array.from({length:4},wheel)});

test('risk reflects combined tyre force, longitudinal slip and delivered compensation',()=>{
  const car=rig(),w=car.wheels[0],r=neutral(),level=()=>contactStress(car.wheels,r);
  assert.equal(level(),0);
  w.Fx=60;w.Fy=80;
  const rolling=level();
  assert.ok(rolling>0);
  w.omega=3.3/R;
  assert.ok(level()>rolling);
  w.Fz=0;
  assert.equal(level(),0);
  w.Fz=100;r.lost[0]=12;
  const initial=level();
  r.extra[1]=6;r.extra[2]=6;
  assert.equal(level(),initial); // command alone is insufficient
  car.wheels[1].motorTorque+=6;
  const part=level();
  car.wheels[2].motorTorque+=6;
  assert.ok(initial>part&&part>level()&&level()>0);
  w.Fx=w.Fy=0;w.omega=3/R;
  assert.equal(level(),0);
});

function run(throttle,rate=60){
  const car=new Vehicle({grip:createSandField().grip}),ref=car.fork();
  const report=createRedistributionCue().report,feedback=createHaptics(),events=[];
  let now=0;
  const pad={index:1,id:'SN30 Pro',vibrationActuator:{playEffect(effect,params){
    assert.equal(effect,'dual-rumble');
    events.push({time:now,sand:Math.max(...car.wheels.map(w=>w.sand)),...params});
  }}};
  const drive={throttle,brake:0,steer:0,direction:1};
  for(let frame=0;frame<rate*8;frame++){
    now=frame*1000/rate;
    assert.ok(feedback.begin(pad,now));
    for(let tick=0;tick<240/rate;tick++){
      car.step(drive,report);ref.step(drive);
      feedback.step(car,report,DT);
    }
    feedback.flush(now);
  }
  assert.deepEqual(car.wheels,ref.wheels);
  for(const key of ['X','Y','heading','packPower'])assert.equal(car[key],ref[key]);
  return events;
}

test('live sand crossing gives one entry, intermittent slip feedback, recovery and unchanged physics',()=>{
  const low=run(.20),high=run(1);
  assert.ok(low.length>=1&&low.length<high.length);
  for(const samples of [low,high,run(1,30),run(1,120)]){
    assert.equal(samples.filter(e=>e.strongMagnitude===.065).length,1);
    assert.ok(samples[0].sand>=.12&&samples[0].sand<.25);
    for(const [i,e] of samples.entries()){
      assert.ok(e.duration<=88&&e.weakMagnitude<=.57&&e.strongMagnitude<=.55);
      if(i)assert.ok(e.time-samples[i-1].time>=175);
    }
  }
  assert.ok(Math.max(...high.map(e=>e.weakMagnitude))>2*Math.max(...low.map(e=>e.weakMagnitude)));
  assert.ok(high.some(e=>e.time>2000&&e.time<3100));
  assert.ok(!high.some(e=>e.time>3700&&e.time<5500));
});

test('entry hysteresis, no kick when taking over on sand, release and device ownership',()=>{
  const h=createHaptics(),car=rig(),r=neutral(),log=[];
  const pad={index:4,id:'pad',hapticActuators:[{pulse:(m,d)=>log.push([m,d])}]};
  function update(sand,now){
    assert.ok(h.begin(pad,now));
    car.wheels[0].sand=sand;
    for(let i=0;i<24;i++)h.step(car,r,DT);
    h.flush(now);
  }
  update(.4,0);update(.01,100);update(.25,200);
  assert.equal(log.length,1);
  h.disconnect(2);assert.equal(log.length,1);
  h.disconnect(4);assert.deepEqual(log[1],[0,0]);
  update(.5,300);update(.04,400);update(.4,500);
  assert.equal(log.length,2);
  update(.01,600);update(.3,700);
  h.begin(null,710);h.stop();
  assert.deepEqual(log.at(-1),[0,0]);
  assert.equal(log.length,4);
});

test('stopped vehicle, unloaded tyres and unreported actuators stay silent',()=>{
  const h=createHaptics(),car=rig(),r=neutral();
  for(const pad of [{index:1},{index:2,get vibrationActuator(){throw Error('unsupported');}}]){
    assert.equal(h.begin(pad,0),false);
  }
  const events=[];
  const pad={index:3,vibrationActuator:{playEffect:()=>events.push(1)}};
  assert.ok(h.begin(pad,0));
  h.step(car,r,DT);
  car.u=0;
  Object.assign(car.wheels[0],{sand:.6,Fx:100});
  for(let i=0;i<240;i++){h.step(car,r,DT);h.flush(i*DT*1000);}
  car.u=3;car.wheels[0].Fz=0;
  for(let i=0;i<240;i++){h.step(car,r,DT);h.flush(1000+i*DT*1000);}
  assert.equal(events.length,0);
});

test('unavailable and rejected effects back off without throwing or muting a replacement controller',async()=>{
  for(const fail of [()=>{throw Error('denied');},()=>Promise.reject(Error('unavailable')),()=>false]){
    const h=createHaptics(),car=rig(),r=neutral();
    const pad={index:0,vibrationActuator:{playEffect:fail}};
    assert.ok(h.begin(pad,0));h.step(car,r,DT);car.wheels[1].sand=1;h.step(car,r,DT);h.flush(0);
    await Promise.resolve();
    assert.equal(h.begin(pad,100),false);
    assert.ok(h.begin({index:2,vibrationActuator:{playEffect(){}}},150));
    h.stop();
  }
});
