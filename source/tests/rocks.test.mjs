import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Matrix4,Vector3} from 'three';
import {A,B,R,Vehicle,DT} from '../physics.js';
import {createTerrain} from '../terrain.js';
import {contactHull,fragmentsNear,samplePebbles} from '../pebble-contact.js';
import {rocksNear,START_HEADING} from '../world.js';
import {createSandField} from '../sand-field.js';
import {clearance,rockGap} from '../rock-contact.js';
import {CruisePlanner} from '../cruise-planner.js';
import {SandEncounters} from '../sand-encounters.js';

const flat=()=>0;
const fragment=(X,Y)=>({id:'fixture',X,Y,rx:.11,ry:.076,rz:.07,heading:0,variant:1,offset:0,tilt:false});
const close=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
test('rendered pebble facets and contact samples agree, including slopes, chips and partly buried slabs',()=>{
  const scene=new Scene(),terrain=createTerrain(scene,{domElement:{height:720}});
  const transform=new Matrix4(),vector=new Vector3(),types=new Set();
  for(const [X,Y] of [[0,0],[-2,10],[-10,9],[-28,14],[371.6,-711.1]]){
    for(let n=0;n<100;n++)terrain.update(X,Y,X,Y);
    const meshes=scene.children.find(g=>g.isGroup).children.filter(m=>m.isInstancedMesh&&m.instanceColor&&!m.castShadow);
    const index=new Map();
    const key=(x,y)=>x.toFixed(3)+','+y.toFixed(3);
    for(const m of meshes)for(let i=0;i<m.count;i++){
      m.getMatrixAt(i,transform);
      index.set(key(transform.elements[12],-transform.elements[14]),[m,i]);
    }
    for(const p of fragmentsNear(X,Y,4)){
      const pair=index.get(key(Math.fround(p.X),Math.fround(p.Y)));
      assert.ok(pair,'missing visible stone '+p.id);
      const [mesh,i]=pair;
      mesh.getMatrixAt(i,transform);
      const coords=mesh.geometry.attributes.position;
      const points=contactHull(p);
      for(let j=0;j<coords.count;j+=5){
        vector.fromBufferAttribute(coords,j).applyMatrix4(transform);
        let error=Infinity;
        for(let k=0;k<points.length;k+=3)error=Math.min(error,
          (points[k]-vector.x)**2+(points[k+1]+vector.z)**2+(points[k+2]-vector.y)**2);
        assert.ok(error<1e-8,p.id+' vertex mismatch '+Math.sqrt(error));
      }
      types.add(p.kind);
    }
  }
  assert.deepEqual([...types].sort(),['apron','chip','slab','stone']);
});

test('wheel contacts a finite stone before its centre, clears its flank, and rolls down the opposite side',()=>{
  const p=fragment(0,0);
  function sample(X,Y,delta=0,near=[p]){
    const w={X,Y,delta,h:0};
    samplePebbles(w,0,R,near,flat);
    return w;
  }
  const left=sample(-.17,0),peak=sample(0,0),right=sample(.17,0);
  assert.ok(left.stoneRise>0&&left.stoneSlopeX>0&&right.stoneSlopeX<0);
  assert.ok(peak.h>.07&&peak.h>left.h&&peak.h>right.h);
  assert.equal(sample(0,.19).h,0);
  assert.ok(sample(0,.19,Math.PI/2).h>0);
  assert.equal(sample(0,0,0,[p,p]).h,peak.h);
  assert.equal(sample(.41,0).stoneId,null);
});

