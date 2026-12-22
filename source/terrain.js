import {bedHeight} from './bed.js';
import {compact} from './quality.js';
import {minerals,rockGeometryLevels} from './minerals.js';
import {noise,stoneRings,stoneCap,pebbleCell,apronStones,PEBBLE_GRID,VARIANTS} from './pebbles.js';
import {gravelCover} from './gravel.js';
import {createSandField} from './sand-field.js';
const field=createSandField();
import * as T from 'three';
import { groundHeight, vertexHeight, rocksNear } from './world.js';

const S = 12.8;
const reach=compact?1:2;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a,b,x) => { const t = clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
const mix = (a,b,t) => a+(b-a)*t;
function texture(data,w,h,color=false) {
  const tex=new T.DataTexture(data,w,h,T.RGBAFormat);
  if(color) tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.magFilter=T.LinearFilter; tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true; tex.anisotropy=4; tex.needsUpdate=true;
  return tex;
}

// Geometry of one exposed boulder. Rings of hewn faces and a tilted cap form
// three silhouettes; shade each geological facet continuously along its strata.
function rockGeometry(kind,seed,small=false) {
  const {sides,rings,rr}=stoneRings(kind,seed,small);
  const verts=[],colors=[],uvs=[];
  function tri(a,b,c,tone){
    const base=.82+.14*tone;
    for(const p of [a,b,c]){
      verts.push(...p);
      const v=base*(.98+.04*p[1]);
      colors.push(v,v*.985,v*.95);
      uvs.push((p[0]+p[2]*.3)*.85,(p[1]*.97+p[2]*.4)*.85);
    }
  }
  for(let j=1;j<rings.length;j++)for(let i=0;i<sides;i++){
    let k=(i+1)%sides,a=rings[j-1][i],b=rings[j-1][k],c=rings[j][i],d=rings[j][k];
    const tone=rr(i,40)*.7+rr(j,5)*.3;
    tri(a,c,b,tone);tri(c,d,b,tone);
  }
  const cap=stoneCap,top=rings.at(-1);
  for(let i=0;i<sides;i++)tri(top[i],cap,top[(i+1)%sides],.9);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function skyAndLight(scene) {
  scene.background=new T.Color(0xece9e3);
  scene.fog=new T.FogExp2(0xe2e3e1,.0052);
  const hemi=new T.HemisphereLight(0xdceaf8,0xc0b39f,1.15);
  scene.add(hemi);
  const sun=new T.DirectionalLight(0xffefdb,2.47);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:6,far:46});
  sun.shadow.normalBias=.007; sun.shadow.bias=-.00008;
  scene.add(sun,sun.target);
  const fill=new T.DirectionalLight(0xc6d9e4,.54);
  fill.position.set(10,6,10); scene.add(fill);
  // An analytic equirectangular radiance map gives brushed metal a graded sky
  // reflection and broad glints, even outside the directional shadow frustum.
  const w=128,h=64,data=new Float32Array(w*h*4);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const p=(j/h-.5)*Math.PI, a=i/w*TAU-Math.PI;
    const z=Math.sin(p), sky=smooth(-.09,.27,z);
    const glint=4*Math.pow(Math.max(0,Math.cos(p)*Math.cos(a+.8)*.73+z*.68),32);
    const k=(j*w+i)*4;
    // Broad sky strip and subtle reflected sand. These grazing highlights
    // describe the machined rims and actuator facets even on the shaded side.
    const band=.62*Math.exp(-((z-.14)**2)/.012)*(.68+.32*Math.cos(a*3.));
    data[k]=mix(.36,.79,sky)+glint+band*.8;
    data[k+1]=mix(.33,.86,sky)+glint*.88+band*.92;
    data[k+2]=mix(.29,.96,sky)+glint*.72+band; data[k+3]=1;
  }
  const map=new T.DataTexture(data,w,h,T.RGBAFormat,T.FloatType);
  map.mapping=T.EquirectangularReflectionMapping; map.needsUpdate=true;
  scene.environment=map;
  scene.environmentIntensity=.61;
  return sun;
}

