import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT,GOVERNED_SPEED} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {createHaptics,speedLevel} from '../haptics.js';

test('level follows road speed in either direction, silent at rest and capped at the governor',()=>{
  for(const kmh of [-20,-10,-5,0,5,10,15,20]){
    assert.ok(Math.abs(speedLevel(kmh/3.6)-Math.abs(kmh)/20)<1e-12);
  }
  for(const invalid of [0,.001,NaN,Infinity,undefined])assert.equal(speedLevel(invalid),0);
  assert.equal(speedLevel(1.5*GOVERNED_SPEED),1);
});

test('real driving across rock and sand uses only car speed at 30, 60 and 120 Hz',()=>{
  for(const rate of [30,60,120]){
    const car=new Vehicle({grip:createSandField().grip}),ref=car.fork();
    const h=createHaptics(),events=[];
    let now=0;
    const pad={index:1,id:'SN30 Pro',vibrationActuator:{playEffect(effect,params){
      events.push({time:now,speed:car.speed,sand:Math.max(...car.wheels.map(w=>w.sand)),effect,...params});
    }}};
    const drive={throttle:1,brake:0,steer:0,direction:1};
    for(let frame=0;frame<rate*8;frame++){
      now=frame*1000/rate;
      for(let tick=0;tick<1/(rate*DT);tick++){
        car.step(drive);ref.step(drive);
      }
      h.update(pad,true,car.speed,now);
    }
    assert.deepEqual(car.wheels,ref.wheels);
    for(const key of ['X','Y','heading','packPower'])assert.equal(car[key],ref[key]);
    assert.ok(events.some(e=>e.sand>.4)&&events.some(e=>!e.sand));
    for(const [i,e] of events.entries()){
      assert.equal(e.effect,'dual-rumble');
      assert.equal(e.strongMagnitude,speedLevel(e.speed));
      assert.equal(e.weakMagnitude,e.strongMagnitude);
      if(i){
        const gap=e.time-events[i-1].time;
        assert.ok(gap>=80&&gap<events[i-1].duration);
      }
    }
  }
});

test('same driver keeps feedback while coasting. Stop immediately at rest or on disconnect',()=>{
  const h=createHaptics(),log=[];
  const pad={index:4,id:'pad',hapticActuators:[{pulse:(m,d)=>log.push([m,d])}]};
  h.update(pad,false,4,0);
  assert.equal(log.length,0);
  h.update(pad,true,4,1);
  h.update(pad,false,3,101);
  assert.deepEqual(log.map(e=>e[0]),[speedLevel(4),speedLevel(3)]);
  h.update(pad,false,0,106);
  assert.deepEqual(log.at(-1),[0,0]);
  h.update(pad,false,3,200);
  assert.equal(log.length,3);
  h.update(pad,true,2,300);
  h.disconnect(2);assert.equal(log.length,4);
  h.disconnect(4);assert.deepEqual(log.at(-1),[0,0]);
  h.update(pad,true,2,400);
  h.update({...pad,index:3},false,3,410);
  assert.deepEqual(log.at(-1),[0,0]);
  assert.equal(log.length,7);
});

test('unsupported and rejected effects stay nonfatal, retries back off and new devices still work',async()=>{
  for(const fail of [()=>{throw Error('denied');},()=>Promise.reject(Error('unavailable')),()=>false]){
    const h=createHaptics();
    h.update({index:1},true,1,0);
    h.update({index:2,get vibrationActuator(){throw Error('unsupported');}},true,1,0);
    let count=0;
    const pad={index:0,vibrationActuator:{playEffect(){count++;return fail();}}};
    h.update(pad,true,1,0);
    await Promise.resolve();
    h.update(pad,true,1,100);
    assert.equal(count,1);
    h.update({index:2,vibrationActuator:{playEffect(){count++;}}},true,1,150);
    assert.equal(count,2);
    h.stop();
  }
});
