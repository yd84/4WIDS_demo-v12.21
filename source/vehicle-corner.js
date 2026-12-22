import {compact} from './quality.js';
// Each corner has three moving frames: suspension carrier, steerable yoke/stator and rolling rotor/tire.
import { T, V, mat, addMesh, box, cylinder, plate, bar, tube, group, bake } from './vehicle-kit.js';

import {cornerEnamel} from './corner-paint.js';
const TAU=2*Math.PI;

function revolved(parent, profile, material) {
  const mesh=new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r,z)),compact?24:48);
  mesh.rotateX(Math.PI/2);
  return addMesh(parent,mesh,material);
}

function faceRing(parent,inner,outer,depth,z,material) {
  if(compact)return revolved(parent,[[inner,z-depth/2],[outer,z-depth/2],[outer,z+depth/2],[inner,z+depth/2],[inner,z-depth/2]],material);
  return revolved(parent,[
    [inner,z-depth/2],[outer-.0015,z-depth/2],[outer,z-depth/2+.001],
    [outer,z+depth/2-.001],[outer-.0015,z+depth/2],[inner,z+depth/2],[inner,z-depth/2],
  ],material);
}

// Segmented circular covers leave genuine openings over the stationary windings.
function faceSector(parent,side,inner,outer,z,thickness,start,span,material) {
  const shape=new T.Shape();
  const end=start+span;
  shape.moveTo(outer*Math.cos(start),outer*Math.sin(start));
  shape.absarc(0,0,outer,start,end,false);
  shape.lineTo(inner*Math.cos(end),inner*Math.sin(end));
  shape.absarc(0,0,inner,end,start,true);
  shape.closePath();
  const bevel=.001;
  const geom=new T.ExtrudeGeometry(shape,{depth:thickness-2*bevel,bevelEnabled:!compact,
    bevelThickness:bevel,bevelSize:bevel,bevelSegments:1,curveSegments:compact?9:18});
  const mesh=addMesh(parent,geom,material,0,0,side*(z+bevel));
  if(side<0)mesh.rotation.y=Math.PI;
}

// One swept lug follows the crown and shoulder. Opposite rows are offset half a pitch.
function lugGeometry(side,pitch) {
  const sections=[[.004,.244,0],[.029,.245,-.011],[.060,.241,-.066],[.081,.232,-.117],[.092,.220,-.135]];
  if(compact)sections.splice(1,2);
  const rows=side>0?sections:[...sections].reverse();
  const pos=[],idx=[];
  for(const [axial,r,offset] of rows) {
    const half=pitch*(axial>.08?.27:.37);
    for(const [angle,rad] of [[offset-half,r-.009],[offset-half+.005,r],[offset+half-.005,r],[offset+half,r-.009]]) {
      pos.push(rad*Math.cos(angle),rad*Math.sin(angle),side*axial);
    }
  }
  for(let i=0;i<rows.length-1;i++)for(let k=0;k<4;k++) {
    const a=i*4+k,b=i*4+(k+1)%4;
    idx.push(a,b,b+4,a,b+4,a+4);
  }
  const last=4*(rows.length-1);
  idx.push(0,2,1,0,3,2,last,last+1,last+2,last,last+2,last+3);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setIndex(idx);
  const flat=geo.toNonIndexed();geo.dispose();flat.computeVertexNormals();
  return flat;
}

function makeTire(spin) {
  revolved(spin,[
    [.154,-.074],[.158,-.094],[.167,-.100],[.182,-.104],[.201,-.103],[.216,-.094],
    [.230,-.079],[.237,-.056],[.238,.056],[.230,.079],[.216,.094],[.201,.103],
    [.182,.104],[.167,.100],[.158,.094],[.154,.074],[.154,-.074]
  ],mat.rubber);
  // Sidewall bead/rim boundary is continuous on both sides.
  for(const side of [-1,1]) {
    faceRing(spin,.166,.172,.004,side*.100,mat.tread);
    const count=compact?26:40,pitch=TAU/count,geom=lugGeometry(side,pitch);
    const treads=new T.InstancedMesh(geom,mat.tread,count);
    const m=new T.Matrix4();
    for(let i=0;i<count;i++)treads.setMatrixAt(i,m.makeRotationZ((i+(side>0?.5:0))*pitch));
    // The 7 mm raised tread is smaller than a shadow texel. The tyre itself casts.
    treads.receiveShadow=true;spin.add(treads);
  }
}

