import {createAssistedArrow} from './assisted-arrow.js';
import {compact} from './quality.js';
import { T, V, mat, group, addMesh, bake, tube, box, between, cylinder } from './vehicle-kit.js';
import { buildCenter } from './vehicle-center.js';
import { buildCorner } from './vehicle-corner.js';
import { GRID, groundHeight, groundGradient } from './world.js';
import { forceFeedback } from './feedback.js';
import { createEnergyFlow, setPackLamp } from './vehicle-energy.js';
import { createChipSignal, createSignalFlow } from './vehicle-signal.js';
import { buildSuspensionMotor } from './suspension-motor.js';

// Four visible paired runs: each data jacket starts at a controller socket, and
// each power jacket starts at a battery outlet. Saddle clamps hold the two together.
function fixedHarness(frame, longitudinal, side) {
  const point=([x,y,z])=>[longitudinal*x,y,side*z];
  const signal=[
    [.159,.485,.122],[.203,.485,.146],[.292,.421,.187],
    [.454,.324,.249],[.562,.281,.195],[.639,.264,.152],
    [.698,.281,.199],[.748,.427,.337]
  ].map(point);
  const power=[
    [.325,.295,.146],[.371,.307,.150],[.403,.322,.185],
    [.454,.322,.217],[.562,.281,.165],[.639,.264,.122],
    [.700,.281,.169],[.748,.395,.337]
  ].map(point);
  function cable(points,radius,material) {
    const {path,tubularSegments}=tube(frame,points,radius,material).geometry.parameters;
    return path.getSpacedPoints(tubularSegments);
  }
  const powerCentres=cable(power,.012,mat.power);
  const signalCentres=cable(signal,.0085,mat.signal);
  for(const [x,y,z] of [[.562,.281,.180],[.639,.264,.137]]) {
    const clamp=box(frame,[.020,.032,.066],point([x,y,z]),mat.graphite,.007);
    clamp.rotation.y=-side*longitudinal*.32;
    const foot=box(frame,[.034,.018,.070],point([x,y-.019,z]),mat.titanium,.004);
    foot.rotation.y=clamp.rotation.y;
  }
  const branch=power[3];
  box(frame,[.035,.026,.028],branch,mat.graphite,.006);
  return { signal:V(...signal.at(-1)), power:V(...power.at(-1)),branch:V(...branch),powerCentres,signalCentres };
}

// Keep all rings in one reusable vertex buffer. Cubic tangents leave both
// glands in their own local frames while the unsprung socket follows wheel travel.
function flexibleCable(root,name,start,end,radius,material,side,signX,centres=null,tangents=null) {
  const along=compact?9:14,around=compact?5:8;
  if(centres)for(let i=0;i<=along;i++)centres.push(V());
  const geo=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array((along+1)*around*3),3);
  const normals=new T.BufferAttribute(new Float32Array(positions.array.length),3);
  positions.setUsage(T.DynamicDrawUsage);normals.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',positions);geo.setAttribute('normal',normals);
  const indices=[],cos=[],sin=[];
  for(let j=0;j<around;j++) {cos.push(Math.cos(j*2*Math.PI/around));sin.push(Math.sin(j*2*Math.PI/around));}
  for(let i=0;i<along;i++)for(let j=0;j<around;j++){
    const a=i*around+j,b=i*around+(j+1)%around;
    indices.push(a,b,a+around,b,b+around,a+around);
  }
  geo.setIndex(indices);
  const mesh=addMesh(root,geo,material);
  mesh.name=name;mesh.frustumCulled=false;
  const from=V(),to=V(),p1=V(),p2=V(),center=V(),axis=V(),tangent=V(),cross=V(),normal=V();
  mesh.userData.start=from;mesh.userData.end=to;
  const outward=tangents?.[0]||V(signX*.065,.017,side*.063);
  const approach=tangents?.[1]||V(-signX*.009,.013,-side*.047);
  const firstControl=start.clone().add(outward),lastControl=end.clone().add(approach);
  function update(frameMatrix,moduleMatrix) {
    from.copy(start).applyMatrix4(frameMatrix);p1.copy(firstControl).applyMatrix4(frameMatrix);
    to.copy(end).applyMatrix4(moduleMatrix);p2.copy(lastControl).applyMatrix4(moduleMatrix);
    for(let i=0;i<=along;i++) {
      const t=i/along,u=1-t;
      center.copy(from).multiplyScalar(u*u*u).addScaledVector(p1,3*u*u*t)
        .addScaledVector(p2,3*u*t*t).addScaledVector(to,t*t*t);
      if(centres)centres[i].copy(center);
      tangent.copy(from).multiplyScalar(-u*u).addScaledVector(p1,u*u-2*u*t)
        .addScaledVector(p2,2*u*t-t*t).addScaledVector(to,t*t).normalize();
      axis.set(1,0,0).addScaledVector(tangent,-tangent.x).normalize();
      cross.crossVectors(tangent,axis);
      for(let j=0;j<around;j++) {
        normal.copy(axis).multiplyScalar(cos[j]).addScaledVector(cross,sin[j]);
        const id=i*around+j;
        normals.setXYZ(id,normal.x,normal.y,normal.z);
        positions.setXYZ(id,center.x+radius*normal.x,center.y+radius*normal.y,center.z+radius*normal.z);
      }
    }
    positions.needsUpdate=true;normals.needsUpdate=true;
  }
  return update;
}