test('rolling over a left-side stone changes real loads, wheel travel, tyre forces, power and trajectory',()=>{
  const p=fragment(2,B),base={ground:flat,heading:0,obstacles:()=>[]};
  const car=new Vehicle({...base,pebbles:()=>[p]}),plain=new Vehicle(base);
  const first=Array(4).fill(-1);
  let load=0,travel=0,force=0,deficit=0,air=0,copy;
  for(let i=0;i<3/DT;i++){
    const cmd={throttle:.62};
    if(i===335)copy=car.fork();
    car.step(cmd);plain.step(cmd);
    if(copy){copy.step(cmd);assert.equal(copy.X,car.X);assert.equal(copy.packPower,car.packPower);}
    for(let k=0;k<4;k++){
      const w=car.wheels[k],t=plain.wheels[k];
      if(w.stoneId&&first[k]<0)first[k]=i;
      assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-7);
      load=Math.max(load,w.Fz);
      travel=Math.max(travel,w.travel-t.travel);
      force=Math.max(force,Math.abs(w.Fx-t.Fx));
      if(!w.Fz)air++;
    }
    deficit=Math.max(deficit,plain.u-car.u);
  }
  assert.ok(first[0]>0&&first[2]>first[0]&&first[1]===-1&&first[3]===-1);
  assert.ok(load>400&&travel>.035&&force>5&&air>0&&deficit>.05);
  assert.ok(car.X>2+A&&car.X<plain.X&&car.collisionCount===0);
  assert.notEqual(car.drawWh,plain.drawWh);
  assert.ok(car.wheels.every(w=>!w.stoneRise));
});

const front=START_HEADING-.48;
test('after idle, take up the rebound gap, load the nose, pause, reverse and rejoin without hitting again',()=>{
  const v=new Vehicle({grip:createSandField().grip}),p=new CruisePlanner(()=>.4);
  for(let i=0;i<852;i++)v.step({throttle:1,steer:i<216?-1:0});
  for(let i=0;i<2400;i++)v.step({});
  const hits=v.collisionCount,x=v.X,y=v.Y;
  assert.ok(hits>0&&v.speed<.01);
  p.start(v,front,true);
  assert.ok(p.blocked);
  let reverse=false,depart=false,probeTime=0,pause=0,push=0,peak=0,atReverse=0;
  const initialTravel=v.wheels[0].travel;
  let travel=0;
  for(let i=0;i<12/DT;i++){
    const oldX=v.X,oldY=v.Y,h=v.heading,cmd=p.command(v,DT);
    assert.equal(v.X,oldX);assert.equal(v.Y,oldY);assert.equal(v.heading,h);
    if(p.escape?.phase==='probe'){
      assert.ok(!reverse&&cmd.direction===1&&!cmd.brake&&cmd.throttle<=.5&&v.speed<.2);
      assert.deepEqual(p.guidePoints(v),[]);
      probeTime+=DT;
      peak=Math.max(peak,cmd.throttle);
      travel=Math.max(travel,Math.abs(v.wheels[0].travel-initialTravel));
      if(v.collisionCount>hits&&Math.abs(v.u)<.02&&v.wheels.every(w=>w.motorTorque>0))push+=DT;
    }else if(!reverse&&probeTime&&cmd.throttle===0&&v.speed<.01&&Math.abs(v.drive)<.02)pause+=DT;
    if(cmd.direction<0&&cmd.throttle>0){
      if(!reverse){
        assert.ok(probeTime>1&&peak>.35&&push>.45&&pause>.4&&travel>.01);
        assert.ok(Math.hypot(v.X-x,v.Y-y)>.08&&Math.hypot(v.X-x,v.Y-y)<.12);
        atReverse=v.collisionCount;
      }
      reverse=true;
      const [a]=p.guidePoints(v);
      assert.ok(a&&(a.X-v.X)*Math.cos(h)+(a.Y-v.Y)*Math.sin(h)<-1);
    }
    v.step(cmd);
    if(reverse&&v.u>.5&&!p.escape)depart=true;
    assert.ok(Math.hypot(v.X-oldX,v.Y-oldY)<.04);
    assert.ok(Math.cos(v.heading-front)>0);
  }
  assert.ok(reverse&&depart&&Math.hypot(v.X-x,v.Y-y)>7);
  assert.ok(atReverse>hits);
  assert.equal(v.collisionCount,atReverse);
  assert.ok(p.points.length>10);
});

function facingRock(gap){
  const rocks=[{X:2.01+gap,Y:0,rx:1,ry:1,heading:0}];
  const v=new Vehicle({heading:0,ground:flat,obstacles:()=>rocks}),p=new CruisePlanner(()=>.4);
  p.start(v,0);
  return {rocks,v,p};
}

