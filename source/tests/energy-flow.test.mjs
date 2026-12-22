import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Vehicle} from '../physics.js';
import {createVehicle} from '../vehicle.js';

const names=['左前','右前','左后','右后'];
function example(){
  const car=new Vehicle(),scene=new Scene(),model=createVehicle(scene);
  const flows=names.map(n=>scene.getObjectByName('电能流-'+n));
  function draw(powers,dt=.05){
    const wheels=car.wheels.map((wheel,i)=>({...wheel,busPower:powers[i]}));
    model.update({...car,wheels},0,0,dt);
  }
  return {car,scene,flows,draw};
}

test('四支电能流独立换向，亮纹速度随功率变化，静置与减少动态效果时不走动',()=>{
  const {flows,draw}=example();
  const phase=()=>flows.map(f=>f.userData.phase);
  const base=phase();
  draw([0,-1,2,0]);
  assert.ok(flows.every(f=>!f.visible));
  assert.deepEqual(phase(),base);
  const powers=[250,30,-30,-250];
  draw(powers);
  const next=phase();
  const travel=next.map((p,i)=>p-base[i]);
  assert.ok(travel[0]>travel[1] && travel[1]>0);
  assert.ok(travel[3]<travel[2] && travel[2]<0);
  assert.ok(Math.abs(travel[0]+travel[3])<1e-10);
  for(const [i,f] of flows.entries()){
    assert.equal(f.material.uniforms.direction.value,Math.sign(powers[i]));
    assert.equal(f.material.uniforms.phase.value,next[i]);
    assert.equal(f.material.uniforms.visibility.value,1);
  }
  draw(powers,0);
  assert.deepEqual(phase(),next);
  draw(powers.map(x=>-x));
  for(const [i,p] of phase().entries())assert.ok(Math.abs(p-base[i])<1e-10);
  draw([3,6,9,12]);
  const levels=flows.map(f=>f.material.uniforms.visibility.value);
  assert.ok(levels.every((x,i)=>x>0 && x<=1 && (!i || x>levels[i-1])));
});

test('光带从电池一直连到活动接头，支柱运动时两段线束的弧长保持连续',()=>{
  const {car,scene,flows,draw}=example();
  const p=new Vector3(),c=new Vector3(),prev=new Vector3();
  for(let k=0;k<500;k++){
    car.step({throttle:k<360?.9:0,brake:k<360?0:1,steer:k<180?.7:-.45});
    if(k%25)continue;
    draw([200,-150,110,-50]);
    for(const [i,f] of flows.entries()){
      assert.ok(f.isMesh && f.geometry.index);
      const {position,run}=f.geometry.attributes;
      const joint=scene.getObjectByName('动力支线-'+names[i]).userData;
      let sides=1;
      while(run.getX(sides)===0)sides++;
      let length=0,gap=Infinity;
      for(let j=0;j<position.count;j+=sides){
        c.set(0,0,0);
        for(let n=0;n<sides;n++)c.add(p.fromBufferAttribute(position,j+n));
        c.multiplyScalar(1/sides);
        if(j){
          const segment=prev.distanceTo(c);
          assert.ok(segment>0 && segment<.04);
          length+=segment;
        }
        assert.ok(Math.abs(run.getX(j)-length)<1e-6);
        gap=Math.min(gap,c.distanceTo(joint.start));
        prev.copy(c);
      }
      assert.ok(gap<1e-6 && c.distanceTo(joint.end)<1e-6);
      assert.ok(Math.abs(f.material.uniforms.lengthM.value-length)<1e-6);
    }
  }
});

