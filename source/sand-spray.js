import {compact} from './quality.js';
import * as T from 'three';
import {groundHeight} from './world.js';

// Local grains and drifting fines. Use an independent random sequence so
// changing frame rate or dust density cannot change the planner's turns.
export function createSandSpray(scene,renderer){
  const max=compact?96:256,live=[],fraction=[0,0,0,0];
  let seed=2187;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(max*3),3).setUsage(T.DynamicDrawUsage);
  const params=new T.BufferAttribute(new Float32Array(max*3),3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',pos);geo.setAttribute('spray',params);
  const mat=new T.ShaderMaterial({
    uniforms:{pixels:{value:1}},
    transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      attribute vec3 spray;
      uniform float pixels;
      varying vec2 amount;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(pixels*spray.x/max(.1,-p.z),1.4,128.);
        amount=spray.yz;
      }`,
    fragmentShader:`
      varying vec2 amount;
      void main(){
        vec2 uv=(gl_PointCoord-.5)*2.;
        float d=dot(uv,uv);
        float fade=pow(max(0.,1.-d),mix(2.15,.7,amount.y));
        gl_FragColor=vec4(mix(vec3(.99,.78,.51),vec3(.56,.32,.105),amount.y),fade*amount.x);
        #include <colorspace_fragment>
      }`
  });
  const points=new T.Points(geo,mat);
  points.name='轮后流沙';points.frustumCulled=false;points.renderOrder=2;
  points.visible=false;scene.add(points);
  return function update(wheels,dt,ox,oy){
    for(let j=live.length-1;j>=0;j--){
      const a=live[j];
      a.age+=dt;
      if(a.age>=a.life)live.splice(j,1);
    }
    for(let i=0;i<4;i++){
      const w=wheels[i];
      if(w.sand<.06||w.load<5||w.slipSpeed<.012)continue;
      const slip=Math.min(1,w.slipSpeed/.16);
      const force=Math.min(1.35,w.load/215);
      const strength=slip**.72*force*w.sand;
      fraction[i]+=dt*(compact?85:175)*strength;
      const count=Math.floor(fraction[i]);fraction[i]-=count;
      const c=Math.cos(w.heading),s=Math.sin(w.heading),dir=Math.sign(w.spin||w.longitudinal);
      for(let k=0;k<count&&live.length<max;k++){
        const grain=random()<.55;
        const side=(random()-.5)*.155;
        const along=-dir*(.105+random()*.056)-w.longitudinal*dt*random();
        const x=w.X+c*along-s*side,y=w.Y+s*along+c*side;
        const speed=-dir*(.17+random()*(.48+slip)),spread=(random()-.5)*(.4+slip);
        live.push({x,y,h:groundHeight(x,y)+.025,age:0,grain,strength,
          life:grain ? .15+.19*random() : .37+.41*random(),vx:c*speed-s*spread,vy:s*speed+c*spread,
          vz:(grain?1.1:.38)*(.83+slip)*(.65+.6*random()),size:.66+.68*random()});
      }
    }
    points.visible=live.length>0;
    if(!points.visible)return;
    for(let i=0;i<live.length;i++){
      const a=live[i],t=a.age,k=t/a.life,drag=a.grain?t:(1-Math.exp(-3*t))/3;
      const x=a.x+drag*a.vx,y=a.y+drag*a.vy;
      const h=a.h+(a.grain?t*(a.vz-4.905*t):a.vz*drag);
      pos.setXYZ(i,x-ox,h,oy-y);
      const alpha=(a.grain ? .94 : .44)*Math.min(1,.24+a.strength*1.8)*(1-k*k);
      params.setXYZ(i,a.size*(a.grain ? .014 : .13+.36*k),alpha,+a.grain);
    }
    pos.needsUpdate=params.needsUpdate=true;geo.setDrawRange(0,live.length);
    mat.uniforms.pixels.value=renderer.domElement.height*1.46;
  };
}
