import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle,DT} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {createHaptics} from '../haptics.js';
import {decodePad} from '../gamepad.js';

function input(hardware,up=1,down=0){
  return {hardware,up,down,steer:0};
}

test('calibrated left Y sets the strength of both motors in either direction',()=>{
  const h=createHaptics(),log=[];
  const pad={index:1,id:'pad',mapping:'standard',axes:[1,0,-1,1],buttons:[],
    vibrationActuator:{playEffect:(_,params)=>log.push(params),reset:()=>log.push(null)}};
  let now=0;
  function push(y,profile){
    pad.axes[1]=y;
    const state=decodePad(pad,profile);
    h.update({...state,hardware:pad},now+=800);
  }
  for(const y of [-.049,0,.03,.049])push(y);
  assert.deepEqual(log,[]);
  for(const sign of [-1,1]){
    for(const fraction of [.25,.5,.75,1]){
      push(sign*(.03+.97*fraction));
      assert.ok(Math.abs(log.at(-1).strongMagnitude-(.35+.65*fraction))<1e-9);
      assert.equal(log.at(-1).strongMagnitude,log.at(-1).weakMagnitude);
    }
  }
  const profile={drive:{axis:1,sign:1,zero:.07},steer:{axis:2,sign:-1,zero:0}};
  for(const sign of [-1,1]){
    push(.07+sign*(1-sign*.07)*.515,profile);
    assert.ok(Math.abs(log.at(-1).weakMagnitude-.675)<1e-9);
  }
  push(.07,profile);
  assert.equal(log.at(-1),null);
});

test('pulses get stronger and more frequent, extending only in the final quarter of travel',()=>{
  for(const travel of [.00001,...Array.from({length:100},(_,i)=>(i+1)/100),1.05]){
    const u=Math.min(travel,1);
    // Interpolate between 1 pulse per 800 ms and 1 per 220 ms.
    const period=1/((1-u)/800+u/220),level=.35+.65*u;
    const duration=u<=.75?120:Math.round(200-320*(1-u));
    assert.ok(period-duration>=20-1e-6);
    for(const dir of [1,-1]){
      const events=[],h=createHaptics();
      const pad={index:3,vibrationActuator:{playEffect:(effect,p)=>events.push(p)}};
      const s=dir===1?input(pad,travel):input(pad,0,travel);
      h.update(s,0);h.update(s,period-.01);
      assert.equal(events.length,1);
      h.update(s,period);
      assert.equal(events.length,2);
      for(const e of events)assert.deepEqual(e,{startDelay:0,duration,strongMagnitude:level,weakMagnitude:level});
    }
  }
});

test('constant travel stays constant while speed and terrain change at 30, 60 and 120 Hz',()=>{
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
      h.update(input(pad),now);
    }
    assert.deepEqual(car.wheels,ref.wheels);
    for(const key of ['X','Y','heading','packPower'])assert.equal(car[key],ref[key]);
    assert.ok(events.some(e=>e.speed<.5)&&events.some(e=>e.speed>3));
    assert.ok(events.some(e=>e.sand>.4)&&events.some(e=>!e.sand));
    for(const [i,e] of events.entries()){
      assert.equal(e.effect,'dual-rumble');
      assert.equal(e.strongMagnitude,1);
      assert.equal(e.weakMagnitude,e.strongMagnitude);
      if(i){
        const gap=e.time-events[i-1].time;
        assert.equal(e.duration,200);
        assert.ok(gap>=220-1e-6&&gap<220+1000/rate+1e-6);
      }
    }
  }
});

test('longer pulses preserve onset timing on single-channel pads and stop on release',()=>{
  const h=createHaptics(),log=[];
  const pad={index:3,hapticActuators:[{pulse:(m,d)=>log.push([m,d])}]};
  h.update(input(pad,1),0);
  h.update(input(pad,1),219.99);
  assert.deepEqual(log,[[1,200]]);
  h.update(input(pad,1),220);
  h.update(input(pad,.9),457.2);
  assert.deepEqual(log,[[1,200],[1,200],[.935,168]]);
  h.update(input(pad,0),470);
  assert.deepEqual(log.at(-1),[0,0]);
});

test('changing travel refreshes early, neutral stops immediately even when steering',()=>{
  const h=createHaptics(),log=[];
  const pad={index:4,id:'pad',hapticActuators:[{pulse:(m,d)=>log.push([m,d])}]};
  h.update(input(pad,.25),0);
  h.update(input(pad,.75),35);
  assert.deepEqual(log,[[.5125,120]]);
  h.update(input(pad,.75),268.70);
  assert.equal(log.length,1);
  h.update(input(pad,.75),268.71);
  assert.deepEqual(log.map(e=>e[0]),[.5125,.8375]);
  h.update({...input(pad,0),steer:1},366);
  assert.deepEqual(log.at(-1),[0,0]);
  h.update(input(pad,0),385);
  assert.equal(log.length,3);
  h.update(input(pad,0,.4),386);
  h.disconnect(2);assert.equal(log.length,4);
  h.disconnect(4);assert.deepEqual(log.at(-1),[0,0]);
  h.update(input(pad),400);
  h.update(null,401);
  assert.deepEqual(log.at(-1),[0,0]);
  assert.equal(log.length,7);
});

test('backing off delays and softens the next pulse without replaying missed ones',()=>{
  const h=createHaptics(),log=[];
  const pad={index:2,vibrationActuator:{playEffect:(_,p)=>log.push(p.strongMagnitude)}};
  h.update(input(pad,1),0);
  h.update(input(pad,.25),220);
  h.update(input(pad,.25),482.19);
  assert.deepEqual(log,[1]);
  h.update(input(pad,.25),482.20);
  h.update(input(pad,.5),3000);
  h.update(input(pad,1),3001);
  assert.deepEqual(log,[1,.5125,.675]);
});

test('no actuator output for invalid travel and no delayed restart after release',async()=>{
  let rejectOld;
  const log=[],h=createHaptics();
  const pad={index:1,vibrationActuator:{
    playEffect(_,p){log.push(p.strongMagnitude);return new Promise((_,reject)=>{rejectOld=reject;});},
    reset(){log.push(0);}
  }};
  h.update(input(pad,NaN),0);
  h.update(input(pad,Infinity),1);
  h.update(input(pad,.5),2);
  h.update(null,3);
  const rejectFirst=rejectOld;
  h.update(input(pad,0,.25),4);
  rejectFirst(Error('preempted'));
  await Promise.resolve();
  h.update(null,5);
  assert.deepEqual(log,[.675,0,.5125,0]);
});

test('unsupported and rejected effects stay nonfatal, retries back off and new devices still work',async()=>{
  for(const fail of [()=>{throw Error('denied');},()=>Promise.reject(Error('unavailable')),()=>false]){
    const h=createHaptics();
    h.update(input({index:1}),0);
    h.update(input({index:2,get vibrationActuator(){throw Error('unsupported');}}),0);
    let count=0;
    const pad={index:0,vibrationActuator:{playEffect(){count++;return fail();}}};
    h.update(input(pad),0);
    await Promise.resolve();
    h.update(input(pad),100);
    assert.equal(count,1);
    h.update(input({index:2,vibrationActuator:{playEffect(){count++;}}}),150);
    assert.equal(count,2);
    h.stop();
  }
});
