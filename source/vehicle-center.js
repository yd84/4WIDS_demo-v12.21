// Sprung centre assembly. Local +X is the nose, +Y is up, +Z is right.
import {T,V,mat,addMesh,box,cylinder,plate} from './vehicle-kit.js';

function clippedRect(rx,rz,cutX,cutZ) {
  return [[-rx+cutX,-rz],[rx-cutX,-rz],[rx,-rz+cutZ],[rx,rz-cutZ],
    [rx-cutX,rz],[-rx+cutX,rz],[-rx,rz-cutZ],[-rx,-rz+cutZ]];
}

function deckStrip(frame,x1,z1,x2,z2,y,width,depth,material) {
  const strip=box(frame,[Math.hypot(x2-x1,z2-z1),depth,width],
    [(x1+x2)/2,y,(z1+z2)/2],material,0);
  strip.rotation.y=-Math.atan2(z2-z1,x2-x1);
}

// A variable-section leaf carries loads to each module. Its flattened roots enter
// the battery tray and its end lugs carry the local suspension, leaving open air
// between all four modules. There is no axle or perimeter frame.
function supportLeaf(frame,end,side) {
  const sections=[
    [.115,.096,.226,.115,.028], [.255,.150,.251,.103,.023],
    [.410,.175,.271,.068,.021], [.510,.172,.284,.058,.020],
    [.615,.122,.239,.039,.020], [.678,.125,.242,.034,.019],
    [.729,.206,.283,.033,.022], [.780,.324,.326,.034,.026],
  ];
  // Octagonal section with narrow edge radii and broad satin upper facets.
  const profile=[[-1,-.37],[-.83,-.87],[-.53,-1],[.66,-.95],
    [.94,-.64],[1,.16],[.80,.73],[.48,.96],[-.44,1],[-.86,.73],[-1,.36]];
  const points=[],index=[];
  sections.forEach(([ax,az,cy,w,h],j)=>{
    const prev=sections[Math.max(0,j-1)],next=sections[Math.min(sections.length-1,j+1)];
    const tx=end*(next[0]-prev[0]),tz=side*(next[1]-prev[1]),length=Math.hypot(tx,tz);
    const nx=-tz/length,nz=tx/length;
    profile.forEach(([u,v])=>points.push(end*ax+u*w*nx,cy+h*v,side*az+u*w*nz));
  });
  const n=profile.length;
  for(let j=0;j<sections.length-1;j++)for(let i=0;i<n;i++){
    const a=j*n+i,b=j*n+(i+1)%n;
    index.push(a,a+n,b,b,a+n,b+n);
  }
  for(let i=1;i<n-1;i++){
    index.push(0,i,i+1);
    const k=n*(sections.length-1);index.push(k,k+i+1,k+i);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setIndex(index);geo.computeVertexNormals();addMesh(frame,geo,mat.shell);

  // The outer terminal carries the two wishbone pivots only. The actuator
  // is supported by a separate pair of inboard ribs along this beam.
  const x=end*.78,z=side*.345;
  const outline=[[-.064,.353],[-.040,.368],[.044,.370],[.062,.353],
    [.057,.338],[.014,.309],[-.010,.264],[-.033,.256],[-.051,.276]];
  for(const ear of [-1,1]) {
    const shape=new T.Shape(outline.map(([a,b])=>new T.Vector2(x+end*a,b)));
    const g=new T.ExtrudeGeometry(shape,{depth:.006,bevelEnabled:true,bevelSegments:2,bevelSize:.003,bevelThickness:.0015});
    addMesh(frame,g,mat.titanium,0,0,z+ear*.014-.003);
  }
  for(const [offset,height,r] of [[.040,.351,.016],[-.023,.272,.015]]) {
    cylinder(frame,r,.041,[x+end*offset,height,z],mat.graphite,'z',20);
    cylinder(frame,r*.56,.005,[x+end*offset,height,z-side*.022],mat.edge,'z',6);
  }
}

// The pack is read from both side views and the normal rear driving camera.
// Its two raised shoulders leave the ECU tray and its four signal connectors clear.
const packEnamel=new T.MeshStandardMaterial({color:'#436f5c',metalness:.24,roughness:.42});
const packLid=new T.MeshStandardMaterial({color:'#81aa95',metalness:.30,roughness:.46});
const packInk=new T.MeshStandardMaterial({color:'#f1f0d9',metalness:.05,roughness:.52});

function batteryStamp(frame,origin,u,v,width,ink) {
  // Permanent battery pictogram. The lightning inset identifies the energy
  // store even at standstill and does not imply a measured state of charge.
  const border=new T.Shape();
  border.moveTo(-.49,-.215);border.lineTo(.38,-.215);border.lineTo(.44,-.155);
  border.lineTo(.44,-.087);border.lineTo(.52,-.087);border.lineTo(.52,.087);
  border.lineTo(.44,.087);border.lineTo(.44,.155);border.lineTo(.38,.215);
  border.lineTo(-.49,.215);border.closePath();
  const cut=new T.Path();
  cut.moveTo(-.429,-.152);cut.lineTo(-.429,.152);cut.lineTo(.353,.152);
  cut.lineTo(.379,.127);cut.lineTo(.379,-.127);cut.lineTo(.353,-.152);cut.closePath();
  border.holes.push(cut);
  const bolt=new T.Shape([[-.045,.133],[.112,.133],[.025,.025],[.143,.025],
    [-.089,-.136],[-.029,-.018],[-.160,-.018]].map(([x,y])=>new T.Vector2(x,y)));
  const geom=new T.ShapeGeometry([border,bolt]);
  const orient=new T.Matrix4().makeBasis(u,v,V().crossVectors(u,v));
  geom.scale(width,width,1).applyMatrix4(orient);
  addMesh(frame,geom,ink,...origin);
}

function battery(frame) {
  // One lens material for the pack. The caller animates its emission with
  // the sum of the four motor powers; cell housings and markings stay passive.
  const flowLens=new T.MeshStandardMaterial({color:'#243830',emissive:0,
    emissiveIntensity:0,roughness:.29,metalness:.05,toneMapped:false});
  // The lower tray carries the full pack width; the recessed corner cuts
  // expose the four diagonal HV glands and the starting points of their lines.
  const outline=clippedRect(.343,.325,.133,.209);
  plate(frame,outline,.135,.028,mat.graphite,.010);
  plate(frame,clippedRect(.335,.318,.129,.205),.160,.013,mat.edge,.004);

  // Central cassette supports the computer on its own deck. Side cassettes
  // extend above this deck to present actual cell volume in the top view.
  const central=clippedRect(.343,.142,.043,.033);
  plate(frame,central,.171,.141,packEnamel,.009);
  plate(frame,central,.312,.014,mat.graphite,.003);
  for(const side of [-1,1]) {
    const plan=[[-.293,.150],[-.286,.182],[-.210,.310],[-.187,.321],
      [.187,.321],[.210,.310],[.286,.182],[.293,.150]]
      .map(([x,z])=>[x,side*z]);
    plate(frame,plan,.171,.167,packEnamel,.008);
    plate(frame,plan,.337,.009,mat.inset,.002);
    plate(frame,plan,.346,.033,packLid,.006);
    // Recessed side-service channel and visible contact bridge terminate on
    // the housing, leaving the existing four orange outlet sockets distinct.
    box(frame,[.238,.033,.006],[0,.251,side*.327],mat.inset,.003);
    box(frame,[.163,.010,.005],[0,.251,side*.332],mat.copper,.002);
    box(frame,[.180,.006,.020],[0,.380,side*.302],mat.inset,.002);
    box(frame,[.167,.005,.012],[0,.384,side*.302],flowLens,.002);
    const labelAxis=V(side,0,0), labelUp=V(0,0,-side);
    batteryStamp(frame,[0,.3798,side*.240],labelAxis,labelUp,.202,mat.inset);
    for(const end of [-1,1]) {
      box(frame,[.029,.008,.040],[end*.170,.382,side*.237],mat.graphite,.002);
      box(frame,[.014,.009,.027],[end*.170,.388,side*.237],mat.copper,.002);
    }
  }
  // Rear repeat of the same live indicator above a permanent battery mark.
  box(frame,[.005,.090,.190],[-.352,.243,0],mat.inset,.002);
  batteryStamp(frame,[-.355,.243,0],V(0,0,1),V(0,1,0),.170,packInk);
  box(frame,[.006,.018,.165],[-.351,.295,0],mat.inset,.002);
  box(frame,[.004,.010,.152],[-.355,.295,0],flowLens,.001);
  return flowLens;
}

// Glands are modelled from their cable exit backwards so the moving harnesses
// and the fixed power / data connectors meet at a single agreed point.
function outlet(frame,end,side,signal) {
  const pos=signal?V(end*.159,.485,side*.122):V(end*.325,.295,side*.146);
  const axis=V(end*.82,0,side*.57).normalize();
  const orientation=new T.Quaternion().setFromUnitVectors(V(0,1,0),axis);
  const finish=signal?mat.signal:mat.power;
  const scale=signal?.81:1;
  function ring(distance,radius,length,material,sides) {
    const p=pos.clone().addScaledVector(axis,-distance*scale);
    const mesh=cylinder(frame,radius*scale,length*scale,p.toArray(),material,'y',sides);
    mesh.quaternion.copy(orientation);
  }
  ring(.031,.027,.034,mat.inset,12);
  ring(.017,.023,.014,finish,12);
  ring(.006,.016,.009,mat.graphite,20);
  ring(.002,.013,.005,finish,20);
}

// Engraving on the physical compute package. Text faces a viewer standing behind
// the vehicle. Small etched strokes remain sharp under the normal camera zoom.
function markECU(frame) {
  function stroke(j,path) {
    const y=.5326;
    for(let i=1;i<path.length;i++) {
      const [a,b]=path[i-1],[c,d]=path[i];
      deckStrip(frame,-.020+b*.038,-.046+j*.033+a*.025,
        -.020+d*.038,-.046+j*.033+c*.025,y,.0027,.0010,mat.edge);
    }
  }
  // E has a separate centre bar. C and U each use one continuous stroke.
  stroke(0,[[.92,.94],[.16,.94],[.09,.89],[.09,.12],[.16,.07],[.92,.07]]);
  stroke(0,[[.09,.50],[.79,.50]]);
  stroke(1,[[.89,.86],[.75,.94],[.24,.94],[.09,.78],[.09,.22],[.24,.07],[.75,.07],[.89,.16]]);
  stroke(2,[[.09,.94],[.09,.29],[.11,.20],[.18,.13],[.28,.085],[.40,.07],
    [.60,.07],[.72,.085],[.82,.13],[.89,.20],[.91,.29],[.91,.94]]);
}

function computeUnit(frame) {
  // Raised PCB on insulated mounts; the air gap makes control and power layers
  // readable in the default low rear view as well as in plan.
  for(const end of [-1,1])for(const side of [-1,1]) {
    const x=end*.136,z=side*.088;
    cylinder(frame,.020,.017,[x,.333,z],mat.graphite,'y',16);
    cylinder(frame,.012,.108,[x,.395,z],mat.titanium,'y',12);
    cylinder(frame,.018,.012,[x,.450,z],mat.inset,'y',16);
  }
  plate(frame,clippedRect(.195,.146,.051,.038),.449,.013,mat.graphite,.004);
  plate(frame,clippedRect(.196,.146,.050,.038),.463,.010,mat.pcb,.002);
  // Square package and a chamfered heat spreader, surrounded by four banks
  // of solder lands. The dark package stays visible around its metal lid.
  box(frame,[.201,.022,.191],[0,.485,0],mat.inset,.005);
  box(frame,[.181,.022,.167],[0,.505,0],mat.graphite,.007);
  plate(frame,clippedRect(.079,.074,.010,.008),.516,.016,mat.teal,.003);
  cylinder(frame,.004,.001,[-.065,.5328,-.060],mat.copper,'y',12);
  markECU(frame);
  for(const end of [-1,1]) {
    for(let j=-4;j<=4;j++) {
      box(frame,[.021,.0038,.006],[end*.104,.475,j*.017],mat.copper,0);
      box(frame,[.006,.0038,.020],[j*.017,.475,end*.101],mat.copper,0);
    }
    // Two small surface-mount components flank the central processor.
    for(const side of [-1,1]) {
      box(frame,[.029,.009,.015],[end*.142,.478,side*.057],mat.inset,.001);
      for(const tip of [-1,1])box(frame,[.004,.008,.015],[end*.142+tip*.014,.478,side*.057],mat.titanium,0);
    }
  }
  for(const end of [-1,1])for(const side of [-1,1]){
    // Short visible copper routes between the chip lands and the four sockets.
    const h=.4736;
    deckStrip(frame,end*.111,side*.073,end*.121,side*.073,h,.003,.001,mat.copper);
    deckStrip(frame,end*.121,side*.073,end*.150,side*.103,h,.003,.001,mat.copper);
    outlet(frame,end,side,true);
  }
}

function sensorNose(frame) {
  // A single forward-facing sensing tongue, with a narrowing positive-X profile.
  // Its white upper plane and dark camera slit read from the side and from above.
  const nose=[[.205,-.113],[.347,-.127],[.480,-.086],[.604,-.031],[.625,-.016],
    [.625,.016],[.604,.031],[.480,.086],[.347,.127],[.205,.113]];
  plate(frame,nose,.324,.040,mat.graphite,.008);
  plate(frame,nose.map(([x,z])=>[x-.003,z*.98]),.364,.019,mat.ceramic,.005);
  const arrow=[[.437,-.065],[.523,-.011],[.529,0],[.523,.011],[.437,.065],[.455,0]];
  plate(frame,arrow,.383,.0024,mat.teal,.0005);
  for(const s of [-1,1]){
    const win=box(frame,[.086,.017,.007],[.513,.347,s*.075],mat.glass,.003);
    win.rotation.y=s*.405;
  }
}

export function buildCenter(frame) {
  for(const end of [-1,1])for(const side of [-1,1])supportLeaf(frame,end,side);
  const powerIndicator=battery(frame);
  for(const end of [-1,1])for(const side of [-1,1])outlet(frame,end,side,false);
  computeUnit(frame);
  sensorNose(frame);
  return powerIndicator;
}