function cornerSuspension(root,frame,x,side,name,powerNode,selected) {
  // The two links join distinct positions on the sprung upright and carrier.
  const blades=[];
  for(const upper of [false,true]) {
    const sideX=upper?.040:-.023;
    const anchor=V(x+Math.sign(x)*sideX,upper?.351:.272,side*.345);
    const pin=V(0,upper?.276:.220,-side*(upper?.157:.181));
    const geom=new T.CylinderGeometry(upper?.024:.029,upper?.038:.045,1,12);
    geom.scale(1,1,.34);
    const link=addMesh(root,geom,upper?mat.graphite:mat.titanium);
    blades.push({anchor,pin,link});
    cylinder(frame,.021,.085,[anchor.x,anchor.y,anchor.z],mat.graphite,'x',20);
  }
  const actuator=buildSuspensionMotor(root,frame,x,side,name,selected);
  const cable=flexibleCable(root,'悬架供电支线-'+name,powerNode,actuator.connector,
    .0058,mat.power,side,Math.sign(x),null,[V(Math.sign(x)*.010,.030,side*.150),V(-.036,.005,side*.042)]);
  const a=V(),b=V(),lowerIn=V(),lowerOut=V();
  function update(frameMatrix,moduleMatrix) {
    for(const blade of blades) {
      const {anchor,pin,link}=blade;
      a.copy(anchor).applyMatrix4(frameMatrix);b.copy(pin).applyMatrix4(moduleMatrix);between(link,a,b);
      if(blade===blades[0]) {lowerIn.copy(a);lowerOut.copy(b);}
    }
    actuator.update(frameMatrix,lowerIn,lowerOut);
    cable(frameMatrix,actuator.motor.matrix);
  }
  return {update,detail:actuator.detail,upperMount:blades[1].anchor};
}

