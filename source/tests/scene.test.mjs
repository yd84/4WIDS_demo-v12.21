import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createTerrain } from '../terrain.js';
import { createVehicle } from '../vehicle.js';
import { Vehicle } from '../physics.js';

test('远山、地块交界和坐标重定位后，岩石仍落在实际绘制的三角面上', () => {
  const scene=new T.Scene(),terrain=createTerrain(scene,{domElement:{height:768}});
  const group=scene.children.find(g=>g.isGroup);
  const ray=new T.Raycaster(),point=new T.Vector3(),matrix=new T.Matrix4(),down=new T.Vector3(0,-1,0);
  const patches=()=>group.children.filter(o=>o.isMesh&&o.userData.step);
  terrain.update(0,0);
  const initialCount=patches().length;
  assert.ok(initialCount>0);
  for(const [x,y,ox,oy] of [[0,0,0,0],[-8,9,0,0],[-15,18,0,0],[734.4,-326.6,740,-320]]){
    // Pass through pending frames. A partial set of rings would leave visible gaps.
    for(let i=0;i<100;i++){
      terrain.update(x,y,ox,oy);
      assert.equal(patches().length,initialCount);
    }
    scene.updateMatrixWorld(true);
    const ground=patches();
    let distant=0;
    for(const rock of group.children){
      if(!rock.isInstancedMesh||!rock.instanceColor)continue;
      // All large rocks, plus a sample of small pebbles and partly buried slabs.
      for(let i=0;i<rock.count;i+=rock.castShadow?1:64){
        rock.getMatrixAt(i,matrix);
        point.setFromMatrixPosition(matrix).applyMatrix4(rock.matrixWorld);
        if(Math.hypot(point.x+ox-x,oy-point.z-y)>50)distant++;
        const h=point.y;point.y=100;
        ray.set(point,down);
        const hit=ray.intersectObjects(ground,false)[0];
        assert.ok(hit,'岩石下方缺失地面');
        const gap=h-hit.point.y;
        assert.ok((rock.castShadow?Math.abs(gap):gap)<.0002,'岩石离地高度异常 '+gap+' m');
      }
    }
    assert.ok(distant>0);
  }
});

test('合并材质后四个轮端、线束和电机依然按独立姿态更新', () => {
  const scene=new T.Scene(),model=createVehicle(scene),car=new Vehicle();
  const vector=new T.Vector3(),names=['左前','右前','左后','右后'];
  for(let step=0;step<480;step++){
    car.step({throttle:.8,steer:step<240?.55:-.3});
    if(step%24!==0)continue;
    model.update(car,0,0,.1);
    scene.updateMatrixWorld(true);
    for(const [i,name] of names.entries()){
      const wheel=car.wheels[i],rotor=scene.getObjectByName('滚动转子-'+name);
      const hub=rotor.getWorldPosition(vector);
      assert.ok(Math.hypot(hub.x-wheel.X,hub.y-wheel.hubH,hub.z+wheel.Y)<1e-7);
      assert.equal(rotor.rotation.z,-wheel.angle);
      assert.equal(rotor.parent.rotation.y,wheel.delta);
      assert.equal(scene.getObjectByName('电能流-'+name).userData.power,wheel.busPower);
      const carrier=rotor.parent.parent;
      for(const [kind,offset] of [['动力',[-.023,.279,.165]],['信号',[.023,.301,.151]]]){
        const wire=scene.getObjectByName(kind+'支线-'+name);
        if(i%2)offset[2]*=-1;
        const socket=carrier.localToWorld(vector.fromArray(offset));
        const end=wire.parent.localToWorld(wire.userData.end.clone());
        assert.ok(end.distanceTo(socket)<1e-7);
      }
    }
  }
});
