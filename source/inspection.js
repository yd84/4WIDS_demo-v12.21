import {T,V,group,box,cylinder,plate,addMesh,bake} from './vehicle-kit.js';
import {linkage as k} from './suspension-linkage.js';
import {m,ring} from './finishes.js';

function label(el,text){if(el.textContent!==text)el.textContent=text;}

// A thin arc spans exactly the measured angle from the fixed zero line.
// Update the vertices in place so slow steering is continuous near zero.
function angleArc(scene){
  const n=32,g=new T.RingGeometry(.083,.089,n);
  const attr=g.attributes.position;
  const arc=addMesh(scene,g,m.active);arc.name='相对零位的转角';
  arc.rotation.x=-Math.PI/2;arc.position.y=.319;
  return angle=>{
    arc.visible=Math.abs(angle)>.0001;
    const span=Math.abs(angle),start=Math.min(0,angle);
    for(let j=0;j<=1;j++)for(let i=0;i<=n;i++){
      const a=start+span*i/n,r=j ? .089 : .083;
      attr.setXYZ(j*(n+1)+i,r*Math.cos(a),r*Math.sin(a),0);
    }
    attr.needsUpdate=true;
  };
}
export function steeringSection(scene,ref){
  const fixed=group(scene),output=group(scene);
  fixed.name='转向固定刻环';output.name='转向输出指向标';
  ring(fixed,0,.068,.244,.293,m.sleeve,.004);
  ring(fixed,.057,.071,.292,.304,m.body,.002);
  ring(fixed,.054,.060,.302,.305,m.joint);
  ring(output,0,.0545,.300,.307,m.face,.002);
  ring(output,.050,.054,.307,.308,m.body,.0004);
  // Keep the output arm behind the index, including at full steering lock.
  plate(output,[[.038,.032],[.023,.118],[-.023,.118],[-.038,.032]],.250,.025,m.body,.003);
  for(const side of [-1,1]){
    box(output,[.012,.043,.029],[side*.019,.244,.116],m.sleeve,.002);
  }
  cylinder(output,.012,.052,[0,.226,.116],m.recess,'x',32);
  plate(output,[[-.012,-.006],[.057,-.0045],[.057,-.011],[.080,0],[.057,.011],[.057,.0045],[-.012,.006]],.310,.003,m.active,.0004);
  ring(output,0,.013,.307,.315,m.index,.0009);
  ring(output,0,.005,.315,.316,m.edge);
  // Five-degree ticks have three lengths. The zero index sits outside the
  // moving purple arc so both remain visible at straight ahead.
  const degree = Math.PI / 180;
  ring(fixed,.085,.0873,.315,.316,m.joint,.0001,Math.PI/2-70*degree,140*degree);
  for (let degrees=-70; degrees<=70; degrees+=5) {
    const angle=degrees*degree;
    const major=degrees%15===0;
    let length=.0054, width=.0021;
    if (major) { length=.0093; width=.0029; }
    if (degrees===0) { length=.014; width=.004; }
    const radius=.089+length/2;
    const tick=box(fixed,[length,.0014,width],
      [radius*Math.cos(angle),.316,-radius*Math.sin(angle)],major ? m.joint : m.tick,0);
    tick.rotation.y=angle;
  }
  bake(fixed);bake(output);
  const showAngle=angleArc(scene),el=document.getElementById('detail-angle');
  const rel=new T.Matrix4(),v=V();
  return {anchor:ref.anchor,sync(inverse){
    rel.multiplyMatrices(inverse,ref.parts[1].matrixWorld);
    v.setFromMatrixColumn(rel,0);
    const angle=Math.atan2(-v.z,v.x);
    output.rotation.y=angle;showAngle(angle);
    const n=Math.round(angle*1800/Math.PI);
    label(el,n?(n>0?'左 ':'右 ')+(Math.abs(n)/10).toFixed(1)+'°':'0.0°');
  }};
}

