import * as T from 'three';
import {A,B,Vehicle} from '../physics.js';
import {scaleAt,planCoordinate} from '../plan-scale.js';
import {createVehicle} from '../vehicle.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
const scene=new T.Scene();
const car=new Vehicle({heading:0,ground:()=>0});
car.suspensionFocus=true;
const kit=createVehicle(scene);
const root=kit.frame.parent;
scene.children.forEach(a=>{a.visible=a===root});
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1120,1120);
renderer.setClearColor(0x000000,0);
const camera=new T.OrthographicCamera(-1.12,1.12,1.12,-1.12,.1,20);
camera.up.set(1,0,0);camera.position.set(0,5,0);camera.lookAt(0,0,0);
const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromScene(new RoomEnvironment(),.05).texture;
scene.environmentIntensity=.55;
const key=new T.DirectionalLight(0xfffcf6,2.1);key.position.set(4,7,-3);scene.add(key);
const rim=new T.DirectionalLight(0xd9efff,1.35);rim.position.set(-4,2,3);scene.add(rim);
renderer.shadowMap.enabled=true;
key.castShadow=true;
key.shadow.mapSize.set(2048,2048);
Object.assign(key.shadow.camera,{left:-1.65,right:1.65,top:1.65,bottom:-1.65,near:.1,far:20});
key.shadow.camera.updateProjectionMatrix();key.shadow.bias=-.00004;key.shadow.normalBias=.001;

// Only the offline orthographic view uses this geometry. Work in chassis
// coordinates so adjoining meshes share identical mounts. Clone shared rods
// before reshaping and apply the inverse transpose to their surface normals.
function sizeFixedParts(){
  root.updateMatrixWorld(true);
  root.traverseVisible(part=>{
    if(!part.isMesh)return;
    const geometry=part.geometry.clone().applyMatrix4(part.matrixWorld);
    const {position,normal}=geometry.attributes;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),z=position.getZ(i);
      position.setX(i,planCoordinate(x,A));
      position.setZ(i,planCoordinate(z,B));
      if(normal){
        const nx=normal.getX(i)/scaleAt(x,A);
        const nz=normal.getZ(i)/scaleAt(z,B);
        const ny=normal.getY(i),n=Math.hypot(nx,ny,nz)||1;
        normal.setXYZ(i,nx/n,ny/n,nz/n);
      }
    }
    part.geometry=geometry.applyMatrix4(part.matrixWorld.clone().invert());
  });
}
// Orthographic sprites share the suspension pivot in the loaded vehicle rig.
// A fixed upright lies over each rotating wheel. No 3D context in the rail.
window.bakePlan=()=>{
 kit.update(car);
 const joints=['左前','右前','左后','右后'].map(n=>root.getObjectByName('转向节-'+n));
 const frame=()=>{
   renderer.render(scene,camera);
   return renderer.domElement.toDataURL();
 };
 const result={};
 joints.forEach(j=>j.visible=false);
 sizeFixedParts();
 result.body=frame();
 const pieces=joints.map(j=>{j.visible=true;scene.attach(j);return j;});
 root.visible=false;
 renderer.setSize(280,280);
 Object.assign(camera,{left:-.28,right:.28,top:.28,bottom:-.28});
 camera.updateProjectionMatrix();
 pieces.slice(0,3).forEach((j,i)=>{
   camera.position.set(j.position.x,5,j.position.z);
   camera.lookAt(j.position.x,0,j.position.z);
   result[['purple','right','left'][i]]=frame();
 });
 return result;
};