function makeMotor(knuckle,spin,side,selected=false) {
  const finish=selected?cornerEnamel:mat.teal;
  // The exterior rotor bell and rim are attached to the rolling wheel. The windings sit on the stator.
  faceRing(spin,.145,.160,.169,0,mat.graphite);
  faceRing(spin,.143,.161,.010,side*.093,mat.edge);
  faceRing(spin,.132,.149,.016,side*.099,finish);
  cylinder(knuckle,.136,.138,[0,0,-side*.003],finish,'z',64);
  cylinder(knuckle,.127,.009,[0,0,side*.072],mat.inset,'z',64);
  for(let i=0;i<30;i++) {
    const a=i*TAU/30;
    const pole=box(knuckle,[.023,.014,.010],[.118*Math.cos(a),.118*Math.sin(a),side*.081],mat.copper,.003);
    pole.rotation.z=a-.13;
  }
  // An asymmetric inspection opening shows several stator poles instead of a wheel spoke pattern.
  if(selected) {
    // Two enameled lands and their shallow machined channel terminate at
    // the inspection opening; the fixed windings remain visible through it.
    faceSector(spin,side,.096,.113,.090,.012,.22,TAU-1.21,finish);
    faceSector(spin,side,.112,.119,.090,.0103,.22,TAU-1.21,mat.titanium);
    faceSector(spin,side,.118,.138,.090,.012,.22,TAU-1.21,finish);
  } else {
    faceSector(spin,side,.096,.138,.090,.012,.22,TAU-1.21,mat.ceramic);
  }
  faceSector(spin,side,.099,.133,.090,.008,.22+TAU-1.18,.16,mat.titanium);
  faceRing(spin,.085,.101,.011,side*.098,mat.edge);
  cylinder(spin,.092,.013,[0,0,side*.101],mat.titanium,'z',56);
  cylinder(spin,.067,.009,[0,0,side*.111],finish,'z',48);
  cylinder(spin,.035,.004,[0,0,side*.117],mat.graphite,'z',40);
  // The inspection port goes past the stationary copper poles. On the
  // selected unit a keyed axle cap gives a fixed reference at the centre.
  cylinder(selected?knuckle:spin,.021,.005,[0,0,side*.120],mat.edge,'z',32);
  if(selected) {
    box(knuckle,[.020,.0034,.0016],[.003,0,side*.123],mat.graphite,.0006);
    // Single pressed metal index on the rotating bell; follows actual wheel angle.
    const pip=box(spin,[.018,.0045,.002],[.115,0,side*.103],mat.edge,.001);
    pip.rotation.z=.04;
  }
  for(let i=0;i<6;i++) {
    const a=TAU*i/6+.12;
    cylinder(spin,.005,.004,[.080*Math.cos(a),.080*Math.sin(a),side*.110],mat.graphite,'z',6);
  }

  // The annular friction rotor rotates, while the caliper moves only with steering.
  faceRing(spin,.083,.140,.008,-side*.102,mat.edge);
  for(let i=0;i<3;i++) {
    faceSector(spin,-side,.069,.091,.095,.008,i*TAU/3,.90,mat.graphite);
  }
  cylinder(knuckle,.077,.027,[0,0,-side*.112],finish,'z',48);
  cylinder(knuckle,.055,.014,[0,0,-side*.131],mat.titanium,'z',40);
  const brake=box(knuckle,[.060,.080,.039],[-.117,.021,-side*.108],mat.graphite,.012);
  brake.rotation.z=-.16;
  const clamp=box(knuckle,[.046,.057,.016],[-.117,.019,-side*.131],mat.shell,.009);
  clamp.rotation.z=-.16;
  cylinder(knuckle,.018,.025,[-.127,.042,-side*.139],mat.graphite,'z',24);
  tube(knuckle,[[-.126,.041,-side*.15],[-.118,.080,-side*.146],[-.075,.115,-side*.140],[-.025,.119,-side*.14]],.0038,mat.inset);
}

