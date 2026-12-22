import {compact} from './quality.js';
// Vehicle-local coordinates are +X forward, +Y up, +Z to the right.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export { T };
export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
function finish(color,metalness,roughness) {
  return new T.MeshStandardMaterial({color,metalness,roughness});
}
export const mat={
  shell:finish('#aebcbe',.54,.40), ceramic:finish('#dce4e6',.24,.36),
  titanium:finish('#8d9fa6',.69,.32), edge:finish('#d8e1e5',.80,.28),
  graphite:finish('#3d4a50',.51,.41), inset:finish('#203035',.20,.54),
  teal:finish('#19676b',.46,.37), signal:finish('#0babc2',.16,.40),
  power:finish('#e9761b',.14,.44), copper:finish('#b8794b',.73,.29),
  pcb:finish('#235550',.29,.44), glass:finish('#163a44',.70,.16),
  rubber:finish('#272b30',.015,.89), tread:finish('#353940',.02,.82)
};
export function addMesh(parent,geometry,material,x=0,y=0,z=0) {
  const obj=new T.Mesh(geometry,material);
  obj.position.set(x,y,z);obj.castShadow=true;obj.receiveShadow=true;parent.add(obj);return obj;
}
export function group(parent) {const g=new T.Group();parent.add(g);return g;}
export function box(parent,size,point,material,radius=.008) {
  const [x,y,z]=size;
  const geom=radius>(compact?.008:.0035)?new RoundedBoxGeometry(x,y,z,compact||radius<=.008 ? 1 : 2,Math.min(radius,.48*Math.min(...size))):new T.BoxGeometry(x,y,z);
  return addMesh(parent,geom,material,...point);
}
export function cylinder(parent,r,len,point,material,axis='y',faces=32,top=r) {
  const mesh=addMesh(parent,new T.CylinderGeometry(top,r,len,Math.min(faces,compact?Math.max(8,Math.min(24,Math.ceil(r*195))):48)),material,...point);
  if(axis==='x')mesh.rotation.z=-Math.PI/2;
  if(axis==='z')mesh.rotation.x=Math.PI/2;
  return mesh;
}
export function plate(parent,outlineXZ,baseY,height,material,bevel=.012) {
  const path=new T.Shape(outlineXZ.map(([x,z])=>new T.Vector2(x,-z)));
  const b=Math.min(height*.32,bevel);
  const g=new T.ExtrudeGeometry(path,{depth:height-2*b,bevelEnabled:b>0,bevelThickness:b,
    bevelSize:b,bevelSegments:compact?1:2,curveSegments:6});
  g.rotateX(-Math.PI/2);
  return addMesh(parent,g,material,0,baseY+b,0);
}
const up=V(0,1,0), direction=V();
export function between(mesh,a,b,radius=1,unitHeight=1) {
  direction.subVectors(b,a);
  const length=direction.length();
  mesh.position.copy(a).addScaledVector(direction,.5);
  mesh.quaternion.setFromUnitVectors(up,direction.multiplyScalar(1/Math.max(1e-8,length)));
  mesh.scale.set(radius,length/unitHeight,radius);
}
export function bar(parent,a,b,radius,material) {
  const mesh=addMesh(parent,new T.CylinderGeometry(1,1,1,compact?7:12),material);
  between(mesh,V(...a),V(...b),radius);
  return mesh;
}
export function tube(parent,points,radius,material) {
  const c=new T.CatmullRomCurve3(points.map(p=>Array.isArray(p)?V(...p):p));
  return addMesh(parent,new T.TubeGeometry(c,Math.max(10,points.length*(compact?3:5)),radius,compact?5:8,false),material);
}
// Pack each untextured part's finish into vertex attributes. A single material
// now serves all the rigid pieces on one moving frame. Dynamic lamps and the
// traceable orange / cyan harnesses keep their own materials and geometry.
const alloy=new T.MeshStandardMaterial({vertexColors:true,metalness:1,roughness:1});
alloy.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec2 finish; varying vec2 vFinish;\n'+shader.vertexShader
    .replace('#include <begin_vertex>','#include <begin_vertex>\n vFinish=finish;');
  shader.fragmentShader='varying vec2 vFinish;\n'+shader.fragmentShader
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=vFinish.x;')
    .replace('#include <metalnessmap_fragment>','float metalnessFactor=vFinish.y;');
};
function bakeFinish(g,m) {
  const n=g.attributes.position.count;
  const color=new T.BufferAttribute(new Float32Array(n*3),3);
  const finish=new T.BufferAttribute(new Uint8Array(n*2),2,true);
  for(let i=0;i<n;i++){
    color.setXYZ(i,m.color.r,m.color.g,m.color.b);
    finish.setXY(i,m.roughness,m.metalness);
  }
  g.deleteAttribute('uv');
  g.setAttribute('color',color);g.setAttribute('finish',finish);
  // Preserve the existing indices of curved shapes and wire up the flat parts.
  if(!g.index) {
    const index=new Uint16Array(n);
    for(let i=0;i<n;i++)index[i]=i;
    g.setIndex(new T.BufferAttribute(index,1));
  }
}
// Flatten only direct rigid children. The kinematic nodes retain independent transforms.
export function bake(parent) {
  const batches=new Map();
  for(const mesh of [...parent.children]) {
    if(!mesh.isMesh||mesh.isInstancedMesh)continue;
    mesh.updateMatrix();
    const m=mesh.material;
    const pack=m.isMeshStandardMaterial&&m.toneMapped&&!m.map&&!m.transparent&&
      !m.vertexColors&&!m.emissive.getHex()&&m!==mat.power&&m!==mat.signal;
    const g=pack||!mesh.geometry.index?mesh.geometry.clone():mesh.geometry.toNonIndexed();
    g.applyMatrix4(mesh.matrix);
    if(pack)bakeFinish(g,m);
    else {
      for(const key of Object.keys(g.attributes))if(!['normal','position','uv'].includes(key))g.deleteAttribute(key);
      if(!g.getAttribute('uv'))g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    }
    const batch=pack?alloy:m;
    if(!batches.has(batch))batches.set(batch,[]);
    batches.get(batch).push(g);parent.remove(mesh);mesh.geometry.dispose();
  }
  for(const [material,geometries] of batches) {
    addMesh(parent,mergeGeometries(geometries,false),material);
    for(const g of geometries)g.dispose();
  }
}
