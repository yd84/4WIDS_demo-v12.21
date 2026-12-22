import {T,group,box,bake} from './vehicle-kit.js';
import {m,TAU,ring} from './finishes.js';

// Viewed along the left axle, the opening is at the same phase as the
// opening in the vehicle's rotor. The shaft and recessed stator stay still.
export function hubSection(scene,ref){
  const axle=group(scene),turn=group(scene),bell=group(turn);
  axle.rotation.x=bell.rotation.x=-Math.PI/2;
  axle.name='轮毂固定轴';turn.name='轮毂外转子特写';
  ring(axle,0,.146,-.081,.078,m.sleeve,.007);
  ring(axle,.135,.151,-.079,-.069,m.body,.003);
  ring(axle,.138,.152,.052,.064,m.joint,.002);
  ring(axle,.082,.126,.078,.086,m.recess,.002);
  ring(bell,.122,.159,.065,.100,m.body,.005);
  ring(bell,.129,.149,.100,.103,m.face,.001);
  ring(bell,.031,.088,.080,.103,m.face,.004);
  const start=-Math.PI/2+.22,gap=1.21;
  ring(bell,.086,.123,.088,.103,m.face,.001,start,TAU-gap);
  ring(bell,.029,.045,.103,.109,m.sleeve,.002);
  ring(axle,0,.029,.076,.114,m.joint,.002);
  ring(axle,0,.020,.114,.117,m.body,.001);
  // One off-axis index, attached to the lip of the moving opening.
  const a=start+.13;
  ring(bell,.126,.149,.103,.107,m.active,.0008,a-.11,.96);
  box(bell,[.015,.004,.085],[.091*Math.sin(a),.105,.091*Math.cos(a)],m.active,.001).rotation.y=a;
  bake(axle);bake(bell);
  const relative=new T.Matrix4();
  return {anchor:ref.anchor,sync(inv){
    relative.multiplyMatrices(inv,ref.parts[1].matrixWorld);
    turn.quaternion.setFromRotationMatrix(relative);
  }};
}