function makeSteering(carrier,knuckle,side,selected=false) {
  const finish=selected?cornerEnamel:mat.teal;
  // The steering axis lies above the tread; the portal-shaped yoke and motor stator turn with the hub.
  const inner=-side;
  cylinder(knuckle,.048,.020,[0,.259,0],mat.graphite,'y',48);
  box(knuckle,[.065,.015,.151],[0,.257,inner*.067],mat.titanium,.007);
  for(const s of [-1,1]) {
    bar(knuckle,[s*.023,.252,inner*.126],[s*.033,.186,inner*.132],.015,mat.titanium);
    bar(knuckle,[s*.033,.186,inner*.132],[s*.021,.034,inner*.134],.015,mat.titanium);
  }
  box(knuckle,[.069,.070,.025],[0,.043,inner*.134],mat.titanium,.010);
  box(knuckle,[.046,.113,.016],[0,.116,inner*.138],finish,.007);
  for(const s of [-1,1]) cylinder(knuckle,.009,.010,[s*.025,.052,inner*.150],mat.graphite,'z',6);
  cylinder(carrier,.057,.020,[0,.276,0],mat.inset,'y',48);
  cylinder(carrier,.062,.022,[0,.296,0],finish,'y',48);
  cylinder(carrier,.049,.007,[0,.311,0],selected?finish:mat.edge,'y',48);
  // Keep the selected cap seated at the same base. Its raised lip avoids
  // coplanar pixels where the cover meets the cap in the overhead detail.
  cylinder(carrier,.034,selected ? .008 : .006,[0,selected ? .318 : .317,0],mat.graphite,'y',40);

  if(selected) {
    // Moving output flange and fixed keying notch provide a visible angular
    // reference at the interface between the actuator housing and yoke.
    cylinder(knuckle,.049,.006,[0,.265,0],mat.titanium,'y',48);
    const mark=box(knuckle,[.006,.005,.004],[0,.265,side*.049],mat.graphite,.001);
    mark.name='转向输出定位线';
    box(carrier,[.005,.008,.003],[0,.279,side*.057],mat.edge,.0008);
    for(let i=0;i<3;i++) {
      const a=.36+i*TAU/3;
      cylinder(carrier,.0032,.002,[.042*Math.cos(a),.3155,.042*Math.sin(a)],mat.edge,'y',6);
    }
  }
  // A local drive-by-wire controller bridges the yaw bearing and suspension lugs.
  // Socket mouth positions are shared with the two moving, centre-to-corner cable paths.
  const outline=[[-.061,.128],[.061,.128],[.068,.108],[.058,.043],[.040,.008],[-.040,.008],[-.058,.043],[-.068,.108]];
  const orient=outline.map(([x,z])=>[x,inner*z]);
  plate(carrier,orient,.267,.035,mat.graphite,.005);
  plate(carrier,orient,.301,.019,selected?finish:mat.ceramic,.006);
  box(carrier,[.089,.006,.039],[0,.322,inner*.090],mat.teal,.003);
  for(let i=-1;i<=1;i++)box(carrier,[.061,.003,.003],[0,.321,inner*(.116+i*.005)],mat.titanium,.001);
  const sockets=[
    {x:.023,y:.301,z:.151,r:.009,material:mat.signal},
    {x:-.023,y:.279,z:.165,r:.012,material:mat.power}
  ];
  for(const {x,y,z,r,material} of sockets) {
    const shoulder=z-.013;
    cylinder(carrier,r*1.41,shoulder-.124,[x,y,inner*(shoulder+.124)/2],mat.graphite,'z',6);
    cylinder(carrier,r*1.18,.006,[x,y,inner*(z-.010)],mat.edge,'z',16);
    cylinder(carrier,r*1.06,.007,[x,y,inner*(z-.0035)],material,'z',20);
  }
  // Both lugs stay on the inboard side of the wheel's swept volume at full steer.
  bar(carrier,[0,.287,inner*.138],[0,.220,inner*.181],.022,mat.titanium);
  for(const [y,z,extra] of [[.276,.157,0],[.220,.181,.029]]) {
    cylinder(carrier,.024,.065+extra,[-extra/2,y,inner*z],mat.graphite,'x',24);
    cylinder(carrier,.012,.071+extra,[-extra/2,y,inner*z],mat.edge,'x',6);
  }
}

export function buildCorner(carrier,knuckle,spin,side,selected=false) {
  makeTire(spin);
  if(!selected) {
    makeMotor(knuckle,spin,side);
    makeSteering(carrier,knuckle,side);
    return;
  }
  // Preserve the original transform hierarchy while giving the inspection
  // cameras selective access to complete, independently moving components.
  const hubStator=group(knuckle),hubRotor=group(spin),steerMotor=group(carrier),steerYoke=group(knuckle);
  hubStator.name='轮毂定子与固定轴端-左前';hubRotor.name='轮毂转子-左前';
  steerMotor.name='转向电机固定座-左前';steerYoke.name='转向输出节-左前';
  makeMotor(hubStator,hubRotor,side,true);
  makeSteering(steerMotor,steerYoke,side,true);
  for(const part of [hubStator,hubRotor,steerMotor,steerYoke])bake(part);
  return {hub:{anchor:knuckle,parts:[hubStator,hubRotor]},steer:{anchor:carrier,parts:[steerMotor,steerYoke]}};
}
