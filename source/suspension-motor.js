import {compact} from './quality.js';
import { T, V, mat, group, addMesh, bake, box, cylinder, between } from './vehicle-kit.js';
import {cornerEnamel} from './corner-paint.js';
import { linkage as k, rockerAngle } from './suspension-linkage.js';

const housingAlloy=new T.MeshStandardMaterial({color:'#a29372',metalness:.58,roughness:.36});
const machined=new T.MeshStandardMaterial({color:'#e3dac7',metalness:.65,roughness:.28});
const shaftFinish=new T.MeshStandardMaterial({color:'#c6dadd',metalness:.65,roughness:.24});
const five=Math.PI*2/5, phase=Math.PI/2;
const caseRadius=.062, nose=.166, eyeShoulder=.026;
const plainRod=new T.CylinderGeometry(1,1,1,compact?8:16);

// Every side is a separate plane. End bevels share the same five corner rays.
function pentagon(parent,bottom,top,r0,r1,material) {
  const primitive=new T.CylinderGeometry(r1,r0,top-bottom,5,1,false,phase);
  const flat=primitive.toNonIndexed(); primitive.dispose();
  flat.computeVertexNormals();
  return addMesh(parent,flat,material,0,(bottom+top)/2,0);
}

// A forged rib with its thickness normal to the triangle plane.
function gusset(parent,a,b,c,thickness,material) {
  const u=V().subVectors(b,a).normalize(),ac=V().subVectors(c,a);
  const n=V().crossVectors(u,ac).normalize(),v=V().crossVectors(n,u);
  const profile=new T.Shape([new T.Vector2(0,0),new T.Vector2(a.distanceTo(b),0),
    new T.Vector2(ac.dot(u),ac.dot(v))]);
  const g=new T.ExtrudeGeometry(profile,{depth:thickness,bevelEnabled:true,
    bevelSize:.003,bevelThickness:.0025,bevelSegments:compact?1:2});
  g.translate(0,0,-thickness/2).applyMatrix4(new T.Matrix4().makeBasis(u,v,n).setPosition(a));
  return addMesh(parent,g,material);
}

function installMounts(frame,end,side,top) {
  const p=(x,y,z)=>V(end*x,y,side*z);
  // Broad shoulders rise from the structural leaf on either side of a captured
  // spherical eye. The top pin is transverse to the actuator's rest axis.
  const cross=p(.84,0,-.55).normalize(), boltAxis=V(0,1,0);
  for(const gap of [-.032,.032]){
    const eye=top.clone().addScaledVector(cross,gap);
    const heel=p(.403,.274,.169).addScaledVector(cross,gap);
    const toe=p(.472,.285,.143).addScaledVector(cross,gap);
    const knee=p(.486,.445,.171).addScaledVector(cross,gap);
    gusset(frame,heel,toe,knee,.012,mat.shell);
    gusset(frame,toe,eye,knee,.012,mat.shell);
  }
  const bolt=cylinder(frame,.014,.087,top.toArray(),mat.graphite,'y',20);
  bolt.quaternion.setFromUnitVectors(boltAxis,cross);
  const nut=cylinder(frame,.0095,.093,top.toArray(),machined,'y',6);
  nut.quaternion.copy(bolt.quaternion);
  const centre=p(k.pivotX,k.pivotY,k.pivotZ);
  for(const dx of [-.017,.017]) {
    const O=centre.clone();O.x+=dx;
    gusset(frame,p(k.pivotX+dx,.252,.136),p(k.pivotX+dx,.234,.105),O,.011,mat.titanium);
  }
  cylinder(frame,.016,.061,centre.toArray(),mat.graphite,'x',24);
  cylinder(frame,.0095,.065,centre.toArray(),machined,'x',6);
}

