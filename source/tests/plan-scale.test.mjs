import test from 'node:test';
import assert from 'node:assert/strict';
import {A,B,R,MAX_STEER} from '../physics.js';
import {centreScale,cornerScale,planCoordinate,scaleAt} from '../plan-scale.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('the plan shrinks the centre without shifting any pivot or splitting a link',()=>{
  assert.ok(centreScale<1&&centreScale>0&&cornerScale>1);
  for(const pivot of [A,B]){
    for(const sign of [-1,1]){
      const x=sign*pivot,mid=x/2;
      near(planCoordinate(x,pivot),x);
      near(planCoordinate(mid,pivot),x+(mid-x)*cornerScale);
      near(planCoordinate(mid/2,pivot),mid/2*centreScale);
      for(const p of [mid/2,mid*1.5,x]){
        near(planCoordinate(p+.01,pivot)-planCoordinate(p,pivot),.01*scaleAt(p,pivot));
      }
    }
  }
});

test('all four wheel carriers share the projected tyre scale throughout steering',()=>{
  for(const x of [-A,A])for(const z of [-B,B]){
    for(let step=-70;step<=70;step++){
      const angle=step*MAX_STEER/70;
      const dx=R*Math.cos(angle), dz=R*Math.sin(angle);
      near(planCoordinate(x+dx,A)-x,dx*cornerScale);
      near(planCoordinate(z+dz,B)-z,dz*cornerScale);
    }
  }
});