test('四个虚线箭头按动力线弧长等距排列，与白色虚线同步移动和换向',()=>{
  const {car,flows,draw}=example();
  const centre=new Vector3(),point=new Vector3(),head=new Vector3(),axis=new Vector3();
  for(let step=0;step<360;step++){
    car.step({throttle:.65,steer:step<180?.58:-.46,brake:0});
    if(step%12!==0)continue;
    const sign=step<180?1:-1;
    draw([310*sign,122*sign,-290*sign,-99*sign],.05);
    for(const f of flows){
      const {run,position}=f.geometry.attributes;
      const arrows=f.children[0],marks=arrows.geometry.attributes;
      const uniforms=f.material.uniforms;
      assert.equal(arrows.material.uniforms.direction,uniforms.direction);
      assert.equal(arrows.material.uniforms.visibility,uniforms.visibility);
      assert.equal(marks.position.count,4*4);
      let sides=1;
      while(run.getX(sides)===0)sides++;
      function readRing(r,out){
        out.set(0,0,0);
        for(let n=0;n<sides;n++)out.add(point.fromBufferAttribute(position,r+n));
        return out.multiplyScalar(1/sides);
      }
      for(let j=0;j<4;j++){
        const len=uniforms.lengthM.value;
        const distance=len*((uniforms.phase.value+j/4)%1);
        let k=sides;
        while(k+sides<run.count && run.getX(k)<distance)k+=sides;
        const lo=run.getX(k-sides);
        readRing(k-sides,centre).lerp(readRing(k,new Vector3()),(distance-lo)/(run.getX(k)-lo));
        head.fromBufferAttribute(marks.position,4*j);
        axis.fromBufferAttribute(marks.axis,4*j);
        assert.ok(head.distanceTo(centre)<1e-6);
        assert.ok(Math.abs(axis.length()-1)<1e-6);
        assert.ok(marks.edge.getX(4*j)>=0 && marks.edge.getX(4*j)<=1);
      }
    }
  }
});

test('悬架特写隐藏正反向能量流和两类信号，退出时按当前轮端状态恢复',()=>{
  const scene=new Scene(),model=createVehicle(scene),car=new Vehicle();
  const find=name=>scene.getObjectByName(name);
  const packet={chip:1,contraction:.5,packet:1,progress:.5,arrival:.5};
  const state={...car,steeringCue:packet};
  function render(focus,powers){
    state.suspensionFocus=focus;
    state.wheels.forEach((w,i)=>w.busPower=powers[i]);
    model.update(state,0,0,1/60);
    assert.equal(find('ECU-转向下发').visible,!focus);
    names.forEach((name,i)=>{
      const energy=find('电能流-'+name);
      assert.equal(energy.userData.power,powers[i]);
      assert.equal(energy.visible,!focus&&Math.abs(powers[i])>2);
      if(energy.visible)assert.equal(energy.material.uniforms.direction.value,Math.sign(powers[i]));
      assert.equal(find('转向指令-'+name).visible,!focus);
      assert.ok(find('动力支线-'+name).visible&&find('信号支线-'+name).visible);
    });
  }
  render(false,[100,0,80,-200]);
  render(true,[180,-50,105,-200]);
  const drive={...packet,drive:true};
  state.driveCue={chip:drive,paths:names.map(()=>drive),amber:[0,0,0,0],boost:[0,0,0,0]};
  render(true,[-220,110,0,160]);
  render(false,[-210,105,0,152]);
  assert.equal(find('转向指令-左前').material.uniforms.drive.value,1);
});

test('松沙特写仅隐藏供电与回收光效，保留 ECU 补偿信号，复位时采用最新功率方向',()=>{
  const {car,flows,draw}=example();
  const modelScene=new Scene(),model=createVehicle(modelScene);
  const find=n=>modelScene.getObjectByName(n);
  const packet={chip:1,contraction:.5,packet:1,progress:.5,arrival:.5,drive:true,story:true};
  const driveCue={chip:packet,paths:names.map(()=>packet),amber:[1,0,0,0],boost:[0,0,1,0]};
  function frame(powers,focus,cue){
    draw(powers);
    const wheels=car.wheels.map((w,i)=>({...w,busPower:powers[i]}));
    model.update({...car,wheels,tractionFocus:focus,driveCue:cue},0,0,.05);
    for(const [i,name] of names.entries()){
      const flow=find('电能流-'+name);
      assert.equal(flow.userData.power,powers[i]);
      assert.equal(flow.userData.phase,flows[i].userData.phase);
      assert.equal(flow.visible,!focus&&Math.abs(powers[i])>2);
      assert.equal(find('转向指令-'+name).visible,!!cue);
      assert.ok(find('动力支线-'+name).visible);
      if(flow.visible)assert.equal(flow.material.uniforms.direction.value,Math.sign(powers[i]));
    }
    assert.equal(find('ECU-转向下发').visible,!!cue);
  }
  frame([200,160,-85,-142],false,null);
  frame([200,160,-85,-142],true,driveCue);
  frame([-60,90,175,-92],true,driveCue);
  frame([-190,0,120,1],true,null);
  frame([-190,0,120,1],false,null);
});
