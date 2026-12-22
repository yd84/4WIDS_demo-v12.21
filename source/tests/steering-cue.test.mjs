import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {DT,Vehicle} from '../physics.js';
import {createSteeringCue} from '../steering-cue.js';
import {createVehicle} from '../vehicle.js';

const deg=Math.PI/180;
function fixture() {
  const wheels=Array.from({length:4},()=>({target:0}));
  const observer=createSteeringCue(wheels);
  const step=(n)=>{for(let i=0;i<n;i++)observer.step(DT);return observer.sample();};
  return {wheels,observer,step};
}
function quiet(cue) {
  assert.equal(cue.chip+cue.packet+cue.arrival,0);
}

test('仅在目标变化时提示，任一轮都能触发同一组信号',()=>{
  for (let i=0;i<4;i++) {
    const {wheels,step}=fixture();
    for(let j=0;j<600;j++){
      wheels[i].delta=j*.001;
      wheels[i].target=.23*deg*Math.sin(j*.08);
      quiet(step(1));
    }
    wheels[i].target=-3*deg;
    const chip=step(25);
    assert.ok(chip.chip>.95 && chip.packet===0 && chip.arrival===0);
    const packet=step(72);
    assert.ok(packet.packet>.99 && packet.progress>.42 && packet.progress<.53);
    const arrival=step(80);
    assert.ok(arrival.chip===0 && arrival.progress===1 && arrival.arrival>.95);
    for(let i=0;i<600;i++)quiet(step(i?1:60));
  }
});

test('连续转动只亮一次，冷却期内不排队，重置时立即熄灭',()=>{
  const {wheels,observer,step}=fixture();
  for(let j=0;j<600;j++) {
    wheels[0].target=j*.10*deg;
    if(j>270)quiet(step(1));else step(1);
  }
  wheels[0].target=48*deg;
  assert.ok(step(25).chip>.95);
  wheels[0].target=60*deg;
  step(240);
  for(let j=0;j<500;j++)quiet(step(1));
  wheels[0].target=52*deg;
  assert.ok(step(96).packet>.99);
  observer.reset();
  quiet(observer.sample());
  for(let j=0;j<500;j++)quiet(step(1));
});

test('转向信号始终沿线束从 ECU 到四轮接头，不改变电能流和仿真',()=>{
  const car=new Vehicle(),control=new Vehicle(),scene=new Scene(),model=createVehicle(scene);
  const observer=createSteeringCue(car.wheels);
  const corners=['左前','右前','左后','右后'];
  let previous=0,arrivals=0;
  for(let k=0;k<300;k++){
    const command={throttle:.74,steer:.64};
    car.step(command);control.step(command);
    observer.step(DT);
    const cue=observer.sample();
    if(k%5)continue;
    model.update({...car,steeringCue:cue},20,-20,5*DT);
    assert.equal(scene.getObjectByName('ECU-转向下发').visible,cue.chip>0);
    for(const [i,corner] of corners.entries()) {
      const signal=scene.getObjectByName('转向指令-'+corner);
      assert.equal(signal.visible,!!(cue.packet||cue.arrival));
      assert.equal(scene.getObjectByName('电能流-'+corner).userData.power,car.wheels[i].busPower);
      if(!signal.visible)continue;
      assert.ok(signal.userData.progress>=previous);
      assert.equal(signal.userData.progress,cue.progress);
      if(cue.progress===1) {
        const pos=signal.geometry.getAttribute('position');
        const head=new Vector3().fromBufferAttribute(pos,pos.count-1);
        const socket=scene.getObjectByName('信号支线-'+corner).userData.end;
        assert.ok(head.distanceTo(socket)<1e-6);
        arrivals++;
      }
    }
    previous=cue.progress;
  }
  assert.ok(arrivals>=4);
  assert.deepEqual(car.wheels,control.wheels);
  assert.equal(car.packPower,control.packPower);
});