test('a flush contact loads up without animation offsets, once even if retreat needs multiple adjustments',()=>{
  const {v,p}=facingRock(0);
  let attempts=0,previous='',loaded=0,retreat=false;
  for(let i=0;i<10/DT;i++){
    const cmd=p.command(v,DT),phase=p.escape?.phase;
    if(phase==='probe'){
      if(previous!==phase)attempts++;
      assert.ok(!retreat&&Math.abs(v.X)<.001);
      if(v.packPower>5&&v.wheels.every(w=>w.Fx>5&&w.motorTorque>0))loaded+=DT;
    }
    if(cmd.direction<0)retreat=true;
    previous=phase;v.step(cmd);
  }
  assert.ok(retreat&&loaded>.5&&!p.escape&&v.u>.5);
  assert.equal(attempts,1);
});

test('if the forward path opens during the attempt, no previously planned reverse is played',()=>{
  const {rocks,v,p}=facingRock(.04);
  let cleared=false;
  for(let i=0;i<4/DT;i++){
    const cmd=p.command(v,DT);
    assert.equal(cmd.direction,1);
    if(!cleared&&p.escape?.phase==='probe'&&v.collisionCount>0){
      rocks.length=0;
      cleared=true;
    }
    v.step(cmd);
  }
  assert.ok(cleared&&!p.escape&&v.X>2&&v.u>.5);
});

test('a stopped vehicle with a clear road or a distant obstacle does not push into it',()=>{
  for(const gap of [.45,30]){
    const {v,p}=facingRock(gap);
    for(let i=0;i<1/DT;i++){
      const cmd=p.command(v,DT);
      assert.notEqual(p.escape?.phase,'probe');
      v.step(cmd);
    }
    assert.ok(gap>1?v.u>.5:v.u<0);
    assert.equal(v.collisionCount,0);
  }
});

test('side clearance can require parallel diagonal steering, which resets at takeover',()=>{
  const b=rocksNear(0,0,42)[7],h=front+48*Math.PI/180,c=Math.cos(h),s=Math.sin(h);
  let d=0;
  const pose=()=>({X:b.X-c*d+s*.93,Y:b.Y-s*d-c*.93,heading:h});
  while(rockGap(pose().X,pose().Y,c,s,b)<0)d+=.01;
  const field=createSandField(),v=new Vehicle({...pose(),grip:field.grip});
  const planner=new CruisePlanner(()=>.4,new SandEncounters(field,()=>true,()=>.4));
  for(let i=0;i<360;i++)v.step({});
  const x=v.X,y=v.Y;
  planner.start(v,front,true);
  let crab=false;
  for(let i=0;i<12/DT;i++){
    const cmd=planner.command(v,DT);
    if(!crab&&cmd.crab&&cmd.throttle>0){
      assert.ok(v.wheels.every(w=>Math.abs(w.delta-cmd.crab)<.05));
      const fresh=new CruisePlanner(()=>.4);
      fresh.commandValue.crab=cmd.crab;fresh.commandValue.direction=-1;
      fresh.start(new Vehicle(),front);
      assert.equal(fresh.commandValue.crab,0);
      assert.equal(fresh.commandValue.direction,1);
      crab=true;
    }
    v.step(cmd);
    assert.ok(Math.cos(v.heading-front)>0);
  }
  assert.ok(crab&&!planner.escape&&Math.hypot(v.X-x,v.Y-y)>6);
});

test('a completely enclosed car holds its brakes instead of blindly reversing through the rear barrier',()=>{
  const obstacles=()=>[0,Math.PI,Math.PI/2,-Math.PI/2].map((a,i)=>({
    X:Math.cos(a)*(i<2?2.02:1.78),Y:Math.sin(a)*(i<2?2.02:1.78),heading:0,rx:1,ry:1
  }));
  const v=new Vehicle({heading:0,ground:flat,obstacles}),p=new CruisePlanner(()=>.4);
  assert.ok(clearance(0,0,0,obstacles())>0);
  p.start(v,0);
  for(let i=0;i<4/DT;i++){
    const cmd=p.command(v,DT);
    assert.equal(cmd.throttle,0);
    v.step(cmd);
  }
  close(v.X,0);close(v.Y,0);assert.equal(v.collisionCount,0);
});
