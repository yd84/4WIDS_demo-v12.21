import * as T from 'three';
import {groundHeight} from './world.js';

// A replacement paint pass for a contributing arrow, never a second vector.
// Sample the ground along its full length so the tip clears the sand crest.
export function createAssistedArrow(scene,name){
  const n=14,width=.154;
  const positions=new T.BufferAttribute(new Float32Array(6*(n+1)),3).setUsage(T.DynamicDrawUsage);
  const uv=[],indices=[];
  for(let i=0;i<=n;i++){
    uv.push(i/n,-width,i/n,width);
    const k=2*i;
    if(i<n)indices.push(k,k+1,k+2,k+2,k+1,k+3);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('position',positions);geo.setIndex(indices);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide,
    uniforms:{boost:{value:0},metres:{value:0}},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st;
      uniform float boost,metres;
      void main(){
        float shaft=max(abs(st.y)-(.027+.014*boost),(st.x-.80)*metres);
        float head=max(abs(st.y)-(.080+.026*boost)*(1.-st.x)/.28,(.72-st.x)*metres);
        float d=min(shaft,head);
        float px=max(.002,.55*fwidth(d));
        float core=1.-smoothstep(-px,px,d);
        float rim=1.-smoothstep(.010-px,.010+px,d);
        float glow=1.-smoothstep(.0,.05,d);
        vec3 fill=mix(vec3(0.,.112,.084),vec3(.005,.82,.57),boost);
        vec3 ink=mix(vec3(.005,.14,.11),vec3(.84,1.,.955),rim);
        gl_FragColor=vec4(mix(ink,fill,core),max(.97*core,boost*(.78*rim+.19*glow)));
        #include <colorspace_fragment>
      }`
  });
  mat.forceSinglePass=true;
  const arrow=new T.Mesh(geo,mat);
  arrow.name='补偿牵引力-'+name;
  arrow.frustumCulled=false;arrow.visible=false;arrow.renderOrder=3;
  scene.add(arrow);
  return (gain,w,heading,length,ox,oy,follow=false)=>{
    arrow.visible=follow||gain>.01;
    if(!arrow.visible)return false;
    const c=Math.cos(heading),s=Math.sin(heading);
    mat.uniforms.boost.value=gain;mat.uniforms.metres.value=length;
    for(let i=0;i<=n;i++){
      const d=length*i/n;
      for(let j=0;j<2;j++){
        const side=j?width:-width;
        const x=w.X+c*d-s*side,y=w.Y+s*d+c*side;
        positions.setXYZ(2*i+j,x-ox,groundHeight(x,y)+.018,oy-y);
      }
    }
    positions.needsUpdate=true;
    return true;
  };
}
