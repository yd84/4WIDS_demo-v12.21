import {compact} from './quality.js';
import {groundMaterial} from './ground-material.js';
import * as T from 'three';

// Only base colour is sRGB. The red/green channels of each ARM scan encode
// occlusion and roughness. Neither is a coefficient of tyre friction.
export function minerals(assets,redraw,sand) {
  const loader=new T.TextureLoader();
  function maps(files,scale) {
    if(!files)return {};
    const [map,normalMap,arm]=files.map((src,i)=>{
      if(compact&&i)return null;
      const tex=loader.load(src,redraw);
      tex.wrapS=tex.wrapT=T.RepeatWrapping;
      tex.anisotropy=compact?1:3;
      return tex;
    });
    map.colorSpace=T.SRGBColorSpace;
    return {map,normalMap,normalScale:new T.Vector2(scale,scale),roughnessMap:arm,
      aoMap:arm,aoMapIntensity:.48,roughness:1};
  }
  const trail=maps(assets?.trail,.78),dry=maps(assets?.dry,.65),stone=maps(assets?.stone,.88);
  const floor=groundMaterial(trail,dry,sand);
  if(compact){
    const pebble=new T.MeshLambertMaterial({map:dry.map,vertexColors:true});
    const boulder=new T.MeshLambertMaterial({map:stone.map,color:new T.Color(1.03,1.16,1.45)});
    return {floor,pebble,boulder};
  }
  const pebble=new T.MeshStandardMaterial({...dry,vertexColors:true});
  const boulder=new T.MeshStandardMaterial({...stone,color:new T.Color(.98,1.12,1.4)});
  boulder.onBeforeCompile=shader=>{
    shader.vertexShader='varying float vBase;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vBase=position.y;');
    shader.fragmentShader='varying float vBase;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float brightness=dot(diffuseColor.rgb,vec3(.27,.64,.09));
      diffuseColor.rgb=mix(vec3(brightness),diffuseColor.rgb,.55);
      float toe=1.-smoothstep(.0,.27,vBase+.06*sin(45.*vMapUv.x));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.43,.36,.25),.36*toe)*(1.-.32*toe);
    `);
  };
  return {floor,pebble,boulder};
}

// UV seams survive the offline mesh reduction. All levels use the same
// reference bounds so the base of a boulder stays fixed at an LOD switch.
export function rockGeometryLevels(bytes){
  if(!bytes)return null;
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let cursor=0;
  const read=()=>{const n=data.getUint32(cursor,true);cursor+=4;return n;};
  return [0,1,2].map(level=>{
    const count=read(),size=read(),geo=new T.BufferGeometry();
    const pos=new Float32Array(count*3),uv=new Float32Array(count*2),normals=new Float32Array(count*3);
    const number=()=>{const f=data.getFloat32(cursor,true);cursor+=4;return f;};
    for(let i=0;i<count;i++){
      pos[i*3]=(number()-.047)/.705;
      pos[i*3+1]=number()/.54-.255;
      pos[i*3+2]=(number()+.024)/.396;
      const normal=new T.Vector3(number()*.705,number()*.54,number()*.396).normalize();
      normal.toArray(normals,3*i);
      uv[i*2]=number();uv[i*2+1]=number();
    }
    const ix=new Uint16Array(size);
    for(let i=0;i<size;i++){ix[i]=data.getUint16(cursor,true);cursor+=2;}
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setAttribute('normal',new T.BufferAttribute(normals,3));
    geo.setAttribute('uv',new T.BufferAttribute(uv,2));
    geo.setIndex(new T.BufferAttribute(ix,1));
    geo.name='Namaqualand LOD '+level;
    return geo;
  });
}
