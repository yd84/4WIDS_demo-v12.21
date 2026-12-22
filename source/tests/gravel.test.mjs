import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {Vehicle,DT,MU} from '../physics.js';
import {hardGrip,createSandField} from '../sand-field.js';
import {gravelCover,roadRelief} from '../gravel.js';
import {createTractionReference} from '../traction-reference.js';
import {rockGeometryLevels} from '../minerals.js';
import {vertexHeight,GRID} from '../world.js';
import {bedHeight} from '../bed.js';

test('碎石覆盖控制硬地轮端附着与实际网格微起伏，沙层覆盖后自然过渡',()=>{
  const sand=createSandField();
  let min=MU,max=0;
  for(let n=-100;n<=100;n++){
    const X=n*GRID,Y=(n%5)*GRID;
    const w=sand.coverage(X,Y),g=gravelCover(X,Y);
    const mu=hardGrip(X,Y);
    assert.ok(mu>=1.04 && mu<=1.2);
    assert.ok(Math.abs(mu-(MU-.16*g))<1e-12);
    assert.ok(Math.abs(roadRelief(X,Y))<=.015);
    if(w===0){
      min=Math.min(min,mu);max=Math.max(max,mu);
      assert.equal(sand.grip(X,Y),mu);
      assert.ok(Math.abs(vertexHeight(X,Y)-bedHeight(X,Y)-roadRelief(X,Y))<1e-10);
    }
  }
  assert.ok(max-min>.1);
});

test('固定硬地油门和附着分布，加入微起伏后悬架、轮载和纵向力独立响应，不触发松沙对照',()=>{
  const base={heading:0,grip:hardGrip,obstacles:()=>[]};
  const rough=new Vehicle({...base,ground:roadRelief}),flat=new Vehicle({...base,ground:()=>0});
  const comparison=createTractionReference(),cmd={throttle:.63};
  let travel=0,load=0,force=0;
  for(let k=0;k<3/DT;k++){
    comparison.step(rough,cmd);
    assert.equal(comparison.active,false);
    rough.step(cmd);flat.step(cmd);
    for(let i=0;i<4;i++){
      const w=rough.wheels[i],t=flat.wheels[i];
      travel=Math.max(travel,Math.abs(w.travel-t.travel));
      load=Math.max(load,Math.abs(w.Fz-t.Fz));
      force=Math.max(force,Math.abs(w.Fx-t.Fx));
      assert.ok(Math.hypot(w.Fx,w.Fy)<=w.mu*w.Fz+1e-7);
    }
  }
  assert.ok(travel>.001 && load>2 && force>.5);
  assert.notEqual(rough.drawWh,flat.drawWh);
});

test('岩石的三个精度级别共享基准面和有效纹理坐标',()=>{
  const levels=rockGeometryLevels(readFileSync(new URL('../assets/boulder.bin',import.meta.url)));
  assert.deepEqual(levels.map(geo=>geo.index.count/3),[9500,1650,190]);
  for(const geo of levels){
    const {position,normal,uv}=geo.attributes;
    assert.equal(position.count,normal.count);
    assert.equal(position.count,uv.count);
    assert.ok(geo.index.array.every(i=>i<position.count));
    assert.ok(uv.array.every(Number.isFinite));
    geo.computeBoundingBox();
    assert.ok(geo.boundingBox.min.y<0&&geo.boundingBox.max.y>.6);
    geo.dispose();
  }
});