// World-aligned outer ranges. Relief beyond the drivable detail is blended into
// the horizon and never enters a wheel contact calculation.
function rim(l,chain) {return 1-Math.abs(2*noise(l*.065,chain*.99,45)-1);}
function distantRelief(x,y,d) {
  const fade=smooth(47,100,d);
  if(fade===0)return 0;
  const f=-.7707389*x+.6371511*y, l=-.6371511*x-.7707389*y;
  const bend=12*Math.sin(l*.025)+20*(noise(l*.022,f*.009,7)-.5);
  const chain=Math.round((f+bend)/72);
  const face=f+bend-chain*72;
  const rib=1-Math.abs(2*noise(l*.043,chain*3.17,14)-1);
  const summit=4+13*(noise(l*.033,chain*3.27,27)-.5)+5*rim(l,chain)+3*noise(l*.12,chain,33);
  const base=-.068*d-11;
  const highRange = smooth(205,320,d)*(9+4*noise(l*.036,chain*2.7,46));
  const wall=summit+highRange-.090*d - Math.abs(face)*(.38+.27*rim(l,chain))-.9*rib;
  return fade*mix(base,Math.max(base,wall),smooth(75,136,d));
}

function appearance(x,y,h) {
  const w=noise(x*.064,y*.064,101),fine=noise(x*.4,y*.4,13);
  const exposed=smooth(.33,.69, w*.73+fine*.11+noise(x*.12,y*.10,44)*.19+h*.015);
  const bedding=Math.sin(x*.7-y*.4+h*5+w*5)*.5+.5;
  const terrace = .5+.5*Math.cos(h*4.2 + .16*x-.11*y + .9*w);
  const tint=.53+.245*w+.16*fine-.12*bedding*exposed-.105*terrace*exposed;
  return [tint*(1.12-.25*exposed),tint*(1.03-.092*exposed),tint*(.92+.098*exposed)];
}

// Bake the stones’ contact shadows and warm lee-side deposits into the
// actual sloping surface. This keeps them anchored outside the sun shadow map.
function stoneFootings(rocks,x,y,rgb) {
  for(const r of rocks) {
    const dx=x-r.X,dy=y-r.Y;
    if(Math.abs(dx)>3*r.rx||Math.abs(dy)>3*r.rx)continue;
    const c=Math.cos(r.heading),s=Math.sin(r.heading);
    const u=(dx*c+dy*s)/r.rx,v=(dy*c-dx*s)/r.ry;
    const d=Math.sqrt(u*u+v*v);
    const drift=(1-smooth(.58,2.44,d+.18*u+.18*Math.sin(y*5.3)))*(.55+.45*noise(x*3,y*3,42));
    const occlusion=1-.69*(1-smooth(.40,1.18,d))-.16*(1-smooth(.72,1.62,d));
    rgb[0]=mix(rgb[0],1.27,.72*drift)*occlusion;
    rgb[1]=mix(rgb[1],.92,.72*drift)*occlusion;
    rgb[2]=mix(rgb[2],.55,.72*drift)*occlusion;
  }
}