const neutral=Math.hypot(k.pivotX-k.upperX,k.pivotY+k.outputY-k.upperY,k.pivotZ+k.outputZ-k.upperZ);
function eye(parent,sign){
  const g=group(parent);g.rotation.x=Math.PI/2;
  ring(g,.008,.019,-.012,.012,m.body,.002);
  ring(g,.006,.010,-.013,.013,m.recess,.0006);
  cylinder(parent,.010,.026,[0,sign*.026,0],m.sleeve,'y',32);
  bake(g);
}
function cap(g,y0,y1,r0,r1){
  const geo=new T.CylinderGeometry(r1,r0,y1-y0,5,1,false,Math.PI/5);
  const flat=geo.toNonIndexed();geo.dispose();flat.computeVertexNormals();
  addMesh(g,flat,m.body,0,(y0+y1)/2,0);
}
export function suspensionSection(scene,ref){
  const {motor,guide,scraper,rod,foot}=ref;
  const fixed=group(scene),slider=group(scene),end=group(scene),seal=group(scene);
  fixed.name='剖面示意·固定绕组';slider.name='剖面示意·一级动件';end.name='输出杆行程标记';
  eye(fixed,1);eye(end,-1);
  cap(fixed,.035,.052,.018,.054);cap(fixed,.151,.165,.054,.027);
  // Open the front of the pentagonal housing. Suppress individual windings
  // so that the moving core is the only coloured surface in the window.
  box(fixed,[.082,.101,.036],[0,.1015,-.017],m.recess,.002);
  for(const side of [-1,1]){
    const shape=new T.Shape();
    for(const [i,[x,z]] of [[.022,-.043],[.051,-.017],[.032,.043],[.022,.043]].entries())
      shape[i?'lineTo':'moveTo'](side*x,-z);
    shape.closePath();
    const geo=new T.ExtrudeGeometry(shape,{depth:.099,bevelEnabled:false});
    geo.rotateX(-Math.PI/2);addMesh(fixed,geo,m.body,0,.052,0);
    box(fixed,[.010,.003,.001],[side*.027,.1015,.044],m.joint,0);
  }
  ring(fixed,0,.008,.052,.152,m.body);
  ring(slider,0,.017,.0835,.1195,m.active,.0018);
  ring(slider,.016,.0176,.100,.103,m.edge,.0004);
  ring(fixed,.018,.027,.165,.169,m.recess);
  const outer=cylinder(scene,1,1,[0,0,0],m.sleeve,'y',48);
  const inner=cylinder(scene,1,1,[0,0,0],m.face,'y',48);
  ring(seal,.011,.022,-.006,.003,m.recess);
  ring(end,0,.016,-.044,-.029,m.active,.002);
  // The collar, pointer and displacement bar share one physical endpoint.
  // A long neutral tick, 20 mm major divisions and 10 mm subdivisions.
  const mark=-.0365,zero=neutral+mark;
  for(let i=-4;i<=4;i++){
    const major = i % 2 === 0;
    const length = i === 0 ? .019 : major ? .011 : .006;
    box(fixed,[length,major ? .0026 : .0018,.001],[.034+length/2,zero+i*.010,.014],major?m.joint:m.tick,0);
  }
  const tip=new T.Shape();
  tip.moveTo(.012,mark-.007);tip.lineTo(.032,mark);tip.lineTo(.012,mark+.007);tip.closePath();
  addMesh(end,new T.ExtrudeGeometry(tip,{depth:.001,bevelEnabled:false}),m.active,0,0,.014);
  const bar=box(scene,[.006,1,.001],[.032,zero,.014],m.active,0);
  bar.name='相对静态安装长度的位移';
  for(const part of [fixed,slider,end,seal])bake(part);
  const el=document.getElementById('detail-stroke');
  const loupeFocus=V(.024,zero,.014);
  return {anchor:motor,loupeFocus,sync(){
    end.position.y=foot.position.y;seal.position.y=scraper.position.y;
    outer.position.y=guide.position.y;outer.scale.set(.019,Math.max(.00001,guide.scale.y),.019);
    inner.position.y=rod.position.y;inner.scale.set(.011,Math.max(.00001,rod.scale.y),.011);
    slider.position.y=scraper.position.y-(.166+.47*(neutral-.192));
    const delta=motor.userData.eyeLength-neutral;
    // The lens is stationary around neutral. Near the ends of travel slide
    // its sample window just enough to keep the live collar and ticks in view.
    loupeFocus.y=zero+delta-Math.max(-.020,Math.min(.020,delta));
    bar.visible=Math.abs(delta)>.00001;bar.scale.y=Math.max(.00001,Math.abs(delta));bar.position.y=zero+delta/2;
    const mm=Math.round(delta*10000)/10;
    label(el,(mm>0?'+':mm<0?'−':'')+Math.abs(mm).toFixed(1)+' mm');
  }};
}
