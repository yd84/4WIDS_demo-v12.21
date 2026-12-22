import { T, V } from './vehicle-kit.js';
import { createArrowheads, ARROWS_PER_CABLE } from './vehicle-arrowheads.js';

// A continuous optical coating follows the real 12 mm radius HV cable.
// The transparent part outside that radius is a feather, not a second wire.
const SIDES=12, RADIUS=.012, EDGE=1.90;
const cos=[],sin=[];
for(let i=0;i<SIDES;i++) {
  cos.push(Math.cos(i*2*Math.PI/SIDES));
  sin.push(Math.sin(i*2*Math.PI/SIDES));
}

function lightGuide(count) {
  const geometry=new T.BufferGeometry(),index=[];
  for(let i=0;i<count-1;i++)for(let j=0;j<SIDES;j++){
    const a=i*SIDES+j,b=i*SIDES+(j+1)%SIDES;
    index.push(a,b,a+SIDES,b,b+SIDES,a+SIDES);
  }
  geometry.setIndex(index);
  for(const [name,n] of [['position',3],['normal',3],['axis',3],['run',1]]) {
    geometry.setAttribute(name,new T.BufferAttribute(new Float32Array(count*SIDES*n),n).setUsage(T.DynamicDrawUsage));
  }
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    uniforms:{phase:{value:0},direction:{value:1},powerLevel:{value:0},visibility:{value:0},lengthM:{value:1}},
    vertexShader:`
      attribute vec3 axis;
      attribute float run;
      uniform float lengthM;
      varying float along,across;
      void main(){
        vec4 view=modelViewMatrix*vec4(position,1.);
        vec3 right=cross(normalize(-view.xyz),normalMatrix*axis);
        across=${EDGE.toFixed(2)}*dot(normalMatrix*normal,right)/max(length(right),.001);
        along=run/lengthM;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      varying float along,across;
      uniform float phase,direction,powerLevel,visibility,lengthM;
      void main(){
        // A longer trailing gradient and a short, soft leading edge. Both
        // sides of the periodic join have the same slope and luminance.
        float t=12.5663706*(along-phase);
        float wave=.5+.5*cos(t+direction*.56*(1.-cos(t)));
        float crest=wave*wave*(.44+.56*wave);
        float side=abs(across);
        float centre=1.-smoothstep(.10,.93,side);
        float body=1.-smoothstep(.82,1.10,side);
        float aura=1.-smoothstep(.77,1.88,side);
        float draw=step(0.,direction);
        vec3 base=mix(vec3(.002,.295,.081),vec3(.77,.088,.004),draw);
        vec3 bright=mix(vec3(.021,.99,.36),vec3(1.,.445,.024),draw);
        vec3 ink=mix(base,bright,.26+wave*.12)*(.62+.38*centre);
        float glow=aura*(.064+.235*crest)*(.5+.5*powerLevel)*.57;
        // White tails wrap around the real cable. The same normalized
        // distance and phase place the arrowheads at the leading edges.
        float f=fract((along-phase)*${ARROWS_PER_CABLE.toFixed(1)}*direction+.74)-.74;
        float stem=1.-smoothstep(.159,.19,abs(f+.162));
        float dash=1.-smoothstep(.057,.092,abs(f+.535));
        float core=1.-smoothstep(.30,.55,side);
        float endpoint=smoothstep(.002,.024,lengthM*min(along,1.-along));
        ink=mix(ink,vec3(1.,1.,.94),core*max(dash,stem)*endpoint);
        gl_FragColor=vec4(mix(bright,ink,body),visibility*mix(glow,1.,body));
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=8;
  mesh.visible=false;
  return mesh;
}

export function createEnergyFlow(root,name,fixedCentres,movingCentres) {
  // Use one arc length coordinate from pack outlet to motor socket. The
  // flexible portion starts at the final ring of the sprung run.
  const route=[...fixedCentres.map(()=>V()),...movingCentres.slice(1)];
  const flow=lightGuide(route.length);
  flow.name='电能流-'+name;
  root.add(flow);
  const state=flow.userData,uniforms=flow.material.uniforms;
  state.phase=.1;state.power=0;
  const arc=new Float64Array(route.length);
  const placeArrows=createArrowheads(flow,route,arc,uniforms);
  const {position,normal,axis,run}=flow.geometry.attributes;
  const tangent=V(),u=V(),v=V(),n=V();
  function followWire(matrix) {
    for(let i=0;i<fixedCentres.length;i++)route[i].copy(fixedCentres[i]).applyMatrix4(matrix);
    let length=0;
    u.set(0,1,0);
    for(let i=0;i<route.length;i++){
      const p=route[i];
      if(i)length+=p.distanceTo(route[i-1]);
      arc[i]=length;
      tangent.subVectors(route[i+1]||p,route[i-1]||p).normalize();
      // Transport the cross-section through bends without twisting its seam.
      u.addScaledVector(tangent,-u.dot(tangent)).normalize();
      v.crossVectors(tangent,u);
      for(let j=0;j<SIDES;j++) {
        n.copy(u).multiplyScalar(cos[j]).addScaledVector(v,sin[j]);
        const k=i*SIDES+j,r=RADIUS*EDGE;
        position.setXYZ(k,p.x+r*n.x,p.y+r*n.y,p.z+r*n.z);
        normal.setXYZ(k,n.x,n.y,n.z);
        axis.setXYZ(k,tangent.x,tangent.y,tangent.z);
        run.setX(k,length);
      }
    }
    position.needsUpdate=normal.needsUpdate=axis.needsUpdate=run.needsUpdate=true;
    uniforms.lengthM.value=length;
  }
  return function update(frameMatrix,wheel,dt,showFlow=true) {
    const power=wheel.busPower,magnitude=Math.abs(power);
    state.power=power;
    flow.visible=showFlow&&magnitude>2;
    if(magnitude<=2)return;
    const direction=Math.sign(power),strength=Math.min(1,Math.sqrt(magnitude/350));
    const speed=.34+.49*strength;
    state.phase=T.MathUtils.euclideanModulo(state.phase+direction*Math.max(0,dt)*speed,1);
    // Keep phase live while a close-up hides this mesh and its arrows.
    if(!showFlow)return;
    uniforms.phase.value=state.phase;
    uniforms.direction.value=direction;
    uniforms.powerLevel.value=strength;
    uniforms.visibility.value=T.MathUtils.smoothstep(magnitude,2,12);
    followWire(frameMatrix);
    placeArrows();
  };
}

// A branch can be returning power while the pack still supplies suspension.
export function setPackLamp(material,power) {
  const sign=Math.abs(power)<6?0:Math.sign(power);
  material.color.setHex(sign>0?0xffaf37:sign<0?0x27d987:0x30483c);
  material.emissive.setHex(sign>0?0xff8a16:sign<0?0x0ac675:0x000000);
  material.emissiveIntensity=sign ? .3+.65*Math.min(1,Math.abs(power)/900) : 0;
}