// Build a continuous ring with an optional square opening. Along each inner
// boundary, divide coarse edges at every fine-grid sample and fan only the
// adjoining cell to those samples, so the levels share the same silhouette.
// Cache the four mesh topologies. Only the heights, UVs and colours depend
// on the tile. The 1/20 grid includes half cells and 1/2, 1/4, 1/5 seams.
const layouts=new Map();
function patchLayout(n,step,hole,innerStep) {
  if(layouts.has(step))return layouts.get(step);
  const xy=[],ids=[],lookup=new Map(),cells=new Uint32Array(n*n+1);
  function point(gx,gy) {
    const key=Math.round(gx*20)+(20*n+1)*Math.round(gy*20);
    let id=lookup.get(key);if(id!==undefined)return id;
    id=xy.length/2;lookup.set(key,id);
    xy.push(gx*step,gy*step);
    return id;
  }
  const start=hole?.[0]??-1,end=hole?.[1]??-1, ratio=Math.round(step/innerStep);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    cells[j*n+i]=ids.length;
    if(i>=start&&i<end&&j>=start&&j<end)continue;
    const bottom=ratio>1&&j===end&&i>=start&&i<end;
    const right=ratio>1&&i+1===start&&j>=start&&j<end;
    const top=ratio>1&&j+1===start&&i>=start&&i<end;
    const left=ratio>1&&i===end&&j>=start&&j<end;
    if(bottom||right||top||left) {
      const poly=[point(i,j)];
      if(bottom)for(let t=1;t<ratio;t++)poly.push(point(i+t/ratio,j));
      poly.push(point(i+1,j));
      if(right)for(let t=1;t<ratio;t++)poly.push(point(i+1,j+t/ratio));
      poly.push(point(i+1,j+1));
      if(top)for(let t=1;t<ratio;t++)poly.push(point(i+1-t/ratio,j+1));
      poly.push(point(i,j+1));
      if(left)for(let t=1;t<ratio;t++)poly.push(point(i,j+1-t/ratio));
      const mid=point(i+.5,j+.5);
      for(let k=0;k<poly.length;k++)ids.push(mid,poly[k],poly[(k+1)%poly.length]);
    } else {
      const a=point(i,j), b=point(i+1,j), c=point(i+1,j+1), d=point(i,j+1);
      ids.push(a,b,c,a,c,d);
    }
  }
  cells[n*n]=ids.length;
  const layout={n,step,cells,xy:new Float64Array(xy),index:new Uint16Array(ids)};
  layouts.set(step,layout);
  return layout;
}

// Yield at bounded intervals so crossing a tile never has to regenerate
// all three mountain ranges on the same animation frame.
function* groundPatch(x0,y0,n,step,hole,innerStep,centerX,centerY,far=false) {
  const {xy,index}=patchLayout(n,step,hole,innerStep),count=xy.length/2;
  const pos=new Float32Array(count*3),uv=new Float32Array(count*2),color=new Float32Array(count*3),gravel=new Float32Array(count*2);
  const baseRocks=far?[]:rocksNear(x0+S/2,y0+S/2,14);
  for(let i=0;i<count;i++){
    if(i&&i%(compact?320:640)===0)yield;
    const dx=xy[i*2],dy=xy[i*2+1],x=x0+dx,y=y0+dy;
    const d=far ? Math.hypot(x-centerX,y-centerY) : 0;
    const h=(d>80?bedHeight(x,y):vertexHeight(x,y))+(far?distantRelief(x,y,d):0);
    pos[i*3]=dx;pos[i*3+1]=h;pos[i*3+2]=-dy;
    uv[i*2]=x*.5;uv[i*2+1]=y*.5;
    gravel[i*2]=d>80?.5:gravelCover(x,y);
    gravel[i*2+1]=d>80?0:field.coverage(x,y)*(1-smooth(45,80,d));
    const col=appearance(x,y,h);
    if(d>58) {
      const a=smooth(58,125,d);
      const cut=.5+.5*Math.sin(h*1.74 + x*.062-y*.083+noise(x*.056,y*.056,51)*2.8);
      const gully=noise(x*.062+h*.02,y*.050,75);
      const value=.45+.32*gully+.07*cut;
      col[0]*=mix(1,value*.91,a);col[1]*=mix(1,value*.98,a);col[2]*=mix(1,value*1.07,a);
    }
    stoneFootings(baseRocks,x,y,col);
    color.set(col,i*3);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  geo.setAttribute('color',new T.BufferAttribute(color,3));
  geo.setAttribute('gravel',new T.BufferAttribute(gravel,2));
  geo.setIndex(new T.BufferAttribute(index,1));
  geo.computeVertexNormals();geo.computeBoundingSphere();
  return geo;
}

// Beyond the fine driving surface the displayed slopes include the distant
// relief and use coarser triangles. Sample the actual drawn face, including
// the fan of smaller triangles on each seam, to seat rocks on that surface.
function visibleHeight(x,y,cx,cy,rings) {
  if(Math.max(Math.abs(x-cx),Math.abs(y-cy))<(reach+.5)*S)return groundHeight(x,y);
  for(const mesh of rings){
    const {n,step,cells,index}=layouts.get(mesh.userData.step);
    const u=x-mesh.position.x,v=y+mesh.position.z;
    const i=Math.floor(u/step),j=Math.floor(v/step);
    if(i<0||j<0||i>=n||j>=n)continue;
    const cell=j*n+i,p=mesh.geometry.attributes.position.array;
    for(let k=cells[cell];k<cells[cell+1];k+=3){
      const a=3*index[k],b=3*index[k+1],c=3*index[k+2];
      const bx=p[b]-p[a],by=p[a+2]-p[b+2],cx=p[c]-p[a],cy=p[a+2]-p[c+2];
      const dx=u-p[a],dy=v+p[a+2],area=bx*cy-by*cx;
      const wb=(dx*cy-dy*cx)/area,wc=(bx*dy-by*dx)/area;
      if(wb>=-1e-5&&wc>=-1e-5&&wb+wc<=1.00001)
        return p[a+1]*(1-wb-wc)+p[b+1]*wb+p[c+1]*wc;
    }
  }
  return groundHeight(x,y);
}

function ambientShadowMap() {
  const size=64, data=new Uint8Array(size*size*4);
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const r=Math.hypot((i+.5)/size*2-1,(j+.5)/size*2-1), p=4*(j*size+i);
    data[p]=data[p+1]=data[p+2]=255; data[p+3]=255*(1-smooth(.15,.99,r))**1.5;
  }
  const map=texture(data,size,size,true);
  map.wrapS=map.wrapT=T.ClampToEdgeWrapping;
  return map;
}