// One small patch follows the exact terrain triangles. Soft occlusion under
// the pack and four narrow tyre contact shadows are therefore continuous even
// on a crest. The contact darkens with load and disappears on wheel lift.
function createContactShade(scene){
  const cells=12,n=cells+1;
  const geo=new T.BufferGeometry(),index=[];
  const positions=new T.BufferAttribute(new Float32Array(n*n*3),3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',positions);
  for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
    const a=j*n+i;
    index.push(a,a+1,a+n+1,a,a+n+1,a+n);
  }
  geo.setIndex(index);
  const amber=new Float32Array(4),assist=new Float32Array(4),pack=new T.Vector4(),tyres=Array.from({length:4},()=>new T.Vector4()),loads=new Float32Array(4);
  const shade=new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    uniforms:{amber:{value:amber},assist:{value:assist},pack:{value:pack},tyres:{value:tyres},loads:{value:loads}},
    vertexShader:`varying vec2 at;
      void main(){at=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 at;
      uniform vec4 pack,tyres[4]; uniform float loads[4],amber[4],assist[4];
      vec2 local(vec4 pose){
        vec2 p=at-pose.xy;
        return vec2(dot(p,pose.zw),dot(p,vec2(-pose.w,pose.z)));
      }
      void main(){
        vec2 body=local(pack)*vec2(1.42,1.88);
        float shadow=.245*exp(-dot(body,body));
        float edge=0.,light=0.,aura=0.,helper=0.;
        for(int i=0;i<4;i++){
          vec2 wheel=local(tyres[i]);
          if(amber[i]+assist[i]>.004){
            float r=length(wheel*vec2(.85,1.07));
            float d=abs(r-.281);
            helper=max(helper,assist[i]*(1.-smoothstep(.008,.017,d)));
            edge=max(edge,amber[i]*(1.-smoothstep(.019,.030,d)));
            light=max(light,amber[i]*(1.-smoothstep(.004,.013,d)));
            aura=max(aura,amber[i]*(1.-smoothstep(.015,.111,d)));
          }
          vec2 wide=wheel*vec2(4.9,6.4),tight=wheel*vec2(12.,10.);
          shadow+=.29*exp(-dot(wide,wide))+.47*loads[i]*exp(-dot(tight,tight));
        }
        float a=min(shadow,.81);
        float mark=.26*aura+.73*edge;
        vec3 ink=mix(vec3(1.,.39,.012),vec3(1.,.89,.46),light);
        ink=mix(ink,vec3(.01,.81,.67),step(mark,helper));
        mark=max(mark,.85*helper);
        vec3 result=vec3(.075,.079,.087)*a*(1.-mark)+ink*mark;
        a=a*(1.-mark)+mark;
        gl_FragColor=vec4(result/max(.00001,a),a);
      }`
  });
  const mesh=new T.Mesh(geo,shade);mesh.frustumCulled=false;mesh.renderOrder=2;scene.add(mesh);
  mesh.name="轮端接地与附着提示";
  let x0=Infinity,y0=Infinity;
  return (state,originX,originY)=>{
    const x=(Math.round(state.X/GRID)-cells/2)*GRID,y=(Math.round(state.Y/GRID)-cells/2)*GRID;
    if(x!==x0||y!==y0){
      x0=x;y0=y;
      for(let j=0;j<n;j++)for(let i=0;i<n;i++)
        positions.setXYZ(j*n+i,i*GRID,groundHeight(x+i*GRID,y+j*GRID)+.0008,-j*GRID);
      positions.needsUpdate=true;
    }
    mesh.position.set(x-originX,0,originY-y);
    pack.set(state.X-x,y-state.Y,Math.cos(state.heading),-Math.sin(state.heading));
    for(let i=0;i<4;i++){
      amber[i]=state.driveCue?.amber[i]||0;
      // The chassis can hide the far-side arrow. Trace the same contact
      // patch as the warning ring, only during the recipient close-up.
      assist[i]=(state.driveCue?.recipients&(1<<i))&&state.wheels[i].Fx>0 ? state.driveCue.boost[i] : 0;
      const wheel=state.wheels[i],angle=state.heading+wheel.delta;
      tyres[i].set(wheel.X-x,y-wheel.Y,Math.cos(angle),-Math.sin(angle));
      loads[i]=Math.min(1,Math.sqrt(Math.max(0,wheel.Fz)/280));
    }
  };
}
function decalMaterial(options) {
  return new T.MeshBasicMaterial({depthWrite:false,transparent:true,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,toneMapped:false,...options});
}
function arrowGeometry(){
  const geo=new T.BufferGeometry();
  // X is normalized arrow length. Z is width in metres.
  geo.setAttribute('position',new T.Float32BufferAttribute([
    0,0,-.027, .72,0,-.027, .72,0,-.080, 1,0,0, .72,0,.080, .72,0,.027, 0,0,.027],3));
  geo.setIndex([0,5,1,0,6,5,2,4,3]);return geo;
}

