// Express the lower arm clevis in the deck frame and solve the same pushrod /
// rocker linkage as the visible motor. A 0.1 mm virtual wheel displacement at
// fixed deck attitude gives the Jacobian for force transmission at this pose.
import {linkage as k,rockerAngle,pushrodLength} from './suspension-linkage.js';

function eyeDistance(x,y,z,armX,armZ,end,side) {
  const dy=y-.272,dz=z-armZ;
  const normalScale=side*k.clevisRaise/Math.max(1e-8,Math.hypot(dy,dz));
  const eyeX=end*(armX+k.wheelFraction*(x-armX))-k.clevisInset;
  const eyeY=.272+k.wheelFraction*dy+dz*normalScale;
  const eyeZ=side*(armZ+k.wheelFraction*dz-dy*normalScale);
  const angle=rockerAngle(eyeX,eyeY,eyeZ);
  const inner=angle+k.inputAngle;
  const residual=Math.hypot(eyeX-k.pivotX,eyeY-k.pivotY-k.inputRadius*Math.sin(inner),
                            eyeZ-k.pivotZ-k.inputRadius*Math.cos(inner))-pushrodLength;
  if(Math.abs(residual)>.00001)return NaN;
  const ca=Math.cos(angle),sa=Math.sin(angle);
  const outY=k.pivotY+k.outputY*ca+k.outputZ*sa;
  const outZ=k.pivotZ+k.outputZ*ca-k.outputY*sa;
  return Math.hypot(k.upperX-k.pivotX,k.upperY-outY,k.upperZ-outZ);
}

export function wheelMotionRatio(car,w) {
  const end=Math.sign(w.x), side=-Math.sign(w.y);
  // Rotations are Rz(pitch) Rx(roll), matching the rendered mounts. Small-angle
  // physics stores tan(angle), so normalized (1,slope) is (cos,sin).
  const cr=1/Math.hypot(1,car.q),sr=car.q*cr;
  const cp=1/Math.hypot(1,car.p),sp=car.p*cp;
  const roadLocalY=cr*.220+sr*side*.181;
  const worldX=w.x-sp*roadLocalY,worldY=w.hubH-car.z+cp*roadLocalY;
  const worldZ=-w.y+sr*.220-cr*side*.181;
  const dc=1/Math.hypot(1,car.pitch),ds=dc*car.pitch;
  const rc=1/Math.hypot(1,car.roll),rs=rc*car.roll;
  const x=dc*worldX+ds*worldY, yz=-ds*worldX+dc*worldY;
  const y=rc*yz+rs*worldZ, z=-rs*yz+rc*worldZ;
  const armX=w.x-end*.023,armZ=side*.345,h=.00005;
  const dx=ds*h,dy=rc*dc*h,dz=-rs*dc*h;
  const ratio=(eyeDistance(x-dx,y-dy,z-dz,armX,armZ,end,side)-
          eyeDistance(x+dx,y+dy,z+dz,armX,armZ,end,side))/(2*h);
  return Number.isFinite(ratio)?ratio:0;
}