function scatter(world,materials,levels) {
  const object=new T.Object3D(), color=new T.Color(), variants=VARIANTS;
  const rockMat=materials.pebble;
  const meshes=[];
  for(let v=0;v<variants;v++){
    const mesh=new T.InstancedMesh(rockGeometry(v%3,31+v,true),rockMat,640);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.receiveShadow=true; mesh.count=0; world.add(mesh);
    meshes.push(mesh);
  }
  const largeMeshes=(levels||meshes.slice(0,3)).map((m,v)=>{
    const mesh=new T.InstancedMesh(levels?m:rockGeometry(v,31+v),materials.boulder,192);
    mesh.castShadow=true; mesh.receiveShadow=true; mesh.count=0;world.add(mesh);return mesh;
  });
  const shadowMat=new T.MeshBasicMaterial({map:ambientShadowMap(),color:0x534f41,opacity:.31,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const shadowGeo=new T.PlaneGeometry(2,2);
  shadowGeo.rotateX(-Math.PI/2);
  const shadows=new T.InstancedMesh(shadowGeo,shadowMat,1200);
  shadows.count=0; world.add(shadows);
  const forward=new T.Vector3(), normal=new T.Vector3(), side=new T.Vector3(),basis=new T.Matrix4();
  let terrainAt;
  function shadow(x,y,r,w,angle,height) {
    if(shadows.count>=1200)return;
    const p=(terrainAt(x+.12,y)-terrainAt(x-.12,y))/.24;
    const q=(terrainAt(x,y+.12)-terrainAt(x,y-.12))/.24;
    normal.set(-p,1,q).normalize();
    forward.set(Math.cos(angle),p*Math.cos(angle)+q*Math.sin(angle),-Math.sin(angle)).normalize();
    side.crossVectors(forward,normal).normalize(); basis.makeBasis(forward,normal,side);
    object.position.set(x,height+.009,-y);
    object.quaternion.setFromRotationMatrix(basis);
    object.scale.set(r*1.4,1,w*1.48); object.updateMatrix();
    shadows.setMatrixAt(shadows.count++,object.matrix);
  }
  function stone(mesh,x,y,h,rx,ry,rz,heading,tint,layOnSlope=false) {
    if(mesh.count>=mesh.instanceMatrix.count)return;
    object.position.set(x,h,-y);object.rotation.set(0,heading,0);
    if(layOnSlope){
      const p=(terrainAt(x+.12,y)-terrainAt(x-.12,y))/.24;
      const q=(terrainAt(x,y+.12)-terrainAt(x,y-.12))/.24;
      normal.set(-p,1,q).normalize();
      forward.set(Math.cos(heading),p*Math.cos(heading)+q*Math.sin(heading),-Math.sin(heading)).normalize();
      side.crossVectors(forward,normal);basis.makeBasis(forward,normal,side);
      object.quaternion.setFromRotationMatrix(basis);
    }
    object.scale.set(rx,rz,ry);object.updateMatrix();mesh.setMatrixAt(mesh.count,object.matrix);
    color.setRGB(tint*.99,tint*.99,tint*.97); mesh.setColorAt(mesh.count++,color);
  }
  // Fill detached instance data in small slices. The renderer keeps the
  // previous complete set until the matching terrain rings are ready.
  const batches=[...meshes,...largeMeshes,shadows];
  const front=batches.map(back=>{
    world.remove(back);
    const drawn=new T.InstancedMesh(back.geometry,back.material,back.instanceMatrix.count);
    drawn.count=0; drawn.castShadow=back.castShadow;drawn.receiveShadow=back.receiveShadow;
    drawn.instanceMatrix.setUsage(T.DynamicDrawUsage);
    world.add(drawn);return drawn;
  });
  return function* refresh(tx,ty,rings) {
    for(const mesh of [...meshes,...largeMeshes])mesh.count=0;
    shadows.count=0;
    const cx=(tx+.5)*S,cy=(ty+.5)*S;
    terrainAt=(x,y)=>visibleHeight(x,y,cx,cy,rings);
    let section=0;
    for(const r of rocksNear(cx,cy,compact?53:85)) {
      if(++section%10===0)yield;
      const h=terrainAt(r.X,r.Y);
      const range=Math.hypot(r.X-cx,r.Y-cy);
      const v=compact?(range<16&&r.kind===0?1:2):(range<14?0:range<36?1:2);
      stone(largeMeshes[v],r.X,r.Y,h,r.rx,r.ry,r.rz,r.heading,.86+r.seed*.32,true);
      if(range<(compact?23:39))apronStones(r,drawPebble);
    }
    function drawPebble(p){
      const {X:x,Y:y,rx,ry,rz,heading,tint,variant,offset,tilt}=p;
      const distance2=(x-cx)**2+(y-cy)**2;
      // Never drop a contact-sized object in the active tile, even on Pi.
      if(compact&&distance2>14**2&&rx<.068)return;
      const h=terrainAt(x,y)+offset;
      stone(meshes[variant],x,y,h,rx,ry,rz,heading,tint,tilt);
      if(p.kind==='stone'&&rx>(compact?.12:.07)&&distance2<29**2)shadow(x,y,rx,ry,heading,h);
    }
    const grid=PEBBLE_GRID,l=Math.ceil((compact?17:30)/grid);
    for(let j=-l;j<=l;j++)for(let i=-l;i<=l;i++){
      if(++section%110===0)yield;
      pebbleCell(Math.floor(cx/grid)+i,Math.floor(cy/grid)+j,drawPebble);
    }
    for(let k=0;k<batches.length;k++){
      const mesh=front[k],back=batches[k];
      mesh.count=back.count;
      mesh.instanceMatrix.array.set(back.instanceMatrix.array.subarray(0,mesh.count*16));
      mesh.instanceMatrix.needsUpdate=true;
      if(back.instanceColor){
        if(!mesh.instanceColor)mesh.instanceColor=back.instanceColor.clone();
        else mesh.instanceColor.array.set(back.instanceColor.array.subarray(0,mesh.count*3));
        mesh.instanceColor.needsUpdate=true;
      }
      mesh.computeBoundingSphere();
    }
  };
}

function motionEffects(world,renderer) {
  let time=0,trackIndex=0,dustIndex=0;
  const trackCount=512,dustCount=112;
  const trackP=new Float32Array(trackCount*18), trackT=new Float32Array(trackCount*6).fill(-40);
  const trackGeo=new T.BufferGeometry();
  trackGeo.setAttribute('position',new T.BufferAttribute(trackP,3).setUsage(T.DynamicDrawUsage));
  trackGeo.setAttribute('born',new T.BufferAttribute(trackT,1).setUsage(T.DynamicDrawUsage));
  const trackMat=new T.ShaderMaterial({uniforms:{now:{value:0}},transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
    vertexShader:'uniform float now;attribute float born;varying float a;void main(){a=clamp(1.-(now-born)/22.,0.,1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float a;void main(){gl_FragColor=vec4(.17,.15,.12,.20*a);}'});
  const tracks=new T.Mesh(trackGeo,trackMat);tracks.frustumCulled=false;world.add(tracks);
  const dustP=new Float32Array(dustCount*3), dustT=new Float32Array(dustCount).fill(-40);
  const dustGeo=new T.BufferGeometry();
  dustGeo.setAttribute('position',new T.BufferAttribute(dustP,3).setUsage(T.DynamicDrawUsage));
  dustGeo.setAttribute('born',new T.BufferAttribute(dustT,1).setUsage(T.DynamicDrawUsage));
  const uniforms={now:{value:0},scale:{value:500}};
  const dustMat=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    vertexShader:`uniform float now,scale; attribute float born;varying float a;
      void main(){float age=max(0.,now-born);a=1.-smoothstep(.03,1.,min(1.,age/.95));
      vec3 p=position+vec3(age*.21,.11+age*.32,age*.13);vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv; gl_PointSize=clamp((.05+age*.33)*scale/max(.5,-mv.z),1.,64.);}`,
    fragmentShader:'varying float a;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.68,.62,.51,(1.-smoothstep(0.,1.,r))*.22*a);}'});
  const dust=new T.Points(dustGeo,dustMat);dust.frustumCulled=false;world.add(dust);
  const last=[];
  return (dt,wheels)=>{
    time+=Math.max(0,dt);trackMat.uniforms.now.value=uniforms.now.value=time;
    uniforms.scale.value=renderer.domElement.height*1.58;
    let changed=false, dusty=false;
    for(let i=0;i<wheels.length;i++){
      const w=wheels[i],old=last[i];
      if(!(Number.isFinite(w.X)&&Number.isFinite(w.Y)))continue;
      if(w.sand>.08||!(w.slipSpeed>.34&&w.slipPower>15)){last[i]=null;continue;}
      if(!old){last[i]={X:w.X,Y:w.Y,time};continue;}
      const len=Math.hypot(w.X-old.X,w.Y-old.Y);
      if(len<.065&&time-old.time<.12)continue;
      const angle=w.heading,sx=-Math.sin(angle)*.075,sy=Math.cos(angle)*.075;
      const corners=[[old.X-sx,old.Y-sy],[w.X-sx,w.Y-sy],[w.X+sx,w.Y+sy],[old.X+sx,old.Y+sy]];
      if(len>.015&&len<1.5){
        const order=[0,1,2,0,2,3];
        if((w.X-old.X)*Math.cos(angle)+(w.Y-old.Y)*Math.sin(angle)<0)order.reverse();
        for(let k=0;k<6;k++){
          const [x,y]=corners[order[k]], index=(trackIndex*6+k)*3;
          trackP[index]=x;trackP[index+1]=groundHeight(x,y)+.008;trackP[index+2]=-y;trackT[trackIndex*6+k]=time;
        }
        changed=true;trackIndex=(trackIndex+1)%trackCount;
      }
      if(w.slipPower>24 && time-old.time>.02){
        dustP.set([w.X,groundHeight(w.X,w.Y),-w.Y],dustIndex*3);dustT[dustIndex]=time;dustIndex=(dustIndex+1)%dustCount;dusty=true;
      }
      last[i]={X:w.X,Y:w.Y,time};
    }
    if(changed){trackGeo.attributes.position.needsUpdate=true;trackGeo.attributes.born.needsUpdate=true;}
    if(dusty){dustGeo.attributes.position.needsUpdate=true;dustGeo.attributes.born.needsUpdate=true;}
  };
}