export function createVehicle(scene) {
  const root=group(scene),frame=group(root);
  root.name='底盘横摆';frame.name='簧载平台';
  const packLamp=buildCenter(frame);
  const updateShade=createContactShade(scene);
  const arrowShape=arrowGeometry(), haloShape=new T.RingGeometry(.19,.211,40);
  haloShape.rotateX(-Math.PI/2);
  const corners=[],details={};
  for(const x of [.78,-.78]) for(const side of [-1,1]) {
    const name=(side<0?'左':'右')+(x>0?'前':'后'), signX=Math.sign(x);
    const carrier=group(root),knuckle=group(carrier),spin=group(knuckle);
    carrier.name='角模块支座-'+name;knuckle.name='转向节-'+name;spin.name='滚动转子-'+name;
    const selected=x>0 && side<0;
    const components=buildCorner(carrier,knuckle,spin,side,selected);
    bake(spin);bake(knuckle);bake(carrier);
    const fixed=fixedHarness(frame,signX,side);
    const movingCentres=[],signalTail=[];
    const wireUpdates=[
      flexibleCable(root,'信号支线-'+name,fixed.signal,V(.023,.301,-side*.151),.0085,mat.signal,side,signX,signalTail),
      flexibleCable(root,'动力支线-'+name,fixed.power,V(-.023,.279,-side*.165),.012,mat.power,side,signX,movingCentres)
    ];
    const energyFlow=createEnergyFlow(root,name,fixed.powerCentres,movingCentres);
    const signalFlow=createSignalFlow(root,name,fixed.signalCentres,signalTail);
    const suspension=cornerSuspension(root,frame,x,side,name,fixed.branch,selected);
    if(selected)Object.assign(details,components,{suspension:suspension.detail});
    const decal=group(scene);
    const arrow=addMesh(decal,arrowShape,decalMaterial({color:'#005e52',opacity:.96}));
    arrow.position.y=.008;arrow.renderOrder=3;arrow.castShadow=arrow.receiveShadow=false;
    const halo=addMesh(decal,haloShape,decalMaterial({color:'#a3c9b2',opacity:0}));
    halo.scale.set(1.15,1,.83);halo.position.y=.010;halo.renderOrder=3;halo.castShadow=halo.receiveShadow=false;
    const assist=createAssistedArrow(scene,name);
    corners.push({assist,carrier,knuckle,spin,x,z:side*.66,suspension,wireUpdates,energyFlow,signalFlow,decal,arrow,halo});
  }
  bake(frame);
  const chipSignal=createChipSignal(frame);
  const normal=V(),forward=V(),right=V(),basis=new T.Matrix4();
  const roadEuler=new T.Euler(0,0,0,'ZXY'),roadRotation=new T.Quaternion();
  function update(state,originX=0,originY=0,dt=0) {
    updateShade(state,originX,originY);
    const drive=state.driveCue;
    const showSignal=!state.suspensionFocus&&!state.turnFocus;
    const showEnergy=showSignal&&!state.tractionFocus;
    chipSignal(showSignal ? (drive?.chip.chip>0?drive.chip:state.steeringCue) : null);
    root.position.set(state.X-originX,0,originY-state.Y);root.rotation.y=state.heading;
    frame.position.y=state.z;frame.rotation.set(Math.atan(state.roll),0,Math.atan(state.pitch),'ZXY');frame.updateMatrix();
    // The model has no camber actuator; wheel centres follow their unsprung
    // state and the wheel plane follows the mean road bank/grade.
    roadRotation.setFromEuler(roadEuler.set(Math.atan(state.q),0,Math.atan(state.p),'ZXY'));
    for(let i=0;i<4;i++) {
      const c=corners[i],w=state.wheels[i];
      c.carrier.position.set(c.x,w.hubH,c.z);c.carrier.quaternion.copy(roadRotation);c.carrier.updateMatrix();
      c.knuckle.rotation.y=w.delta;c.spin.rotation.z=-w.angle;
      c.suspension.update(frame.matrix,c.carrier.matrix);
      for(const updateWire of c.wireUpdates)updateWire(frame.matrix,c.carrier.matrix);
      c.energyFlow(frame.matrix,w,dt,showEnergy);
      const signal=drive?.paths[i];
      c.signalFlow(frame.matrix,showSignal ? (signal?.packet||signal?.arrival?signal:state.steeringCue) : null);
      const grad=groundGradient(w.X,w.Y);
      normal.set(-grad.dx,1,grad.dy).normalize();
      const heading=state.heading+w.delta,hx=Math.cos(heading),hy=Math.sin(heading);
      forward.set(hx,grad.dx*hx+grad.dy*hy,-hy).normalize();
      right.crossVectors(forward,normal).normalize();
      basis.makeBasis(forward,normal,right);c.decal.quaternion.setFromRotationMatrix(basis);
      c.decal.position.set(w.X-originX,w.h+.005,originY-w.Y);
      const feedback=forceFeedback(w.Fx,w.vLong);
      const length=Math.min(1.15,Math.abs(w.Fx)/90);
      const boost=feedback.kind===1&&w.Fx>0?drive?.boost[i]||0:0;
      const follow=!!(drive?.recipients&(1<<i))&&feedback.kind===1&&w.Fx>0;
      const highlighted=c.assist(boost,w,heading,length,originX,originY,follow);
      c.arrow.visible=feedback.visible&&!highlighted;
      if(c.arrow.visible){
        c.arrow.scale.x=length;c.arrow.rotation.y=w.Fx<0?Math.PI:0;
        c.arrow.material.color.set(feedback.color);
      }
      c.halo.visible=w.activity>.05;if(c.halo.visible)c.halo.material.opacity=Math.min(.42,w.activity*.44);
    }
    setPackLamp(packLamp,state.packPower);
  }
  // The comparison plane goes through the four real upper linkage pins.
  return {update,details,frame,upperMounts:corners.map(c=>c.suspension.upperMount)};
}
