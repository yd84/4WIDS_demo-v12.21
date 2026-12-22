export const RIDE_HEIGHT_LIFT=.070;

// Dimensions in metres in a mirrored longitudinal/outboard section of the frame.
// The rod length is set in the loaded, raised design pose (70 mm frame height).
export const linkage={
  upperX:.553,upperY:.476,upperZ:.200,
  pivotX:.650,pivotY:.219,pivotZ:.191,
  inputRadius:.164,inputAngle:-.58, outputY:.007,outputZ:.156,
  wheelFraction:.53, clevisRaise:.054, clevisInset:.026
};
const k=linkage;
const armDy=.245+.220-RIDE_HEIGHT_LIFT-.272,armDz=.66-.181-.345;
const armLength=Math.hypot(armDy,armDz);
const linkX=.78-.023*(1-k.wheelFraction)-k.clevisInset;
const linkY=.272+k.wheelFraction*armDy+k.clevisRaise*armDz/armLength;
const linkZ=.345+k.wheelFraction*armDz-k.clevisRaise*armDy/armLength;
const linkLength=Math.hypot(linkX-k.pivotX,linkY-k.pivotY-k.inputRadius*Math.sin(k.inputAngle),linkZ-k.pivotZ-k.inputRadius*Math.cos(k.inputAngle));

export function rockerAngle(x,y,z) {
  const dx=x-k.pivotX,dy=y-k.pivotY,dz=z-k.pivotZ;
  const projection=(dx*dx+dy*dy+dz*dz+k.inputRadius**2-linkLength**2)/
    (2*k.inputRadius*Math.hypot(dy,dz));
  return Math.atan2(dy,dz)-k.inputAngle-Math.acos(Math.min(1,Math.max(-1,projection)));
}
export const pushrodLength=linkLength;
