// Illustrative identical direct-drive hubs and inverters. Watts at the DC bus;
// positive draws electricity, negative supplies it. No auxiliary load is assumed.
export const COPPER=.13; // W/(N m)^2
const OFFSET=.38,LINEAR=.026,QUADRATIC=.0009;
const linearLoss=s=>OFFSET+LINEAR*s+QUADRATIC*s*s;
export function linearDraw(omega){
  const s=Math.abs(omega);
  return s+linearLoss(s);
}
// In the drive quadrant, the midpoint shaft speed in the direction of
// propulsion is s + a*T. Expand the very same bus map used at settlement:
// P(T) = b*T + q*T² + r*T³. The intercept s can be negative outside the
// feasible box, but s + a*T is nonnegative throughout the feasible box.
export function driveCurve(s,a){
  return [s+linearLoss(s), COPPER+a*(1+LINEAR+2*QUADRATIC*s), QUADRATIC*a*a];
}
// Motoring-only map, also used by the established four-wheel drive optimizer.
export function inputPower(omega,torque){
  const t=Math.abs(torque);
  return t*(linearDraw(omega)+COPPER*t);
}
export function electricalLoss(omega,torque){
  const t=Math.abs(torque);
  return t*(linearLoss(Math.abs(omega))+COPPER*t);
}
export function signedBusPower(omega,torque){
  return torque*omega+electricalLoss(omega,torque);
}
// Demonstration ratings, not measurements of a specific motor or battery.
// The wheel power ceiling is generated DC power. Pack limit is net DC charge
// after the other wheels and active struts take their share on the common bus.
export const REGEN_LIMITS=Object.freeze({
  wheelTorqueNm:20, wheelChargeW:300, packChargeW:700, cutoutRadS:1.2, fullRadS:5
});
function torqueForCharge(k,power){
  // Smaller root of Pcharge = t*(k-COPPER*t); stable near zero power.
  return 2*power/(k+Math.sqrt(Math.max(0,k*k-4*COPPER*power)));
}
function generatorTorque(w){
  const s=Math.abs(w.powerOmega);
  // Do not charge while a wheel locks, reverses, or approaches standstill.
  const edge=Math.min(s,Math.abs(w.omega));
  if(edge<=REGEN_LIMITS.cutoutRadS || w.omega*w.powerOmega<=0 || w.Fz<=0 ||
     w.brakeTorque*w.powerOmega>=0)return 0;
  let a=Math.min(1,(edge-REGEN_LIMITS.cutoutRadS)/(REGEN_LIMITS.fullRadS-REGEN_LIMITS.cutoutRadS));
  a=a*a*(3-2*a);
  const k=s-linearLoss(s);
  if(k<=0)return 0;
  // Only use the rising, net-generating branch; more current beyond its peak
  // would yield less electricity for the same braking request.
  let t=Math.min(Math.abs(w.brakeTorque),REGEN_LIMITS.wheelTorqueNm*a,k/(2*COPPER));
  if(t*(k-COPPER*t)>REGEN_LIMITS.wheelChargeW)t=torqueForCharge(k,REGEN_LIMITS.wheelChargeW);
  return -Math.sign(w.powerOmega)*t;
}
// Split the actual, already contact-limited braking torque after the implicit
// wheel/lock solution. Total actuator torque, tyre forces and motion stay intact.
export function settleElectricalStep(car,brakePedal,dt){
  let generated=0,demand=0;
  for(const w of car.wheels){
    if(brakePedal && w.brakeTorque!==0)w.motorTorque=generatorTorque(w);
    w.motorPower=w.powerOmega*w.motorTorque;
    w.electricalLossPower=electricalLoss(w.powerOmega,w.motorTorque);
    w.busPower=w.motorPower+w.electricalLossPower;
    generated+=Math.max(0,-w.busPower);
    demand+=Math.max(0,w.busPower)+w.suspensionPower;
  }
  const available=REGEN_LIMITS.packChargeW+demand, factor=generated>available?available/generated:1;
  let pack=0;
  for(const w of car.wheels){
    if(w.busPower<0){
      if(factor<1){
        const s=Math.abs(w.powerOmega), k=s-linearLoss(s);
        w.motorTorque=-Math.sign(w.powerOmega)*torqueForCharge(k,-factor*w.busPower);
        w.motorPower=w.powerOmega*w.motorTorque;
        w.electricalLossPower=electricalLoss(w.powerOmega,w.motorTorque);
        w.busPower=w.motorPower+w.electricalLossPower;
      }
      w.brakeTorque=w.torque-w.motorTorque; // disc supplies the balance, even at the BMS limit
    }
    w.brakeHeatPower=Math.max(0,-w.brakeTorque*w.powerOmega);
    pack+=w.busPower+w.suspensionPower;
  }
  car.packPower=pack;
  car.drawWh+=Math.max(0,pack)*dt/3600;
  car.recoveredWh+=Math.max(0,-pack)*dt/3600;
}
