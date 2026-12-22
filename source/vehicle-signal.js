import { T, V, group } from './vehicle-kit.js';

// The illuminated bevel surrounds the engraving. It follows the sprung ECU
// itself and keeps the lettering and the connector field unobstructed.
function bezel(outer,inner,color) {
  function path(s) {
    const x=.079*s,z=.074*s,a=.010*s,b=.008*s;
    return [[a-x,-z],[x-a,-z],[x,b-z],[x,z-b],[x-a,z],[a-x,z],[-x,z-b],[-x,b-z]]
      .map(([u,v])=>new T.Vector2(u,v));
  }
  const outline=new T.Shape(path(outer));
  outline.holes.push(new T.Path(path(inner).reverse()));
  const geometry=new T.ShapeGeometry(outline).rotateX(-Math.PI/2);
  return new T.Mesh(geometry,new T.MeshBasicMaterial({color,toneMapped:false,transparent:true,depthWrite:false}));
}
export function createChipSignal(frame) {
  const lid=group(frame);
  lid.name='ECU-转向下发';lid.position.y=.534;lid.visible=false;
  const rim=bezel(1.11,.905,'#40bfff'),core=bezel(1.052,.97,'#efffff');
  const halo=bezel(1.30,.86,'#149eff');
  for(const [i,m] of [halo,rim,core].entries()) {m.renderOrder=10+i;lid.add(m);}
  return cue=>{
    lid.visible=!!cue?.chip;
    if(!lid.visible)return;
    rim.material.color.set(cue.drive?'#13f1c0':'#40bfff');
    halo.material.color.set(cue.drive?'#00be91':'#149eff');
    lid.scale.setScalar(1+.45*(1-cue.contraction));
    halo.material.opacity=.33*cue.chip;
    rim.material.opacity=cue.chip;
    core.material.opacity=.96*cue.chip;
  };
}

// A single indexed draw per branch. Overlapping camera-facing samples make a
// short continuous filament even around the sharp bend on the flexible tail.
// Depth testing lets the battery, tyre and suspension occlude the real wire.
const COUNT=26;
function filament() {
  const g=new T.BufferGeometry(),indices=[],uv=[],weights=[];
  for(let i=0;i<COUNT;i++) {
    const v=i*4,t=i/(COUNT-1);
    indices.push(v,v+1,v+2,v,v+2,v+3);
    uv.push(-1,-1,1,-1,1,1,-1,1);
    for(let j=0;j<4;j++)weights.push(t);
  }
  g.setIndex(indices);
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('weight',new T.Float32BufferAttribute(weights,1));
  const vertices=new T.BufferAttribute(new Float32Array(12*COUNT),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',vertices);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    uniforms:{story:{value:0},packet:{value:0},arrival:{value:0},drive:{value:0}},
    vertexShader:`
      attribute float weight;
      varying vec2 disc;
      varying float strength;
      uniform float arrival,drive,story;
      void main() {
        disc=uv;strength=weight;
        vec4 p=modelViewMatrix*vec4(position,1.);
        float head=smoothstep(.82,1.,weight);
        p.xy+=uv*(1.+.23*drive+.76*story)*(.027+.027*weight+.018*head+.038*arrival*head);
        p.z+=.011;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 disc;
      varying float strength;
      uniform float packet,arrival,drive;
      void main() {
        float r=length(disc);
        float tip=step(.999,strength);
        float intensity=max(packet*strength,arrival*tip);
        float edge=1.-smoothstep(.28,.49,r);
        float shine=1.-smoothstep(.065,.255,r);
        vec3 blue=mix(vec3(.005,.18,1.),vec3(.02,.69,1.),edge);
        blue=mix(blue,mix(vec3(.001,.55,.28),vec3(.01,1.,.72),edge),drive);
        vec3 ink=mix(blue,vec3(.85,1.,1.),shine);
        float glow=.21*(1.-smoothstep(.30,1.,r));
        gl_FragColor=vec4(ink,intensity*(glow+.78*edge));
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(g,material);
  mesh.frustumCulled=false;mesh.renderOrder=13;mesh.visible=false;
  return mesh;
}

export function createSignalFlow(root,name,fixed,moving) {
  const mesh=filament();
  mesh.name='转向指令-'+name;
  root.add(mesh);
  const points=[...fixed.map(()=>V()),...moving.slice(1)];
  const arc=new Float32Array(points.length),p=V();
  const positions=mesh.geometry.attributes.position;
  const uniforms=mesh.material.uniforms;
  return (matrix,cue)=>{
    mesh.visible=!!(cue?.packet || cue?.arrival);
    if(!mesh.visible)return;
    // During narration the projected pulse stays legible along the whole
    // cable, including the short run behind the suspension knuckle.
    mesh.material.depthTest=!cue.story;
    uniforms.story.value=cue.story?1:0;
    uniforms.drive.value=cue.drive?1:0;
    uniforms.packet.value=cue.packet;
    uniforms.arrival.value=cue.arrival;
    mesh.userData.progress=cue.progress;
    for(let i=0;i<fixed.length;i++)points[i].copy(fixed[i]).applyMatrix4(matrix);
    for(let i=1;i<points.length;i++)arc[i]=arc[i-1]+points[i].distanceTo(points[i-1]);
    const total=arc[points.length-1],head=cue.progress*total;
    // Trim the tail at the socket on departure and reel it into the
    // connector on arrival. There is no return journey on a signal lead.
    const tail=Math.min(head,(cue.story ? .50 : .27)*cue.packet);
    let upper=1;
    for(let i=0;i<COUNT;i++) {
      const distance=head-tail*(1-i/(COUNT-1));
      while(upper<points.length-1 && arc[upper]<distance)upper++;
      const start=arc[upper-1];
      p.lerpVectors(points[upper-1],points[upper],(distance-start)/Math.max(1e-8,arc[upper]-start));
      for(let j=0;j<4;j++)positions.setXYZ(4*i+j,p.x,p.y,p.z);
    }
    positions.needsUpdate=true;
  };
}
