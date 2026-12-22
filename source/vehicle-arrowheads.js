import { T, V } from './vehicle-kit.js';

export const ARROWS_PER_CABLE=4;

// Small flat marks lie along the local projected cable tangent. The shared
// depth buffer keeps wheels, housing and suspension in front of the marks.
export function createArrowheads(parent,route,arc,controls) {
  const count=ARROWS_PER_CABLE;
  const g=new T.BufferGeometry(),index=[],uv=[];
  for(let i=0;i<count;i++){
    uv.push(-1,-1,1,-1,1,1,-1,1);
    const k=i*4;
    index.push(k,k+1,k+2,k,k+2,k+3);
  }
  g.setIndex(index);
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  for(const [a,n] of [['position',3],['axis',3],['edge',1]]){
    g.setAttribute(a,new T.BufferAttribute(new Float32Array(n*count*4),n).setUsage(T.DynamicDrawUsage));
  }
  const mat=new T.ShaderMaterial({transparent:true,toneMapped:false,depthWrite:false,uniforms:{direction:controls.direction,visibility:controls.visibility},
  vertexShader:`
    attribute vec3 axis;
    attribute float edge;
    varying vec2 at;
    varying float weight;
    uniform float direction;
    void main(){
      vec4 view=modelViewMatrix*vec4(position,1.);
      vec3 dir=mat3(modelViewMatrix)*axis*direction;
      vec2 tan2=dir.xy-view.xy*dir.z/view.z;
      float foreshortening=length(tan2);
      tan2/=max(foreshortening,.00001);
      vec2 side=vec2(-tan2.y,tan2.x);
      at=uv*vec2(.090,.048);
      float scale=clamp(0.80+.041*abs(view.z),.86,1.18);
      view.xy+=scale*(tan2*at.x+side*at.y);
      view.xyz*=1.+(.022+clamp(scale*at.x*dir.z/max(.48,foreshortening),-.03,.03))/view.z;
      weight=edge*smoothstep(.12,.38,foreshortening);
      gl_Position=projectionMatrix*view;
    }`,
  fragmentShader:`
    uniform float direction,visibility;
    varying vec2 at;
    varying float weight;
    float seg(vec2 p,vec2 a,vec2 b){
      vec2 d=b-a;
      return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
    }
    float chevron(vec2 p,float x,float size){
      return seg(p,vec2(x-size, size*.85),vec2(x,0.));
    }
    void main(){
      vec2 p=vec2(at.x,abs(at.y));
      float d=chevron(p,.007,.026)-.0006;
      float aa=min(.006,max(.0007,.60*fwidth(d)));
      float fill=1.-smoothstep(.0056-aa,.0056+aa,d);
      float outline=1.-smoothstep(.009-aa,.009+aa,d);
      outline=mix(fill,outline,smoothstep(.001,.009,p.y));
      vec3 edge=mix(vec3(.001,.172,.064),vec3(.57,.079,.003),step(0.,direction));
      vec3 bright=mix(vec3(.87,1.,.95),vec3(1.,.99,.87),step(0.,direction));
      gl_FragColor=vec4(mix(edge,bright,fill),outline*weight*visibility);
      #include <colorspace_fragment>
    }`
  });
  const mesh=new T.Mesh(g,mat);
  mesh.frustumCulled=false;mesh.renderOrder=9;
  mesh.name=parent.name+'-虚线箭头';
  parent.add(mesh);
  const {position,axis,edge}=g.attributes, a=V(),b=V(),centre=V(),tan=V();
  function read(s,out) {
    let i=1;
    while(i<route.length-1 && arc[i]<s)i++;
    out.lerpVectors(route[i-1],route[i],T.MathUtils.clamp((s-arc[i-1])/Math.max(arc[i]-arc[i-1],1e-9),0,1));
  }
  return ()=>{
    const len=arc[route.length-1];
    for(let i=0;i<count;i++){
      const s=len*((controls.phase.value+i/count)%1);
      read(s,centre);read(s-.045,a);read(s+.045,b);tan.subVectors(b,a).normalize();
      const fade=T.MathUtils.smoothstep(Math.min(s,len-s),0,.059);
      for(let j=i*4;j<i*4+4;j++){
        position.setXYZ(j,centre.x,centre.y,centre.z);
        axis.setXYZ(j,tan.x,tan.y,tan.z);
        edge.setX(j,fade);
      }
    }
    position.needsUpdate=axis.needsUpdate=edge.needsUpdate=true;
  };
}
