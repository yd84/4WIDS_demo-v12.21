import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Vehicle} from '../physics.js';
import {forkPassive,createPassiveReference} from '../passive-reference.js';
import {createDeckGeometry,deckAnchor} from '../deck-overlay.js';
import {createVehicle} from '../vehicle.js';
import {createSuspensionShot} from '../suspension-shot.js';

const flat=()=>new Vehicle({ground:()=>0,obstacles:()=>[],heading:0});
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10,x+' != '+y);

test('被动分支保留初态，不残留主动推力，也不回写主车',()=>{
  const car=flat(),alone=flat(),pass=createPassiveReference();
  const run=cmd=>{car.step(cmd);alone.step(cmd);};
  for(let i=0;i<440;i++)run({throttle:1});
  assert.ok(car.wheels.some(w=>Math.abs(w.actuatorForce)>1));
  const other=forkPassive(car);
  assert.notEqual(other.suspension,car.suspension);
  for(const k of ['tick','X','Y','heading','speed','z','heaveRate','roll','rollRate','pitch','pitchRate'])near(other[k],car[k]);
  for(const [i,w] of other.wheels.entries()){
    assert.notEqual(w.contact,car.wheels[i].contact);
    for(const k of ['omega','travel','travelRate','hubH','hubVz','Fz','delta'])near(w[k],car.wheels[i][k]);
  }
  pass.start(car);
  for(let i=0;i<720;i++){
    const cmd=Object.freeze({throttle:.65,steer:.7});
    const old=other.roll;
    run(cmd);other.step(cmd);pass.step(cmd);
    assert.ok(other.wheels.every(w=>w.actuatorForce===0&&w.axialForce===0&&w.suspensionPower===0));
    near(pass.sample(.2).roll,old*.8+other.roll*.2);
    near(pass.sample(1).pitch,other.pitch);
    assert.equal(other.tick,car.tick);
  }
  assert.ok(car.roll<0 && other.roll>0);
  assert.deepEqual(car.wheels,alone.wheels);
  assert.deepEqual(car.suspension,alone.suspension);
  for(const k of ['packPower','drawWh','recoveredWh','X','Y','z','heading','pitch','roll'])near(car[k],alone[k]);
  pass.reset();assert.equal(pass.sample(1),null);
  pass.start(car);near(pass.sample(.5).roll,car.roll);
});

test('相同姿态时轮廓重合，不会人为放大差异；转弯时保留姿态与实际支点尺寸',()=>{
  const scene=new Scene(),model=createVehicle(scene),car=new Vehicle(),geometry=createDeckGeometry(model);
  const centre=points=>points.reduce((sum,p)=>sum.add(p),new Vector3()).multiplyScalar(.25);
  for(let k=0;k<430;k++)car.step({throttle:1,steer:.5});
  for(const [ox,oy] of [[0,0],[360,-120]]){
    model.update(car,ox,oy,.016);scene.updateMatrixWorld(true);
    const same=geometry(car);
    same.active.forEach((p,i)=>near(p.distanceTo(same.passive[i]),0));
    const {active,passive}=geometry({roll:0,pitch:0});
    near(centre(active).distanceTo(centre(passive)),0);
    for(let i=0;i<4;i++){
      near(passive[i].y,passive[0].y);
      near(active[i].distanceTo(active[(i+1)%4]),passive[i].distanceTo(passive[(i+1)%4]));
    }
    assert.ok(active.some((p,i)=>p.distanceTo(passive[i])>.01));
  }
});

test('同一轮特写只分支一次，重复事件及冷却期间无新分支',()=>{
  const shot=createSuspensionShot(),e={entered:true,active:true};
  assert.ok(shot.observe(e,0,true));
  assert.ok(!shot.observe(e,.5));
  shot.frame(5);
  assert.ok(!shot.observe(e,6));
  assert.equal(shot.frame(7),0);
  assert.equal(shot.status(7).phase,'cooldown');
  assert.ok(!shot.observe(e,16));
  assert.ok(shot.observe(e,17));
});

test('悬架轮廓重合、转动及缩放时，左右引线分开且端点落在轮廓上',()=>{
  for(const scale of [.7,1,1.4,2.5]){
    for(let i=0;i<360;i++){
      const a=i*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
      const points=[[-80,-35],[80,-35],[80,35],[-80,35]].map(([u,v])=>({
        x:510+scale*(u*c-v*s),y:450+scale*.35*(u*s+v*c)
      }));
      const left=deckAnchor(points,-1),right=deckAnchor(points,1);
      assert.ok(left.x<right.x);
      for(const anchor of [left,right]){
        assert.ok(points.some((p,k)=>{
          const q=points[(k+1)%4];
          return Math.abs((anchor.x-p.x)*(q.y-p.y)-(anchor.y-p.y)*(q.x-p.x))<1e-7&&
            (anchor.x-p.x)*(anchor.x-q.x)+(anchor.y-p.y)*(anchor.y-q.y)<1e-7;
        }));
      }
    }
  }
});