export function createTerrain(scene,renderer,assets,redraw,sand) {
  const group=new T.Group();scene.add(group);
  const materials=minerals(assets,redraw,sand),ground=materials.floor, sun=skyAndLight(scene);
  const refreshStones=scatter(group,materials,rockGeometryLevels(assets?.rockLevels)),updateEffects=motionEffects(group,renderer);
  const lightOffset=new T.Vector3(-19,12,5);
  let detail=new Map(),rings=[],tileX=Infinity,tileY=Infinity,pending=null;
  function* patch(x,y,n,step,hole,inner,cx,cy,far){
    const geometry=yield* groundPatch(x,y,n,step,hole,inner,cx,cy,far);
    const mesh=new T.Mesh(geometry,ground);
    mesh.name=ground.name;mesh.position.set(x,0,-y);mesh.receiveShadow=true;mesh.castShadow=false;
    mesh.userData.step=step;
    return mesh;
  }
  const discard=mesh=>{group.remove(mesh);mesh.geometry.dispose();};
  function* rebuild(tx,ty){
    const cx=(tx+.5)*S,cy=(ty+.5)*S,next=new Map(),outer=[];
    for(let b=-reach;b<=reach;b++)for(let a=-reach;a<=reach;a++){
      const ix=tx+a,iy=ty+b,key=ix+','+iy;
      next.set(key,detail.get(key) || (yield* patch(ix*S,iy*S,40,.32,null,.32,cx,cy,false)));
    }
    if(compact){
      // Preserve the near contact grid. Coarser rings snap to all inner
      // vertices at 19.2, 44.8 and 185.6 m so no cracks can open.
      outer.push(yield* patch(cx-44.8,cy-44.8,56,1.6,[16,40],.32,cx,cy,true));
      outer.push(yield* patch(cx-185.6,cy-185.6,58,6.4,[22,36],1.6,cx,cy,true));
      outer.push(yield* patch(cx-416,cy-416,65,12.8,[18,47],6.4,cx,cy,true));
    }else{
    outer.push(yield* patch((tx-5)*S,(ty-5)*S,88,1.6,[24,64],.32,cx,cy,true));
    outer.push(yield* patch((tx-16)*S,(ty-16)*S,132,3.2,[44,88],1.6,cx,cy,true));
    outer.push(yield* patch((tx-48)*S,(ty-48)*S,97,12.8,[32,65],3.2,cx,cy,true));
    }
    yield;
    yield* refreshStones(tx,ty,outer);
    // Swap only complete, matching rings. Keep the old surface visible and
    // all retained geometry resident until the new seams are ready.
    for(const [key,mesh] of detail)if(!next.has(key))discard(mesh);
    for(const mesh of rings)discard(mesh);
    for(const [key,mesh] of next)if(!detail.has(key))group.add(mesh);
    group.add(...outer);detail=next;rings=outer;
    tileX=tx;tileY=ty;
  }
  function update(X,Y,originX=0,originY=0){
    group.position.set(-originX,0,originY);
    const y=groundHeight(X,Y);
    sun.target.position.set(X-originX,y,-Y+originY);
    sun.position.copy(sun.target.position).add(lightOffset);
    const dx=Math.abs(X-(tileX+.5)*S),dy=Math.abs(Y-(tileY+.5)*S);
    const offset=Math.max(dx,dy);
    // Hysteresis avoids rebuilding twice when stopping on a tile boundary.
    if(!pending&&offset<S/2+.8)return;
    const tx=tileX===Infinity&&X===0?-1:Math.floor(X/S),ty=Math.floor(Y/S);
    if(offset>reach*S){
      // Initial load or a teleport. The outgoing surface has 2.5 tiles
      // of fine detail in each direction, so finish before leaving it.
      pending=null;
      const build=rebuild(tx,ty);
      while(!build.next().done){}
      return;
    }
    if(!pending)pending=rebuild(tx,ty);
    for(let chunk=0;chunk<3;chunk++){
      if(pending.next().done){pending=null;break;}
    }
  }
  return {update,updateEffects};
}