export function buildSuspensionMotor(root,frame,x,side,name,selected=false) {
  const end=Math.sign(x),top=V(end*k.upperX,k.upperY,side*k.upperZ);
  const pedestal=selected?group(frame):frame;
  installMounts(pedestal,end,side,top);
  if(selected){pedestal.name='主动悬架固定支架-左前';bake(pedestal);}
  const finish=selected?cornerEnamel:housingAlloy;
  const motor=group(root),housing=group(motor),foot=group(motor);
  motor.name='主动悬架电机-'+name;
  housing.name='五边形壳体-'+name;
  foot.name='推杆总成-'+name;
  addMesh(housing,new T.SphereGeometry(.021,compact?8:16,compact?5:10),mat.graphite);
  box(housing,[.033,.068,.030],[0,.031,0],mat.graphite,.006);
  pentagon(housing,.048,.057,.032,.047,machined);
  pentagon(housing,.057,.064,.047,caseRadius*.94,mat.graphite);
  pentagon(housing,.064,.071,caseRadius*.94,caseRadius,finish);
  pentagon(housing,.071,.140,caseRadius,caseRadius,finish);
  pentagon(housing,.140,.147,caseRadius,caseRadius*.94,finish);
  pentagon(housing,.147,.153,caseRadius*.95,caseRadius*.95,mat.inset);
  pentagon(housing,.153,.159,caseRadius*.93,.049,machined);
  cylinder(housing,.032,.007,[0,.1625,0],mat.graphite,'y',24);
  // Small axial ribs break the silhouette without replacing the flat faces.
  const apothem=caseRadius*Math.cos(five/2);
  for(let i=0;i<5;i++) {
    const a=phase+(i+.5)*five, s=Math.sin(a),c=Math.cos(a);
    const strip=box(housing,[.020,.054,.0028],[s*apothem,.105,c*apothem],machined,.001);
    strip.rotation.y=a;
    cylinder(housing,.0035,.003,[.043*s,.160,.043*c],mat.graphite,'y',6);
  }
  // The supply connector lies on the inboard face toward its chassis junction.
  const socket=V(-.043,.084,side*.045);
  const socketAxis=V(-.55,0,side*.835).normalize();
  const gland=cylinder(housing,.009,.025,socket.toArray(),mat.power,'y',12);
  gland.quaternion.setFromUnitVectors(V(0,1,0),socketAxis);
  const connector=socket.clone().addScaledVector(socketAxis,.010);
  const guide=addMesh(motor,plainRod,machined);
  const scraper=cylinder(motor,.024,.005,[0,0,0],mat.graphite,'y',24);
  const rod=addMesh(motor,plainRod,shaftFinish);
  rod.name='推杆工作面-'+name;
  const pin=cylinder(root,.012,.052,[0,0,0],mat.titanium,'x',16);
  const perch=[0,1].map(()=>addMesh(root,new T.CylinderGeometry(1,.95,1,8),mat.titanium));
  // The distal spherical bearing is captured by a cross-pin on the lower arm.
  addMesh(foot,new T.SphereGeometry(.020,compact?8:16,compact?5:10),mat.graphite);
  cylinder(foot,.016,.026,[0,-.018,0],machined,'y',20);
  bake(housing);bake(foot);

  // This plate pivots about the chassis' longitudinal axis. Two distinct
  // holes connect the actuator eye and the rigid lower-arm pushrod.
  const rocker=group(root),axle=V(end*k.pivotX,k.pivotY,side*k.pivotZ);
  rocker.name='悬架摇臂-'+name;
  const inHole=V(0,k.inputRadius*Math.sin(k.inputAngle),side*k.inputRadius*Math.cos(k.inputAngle));
  const outHole=V(0,k.outputY,side*k.outputZ),zero=V();
  for(const xp of [-.009,.009]) {
    const off=V(xp,0,0);
    gusset(rocker,off,inHole.clone().add(off),outHole.clone().add(off),.005,mat.titanium);
  }
  for(const hole of [zero,inHole,outHole]){
    cylinder(rocker,.016,.034,hole.toArray(),mat.graphite,'x',16);
    cylinder(rocker,.008,.039,hole.toArray(),machined,'x',6);
  }
  bake(rocker);
  const pushrod=addMesh(root,plainRod,mat.graphite);
  pushrod.name='悬架推杆-'+name;
  const a=V(),b=V(),axis=V(),fore=V(),normal=V(),basis=new T.Matrix4(),tabBase=V(),tabTop=V();
  const inv=new T.Matrix4(),rockerLocal=new T.Matrix4(),ref=V(),from=V();
  function update(frameMatrix,lowerIn,lowerOut) {
    a.copy(top).applyMatrix4(frameMatrix);
    fore.setFromMatrixColumn(frameMatrix,0).normalize();
    axis.subVectors(lowerOut,lowerIn).normalize();
    normal.crossVectors(axis,fore).multiplyScalar(side).normalize();
    b.lerpVectors(lowerIn,lowerOut,k.wheelFraction);
    tabTop.copy(b).addScaledVector(normal,k.clevisRaise);
    for(let i=0;i<2;i++) {
      tabBase.copy(b).addScaledVector(axis,i===0?-.024:.024);
      between(perch[i],tabBase,tabTop,.010);
    }
    b.copy(tabTop);
    pin.position.copy(b).addScaledVector(fore,-end*k.clevisInset*.5);
    pin.quaternion.setFromRotationMatrix(frameMatrix);
    b.addScaledVector(fore,-end*k.clevisInset);
    // A spherical joint at each end of a fixed-length pushrod determines
    // the angle. Resolve the same assembly branch at rest and throughout travel.
    ref.copy(b).applyMatrix4(inv.copy(frameMatrix).invert());
    const theta=rockerAngle(end*ref.x,ref.y,side*ref.z);
    rockerLocal.makeRotationX(-side*theta).setPosition(axle);
    rocker.matrix.multiplyMatrices(frameMatrix,rockerLocal);
    rocker.matrix.decompose(rocker.position,rocker.quaternion,rocker.scale);
    from.copy(inHole).applyMatrix4(rocker.matrix);between(pushrod,from,b,.0105);
    b.copy(outHole).applyMatrix4(rocker.matrix);
    axis.subVectors(b,a);
    const length=axis.length();axis.multiplyScalar(1/length);
    fore.set(end*.84,0,-side*.55).transformDirection(frameMatrix);
    normal.crossVectors(fore,axis).normalize();fore.crossVectors(axis,normal);
    basis.makeBasis(fore,axis,normal);
    motor.position.copy(a);motor.quaternion.setFromRotationMatrix(basis);motor.updateMatrix();
    foot.position.y=length;
    const shoulder=length-eyeShoulder;
    const exposed=Math.max(0,shoulder-nose);
    // Two nested stages each fit inside the fixed can at full bump.
    const outer=.47*exposed,inner=exposed-outer;
    guide.position.y=nose+.5*outer;guide.scale.set(.023,outer,.023);
    scraper.position.y=nose+outer;
    rod.position.y=nose+outer+.5*inner;rod.scale.set(.016,inner,.016);
    motor.userData.eyeLength=length;motor.userData.extension=exposed;
  }
  return {motor,connector,update,detail:selected?{motor,guide,scraper,rod,foot}:null};
}
