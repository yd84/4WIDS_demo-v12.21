import test from 'node:test';
import assert from 'node:assert/strict';
import {placeTrailLabel,projectRibbon} from '../trail-labels.js';
import {PerspectiveCamera,BufferGeometry,Float32BufferAttribute} from 'three';

test('coincident paths keep their true centreline and separate their tags through a full camera orbit',()=>{
  for(let i=0;i<360;i++){
    const dx=Math.cos(i*Math.PI/180),dy=Math.sin(i*Math.PI/180);
    const samples=[0,40,80,120,160,200,240].map(s=>({x:500+dx*s,y:450+dy*s,s}));
    const a=placeTrailLabel(samples,7,0,1,1000,900,[]);
    const b=placeTrailLabel(samples,7,1,-1,1000,900,[]);
    assert.ok(a&&b);
    assert.ok(Math.abs(a.x-b.x)>a.hw+b.hw||Math.abs(a.y-b.y)>a.hh+b.hh);
    for(const tag of [a,b]){
      assert.ok(Math.abs((tag.ax-500)*dy-(tag.ay-450)*dx)<1e-6);
      assert.ok(tag.x-tag.hw>0&&tag.x+tag.hw<1000);
    }
  }
});

test('labels clear the HUD and hide when no room remains',()=>{
  const samples=[0,60,120,180,240].map(s=>({x:300+s,y:620,s}));
  const p=placeTrailLabel(samples,5,0,1,1000,900,[{l:455,r:615,t:538,b:610}]);
  assert.ok(p.x+p.hw<=455&&p.ay===620);
  assert.equal(placeTrailLabel(samples,5,0,1,1000,900,[{l:0,r:1000,t:0,b:900}]),null);
  assert.equal(placeTrailLabel(samples,1,0,1,1000,900,[]),null);
});

test('projection uses the offset lens, both ribbon edges and no stale vertices',()=>{
  const camera=new PerspectiveCamera(37,1,.065,1500);
  camera.setViewOffset(1000,900,0,-45,1244,900);
  camera.updateMatrixWorld();
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute([1,.1,-6,1,-.1,-6,0,.1,-6,0,-.1,-6,9,9,9],3));
  geometry.setAttribute('uv',new Float32BufferAttribute([0,0,0,0,0,1,0,1],2));
  geometry.setDrawRange(0,6);
  const points=[];
  const mesh={geometry,visible:true};
  assert.equal(projectRibbon(mesh,camera,1244,900,1000,points),2);
  assert.ok(Math.abs(points[0].x-500)<.001&&Math.abs(points[0].y-495)<.001);
  camera.setViewOffset(1000,900,-356,-45,1600,900);
  assert.equal(projectRibbon(mesh,camera,1600,900,1000,points),2);
  assert.ok(Math.abs(points[0].x-500)<.001&&Math.abs(points[0].y-495)<.001);
  mesh.visible=false;
  assert.equal(projectRibbon(mesh,camera,1600,900,1000,points),0);
});
