import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Vehicle,DT} from '../physics.js';
import {createSandField} from '../sand-field.js';
import {CruisePlanner} from '../cruise-planner.js';
import {createRedistributionCue} from '../redistribution.js';
import {createVehicle} from '../vehicle.js';

function start(){
  const car=new Vehicle({grip:createSandField().grip});
  const plan=new CruisePlanner(()=>.4), cue=createRedistributionCue();
  plan.start(car,.4+Math.PI/2,true);
  return {car,cue,advance(){
    const cmd=plan.command(car,DT);
    car.step(cmd,cue.report);
    cue.step(car,cmd,DT);
    return cmd;
  }};
}

function dark(s){
  return !s.amber.some(Boolean)&&!s.boost.some(Boolean)&&!s.chip.chip&&
    s.paths.every(p=>!p.packet&&!p.arrival);
}

test('readout leaves vehicle dynamics and power unchanged and launches once per episode',()=>{
  const {car,cue,advance}=start(),ref=car.fork();
  let on=false;
  const events=[];
  for(let k=0;k<9/DT;k++){
    ref.step(advance());
    const s=cue.sample();
    if(!on&&s.chip.chip>0)events.push(k*DT);
    on=s.chip.chip>0;
    if(k%24===0){
      assert.deepEqual(car.wheels,ref.wheels);
      for(const key of ['X','Y','heading','packPower','u','r','pitch','roll'])assert.equal(car[key],ref[key]);
    }
    if(k===3/DT)assert.ok(dark(s));
  }
  assert.equal(events.length,2);
  assert.ok(events[0]>1.8&&events[0]<1.95&&events[1]>8);
});

test('first split-grip event lights FL contact, sends to all three helpers and preserves the force scale',()=>{
  const {car,cue,advance}=start(),scene=new Scene(),model=createVehicle(scene);
  for(let k=0;k<=2/DT;k++)advance();
  const s=cue.sample();
  assert.ok(s.amber[0]>.9&&s.boost[2]>.85);
  assert.deepEqual(s.paths.map(p=>p.packet>0),[false,true,true,true]);
  model.update({...car,driveCue:s},0,0,1/60);
  assert.equal(cue.transfer,0xe1);
  for(const [j,name] of ['右前','左后','右后'].entries()){
    const arrow=scene.getObjectByName('补偿牵引力-'+name),wheel=car.wheels[j+1];
    assert.ok(arrow.visible&&wheel.motorTorque>wheel.rawRequest+.35);
    assert.equal(arrow.material.uniforms.metres.value,Math.min(1.15,wheel.Fx/90));
    assert.equal(scene.getObjectByName('转向指令-'+name).material.uniforms.drive.value,1);
  }
  for(let k=0;k<.4/DT;k++)advance();
  model.update({...car,driveCue:cue.sample()},0,0,1/60);
  assert.equal(scene.getObjectByName('补偿牵引力-左后').visible,false);
  assert.ok(scene.getObjectByName('补偿牵引力-右后').visible);
  cue.reset();
  assert.ok(dark(cue.sample()));
});

test('release, brake, reverse and equal-torque reference immediately clear a live cue',()=>{
  for(const cmd of [{},{throttle:1,brake:1},{throttle:1,direction:-1},{throttle:1}]){
    const {car,cue,advance}=start();
    for(let k=0;k<=2/DT;k++)advance();
    assert.ok(!dark(cue.sample()));
    if(cmd.throttle&&!cmd.brake&&!cmd.direction)car.equalTorque=true;
    cue.step(car,cmd,DT);
    assert.ok(dark(cue.sample()));
  }
});

test('no split grip or no real reassignment leaves the display idle',()=>{
  const car=new Vehicle(),cue=createRedistributionCue(),cmd={throttle:1};
  for(let k=0;k<4/DT;k++){
    car.step(cmd,cue.report);
    cue.step(car,cmd,DT);
    assert.ok(dark(cue.sample()));
  }
  cue.report.lost[0]=5;
  cue.report.extra[2]=6;
  car.wheels[2].motorTorque=car.wheels[2].rawRequest+6;
  for(let k=0;k<120;k++)cue.step(car,cmd,DT);
  assert.ok(dark(cue.sample()));
});
