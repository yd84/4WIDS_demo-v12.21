import test from 'node:test';
import assert from 'node:assert/strict';
import {createPresses} from '../controls.js';
import {DriverInput} from '../input.js';
import {FixedClock, STEP} from '../timing.js';
import {createHistory,formatWatts} from '../pack-chart.js';
import {Vehicle} from '../physics.js';
import {estimateEnvelopes} from '../envelope.js';

test('One direction can have several owners. Cancelling or releasing one must not stop the others',()=>{
  const events=[];
  const keys=createPresses((key,down)=>events.push([key,down]));
  keys.press('ArrowUp','ArrowUp');keys.press(1,'ArrowUp');keys.press(1,'ArrowUp');
  keys.release(1);keys.press(2,'ArrowLeft');keys.release(1);
  assert.deepEqual(events,[['ArrowUp',true],['ArrowLeft',true]]);
  keys.clear();keys.clear();
  assert.deepEqual(events.slice(2),[['ArrowUp',false],['ArrowLeft',false]]);
});

test('Fixed steps are independent of display rate, and a long stall cannot fast-forward the vehicle',()=>{
  for(const fps of [24,30,60,90,120,144,165]){
    const clock=new FixedClock();
    let count=0;
    for(let i=0;i<2*fps;i++)clock.advance(1/fps,()=>count++);
    assert.equal(count,2/STEP);
    clock.advance(20,()=>count++);
    assert.equal(count,2.125/STEP);
  }
});

test('A reverse request requires uninterrupted time at rest. Stale external frames relinquish control',()=>{
  const d=new DriverInput();
  d.setKey('ArrowDown',true);
  for(let i=0;i<300;i++)assert.equal(d.read(1,STEP,0).brake,1);
  for(let i=0;i<100;i++)assert.equal(d.read(0,STEP,0).brake,1);
  d.setKey('ArrowUp',true);
  assert.equal(d.read(0,STEP,0).brake,1);
  d.setKey('ArrowUp',false);
  for(let i=0;i<115;i++)assert.equal(d.read(0,STEP,0).direction,1);
  assert.equal(d.read(0,STEP,0).direction,-1);
  d.clear();
  assert.ok(d.submit({valid:true,direction:1,brake:0,throttle:1,steer:0},1));
  assert.equal(d.read(0,STEP,200).throttle,1);
  assert.equal(d.read(0,STEP,222).throttle,0);
  assert.equal(d.submit({valid:true,direction:1,brake:0,throttle:NaN,steer:1},300),false);
});

test('The 30 s plot keeps short peaks in order, selects real points and evicts old data',()=>{
  const h=createHistory();
  h.sample(NaN,.1);h.sample(1,0);
  assert.equal(h.time,0);
  for(let i=0;i<60;i++)h.sample(0,1);
  // Zero at t=60 is the first point in this bin. The interior values
  // flanking the peaks must not displace either one of them.
  for(const v of [12,340,2551,-15,-520,-35,0])h.sample(v,STEP);
  const samples=[];
  h.visit(h.time,0,(t,v)=>samples.push([t,v]));
  assert.deepEqual(samples.slice(-4).map(([,v])=>v),[0,2551,-520,0]);
  assert.ok(samples.every(([t],i)=>!i||samples[i-1][0]<t));
  assert.equal(h.nearest(h.time,0,60+5*STEP).v,-520);
  assert.equal(h.nearest(h.time,0,60+3*STEP).v,2551);
  assert.equal(h.nearest(h.time,0,8),null);
  for(let i=0;i<31/STEP;i++)h.sample(37,STEP);
  h.visit(h.time,37,(t,v)=>assert.equal(v,37));
  assert.equal(formatWatts(-.01),'0');
  assert.equal(formatWatts(0.56),'+0.6');
  assert.equal(formatWatts(-572.4),'−572');
});

test('Each wheel has its own steering estimate. Airborne contact yields no band',()=>{
  const vehicle=new Vehicle({ground:()=>0,heading:0,obstacles:()=>[]});
  for(let i=0;i<480;i++)vehicle.step({throttle:.8, steer:i>360?.35:0});
  const ranges=estimateEnvelopes(vehicle);
  assert.ok(ranges.every(r=>r.status==='ok'&&r.bands.every(([a,b])=>a<=b&&a>=-vehicle.limit&&b<=vehicle.limit)));
  assert.equal(new Set(ranges.map(r=>r.bands[0][1].toFixed(4))).size,4);
  vehicle.wheels[0].Fz=0;
  assert.deepEqual(estimateEnvelopes(vehicle)[0],{bands:[],status:'unloaded'});
});
