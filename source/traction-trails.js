import {createTrailLabels} from './trail-labels.js';
import * as T from 'three';
import {groundHeight} from './world.js';

// A narrow strip on the terrain. The screen-space derivative sets the ink
// width only. The centre line, dash phase and end points are actual metres.
const capacity=164; // 7 m at >= 45 mm per sample, including both endpoints
const fadeAtEdges=`
  uniform float viewWidth,scale,viewLeft;
  float edgeAlpha() {
    vec2 pixel=gl_FragCoord.xy/scale;
    pixel.x-=viewLeft;
    return smoothstep(0.,104.,min(pixel.y,min(pixel.x,viewWidth-pixel.x)));
  }`;
function makeTrail(scene,dashed) {
  const geometry=new T.BufferGeometry();
  const position=new T.BufferAttribute(new Float32Array(capacity*6),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(capacity*4),2).setUsage(T.DynamicDrawUsage);
  const indices=[];
  for(let i=0;i<capacity-1;i++){
    const k=i*2;
    indices.push(k,k+2,k+1,k+1,k+2,k+3);
  }
  geometry.setAttribute('position',position);
  geometry.setAttribute('uv',uv);
  geometry.setIndex(indices);
  const uniforms={
    ink:{value:new T.Color(dashed?'#dfe6ee':'#007970')},
    edge:{value:new T.Color(dashed?'#405063':'#f6fcfa')},
    turn:{value:false},dashed:{value:dashed},viewWidth:{value:0},viewLeft:{value:0},scale:{value:1},end:{value:0},opacity:{value:0}
  };
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,toneMapped:false,
    side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
    vertexShader:`
      varying vec2 path;
      void main(){path=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      varying vec2 path;
      ${fadeAtEdges}
      uniform float end,opacity;
      uniform vec3 ink,edge;
      uniform bool dashed,turn;
      void main(){
        vec2 across=vec2(dFdx(path.x),dFdy(path.x));
        vec2 forward=vec2(dFdx(path.y),dFdy(path.y));
        float px=max(.0001,length(across));
        float d=abs(path.x)/px;
        float core=scale*(dashed?1.36:2.35)*(turn?1.25:1.);
        float outer=core+scale*(dashed?1.08:1.05);
        float aa=1.-smoothstep(outer-.65,outer+.65,d);
        // Perpendicular dash caps even at grazing angles on a downslope.
        vec2 normal=across/px;
        float shear=dot(normal,forward);
        float arc=path.y-shear*(path.x/px);
        float gap=abs(mod(arc+.12,.24)-.12);
        float taper=turn?1.-smoothstep(5.7,7.,end-path.y):1.-smoothstep(2.15,4.85,end-path.y);
        float fade=max(.002,.65*length(forward-normal*shear));
        if(dashed) aa*=1.-smoothstep(.067-fade,.067+fade,gap);
        gl_FragColor=vec4(mix(ink,edge,smoothstep(core-.55,core+.55,d)),aa*opacity*taper*edgeAlpha());
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass=true;
  const trail=new T.Mesh(geometry,material);
  const tipGeometry=new T.BufferGeometry();
  const tipPosition=new T.BufferAttribute(new Float32Array(3),3).setUsage(T.DynamicDrawUsage);
  tipGeometry.setAttribute('position',tipPosition);
  const tip=new T.Points(tipGeometry,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      uniform float scale;
      void main(){
        gl_PointSize=15.*scale;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 ink,edge;
      ${fadeAtEdges}
      uniform float opacity;
      void main(){
        float d=length(gl_PointCoord-.5)*2.;
        float aa=.5*fwidth(d);
        gl_FragColor=vec4(mix(ink,edge,smoothstep(.52-aa,.52+aa,d)),opacity*edgeAlpha()*(1.-smoothstep(.82-aa,.82+aa,d)));
        #include <colorspace_fragment>
      }`
  }));
  trail.name=dashed?'等分请求轨迹':'独立分配轨迹';
  tip.name=trail.name+'端点';
  trail.renderOrder=dashed?4:3;tip.renderOrder=dashed?5:6;
  trail.visible=tip.visible=false;
  trail.frustumCulled=tip.frustumCulled=false;
  scene.add(trail,tip);
  function hide(){trail.visible=tip.visible=false;}
  function update(path,end,weight,ox,oy,scale,width,left) {
    const head=path[path.length-1];
    const ds=Math.hypot(end.X-head.X,end.Y-head.Y);
    if(path.length<2)return hide();
    const count=path.length+Number(ds>.001);
    const s=head.s+ds;
    for(let i=0;i<count;i++){
      const p=path[i]||end;
      const a=path[Math.max(0,i-1)],b=path[i+1]||end;
      const dx=b.X-a.X,dy=b.Y-a.Y;
      const half=.115,norm=half/Math.max(.0001,Math.hypot(dx,dy));
      for(let j=0;j<2;j++){
        const sign=2*j-1;
        const x=p.X-sign*dy*norm,y=p.Y+sign*dx*norm;
        position.setXYZ(2*i+j,x-ox,groundHeight(x,y)+.024,oy-y);
        uv.setXY(2*i+j,sign*half,p.s??s);
      }
    }
    // A shared entry mark survives the whole dry bend. The live car
    // already marks the moving end, the comparison only needs its own tip.
    const tipAt=uniforms.turn.value&&!dashed?path[0]:end;
    tipPosition.setXYZ(0,tipAt.X-ox,groundHeight(tipAt.X,tipAt.Y)+.033,oy-tipAt.Y);
    position.needsUpdate=uv.needsUpdate=tipPosition.needsUpdate=true;
    uniforms.viewLeft.value=left;uniforms.viewWidth.value=width;
    uniforms.scale.value=scale;uniforms.end.value=s;uniforms.opacity.value=weight;
    geometry.setDrawRange(0,(count-1)*6);
    trail.visible=tip.visible=true;
  }
  return {hide,update,trail,turn:uniforms.turn};
}

export function createTractionTrails(scene) {
  const live=makeTrail(scene,false),ref=makeTrail(scene,true);
  const labels=createTrailLabels(live.trail,ref.trail);
  function draw(frame,ox,oy,scale,width,left=0){
    if(!frame||frame.weight<.002){
      live.hide();ref.hide();return;
    }
    const {actual,equal,liveEnd,referenceEnd,weight}=frame;
    live.turn.value=ref.turn.value=!!frame.turn;
    live.update(actual,liveEnd,weight,ox,oy,scale,width,left);
    ref.update(equal,referenceEnd,weight,ox,oy,scale,width,left);
  }
  return {draw,labels};
}
