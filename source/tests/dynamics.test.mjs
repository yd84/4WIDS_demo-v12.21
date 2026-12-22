import test from 'node:test';
import assert from 'node:assert/strict';
import {Vehicle, DT, M, MU, R, IW, STEER_RATE, steeringLimit} from '../physics.js';
import {bestTorques} from '../allocator.js';
import {driveCurve, signedBusPower, REGEN_LIMITS, settleElectricalStep} from '../energy.js';
import {CruisePlanner} from '../cruise-planner.js';
import {createShotLookahead} from '../shot-lookahead.js';
import {createSuspensionEvent} from '../suspension-event.js';

const rng = seed => () => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const near = (a,b,tol=1e-8) => {
  if(!(Math.abs(a-b)<=tol))assert.fail(a+' vs '+b+' (tolerance '+tol+')');
};
const grade = slope => new Vehicle({ground:x=>slope*x,obstacles:()=>[],heading:0});
const advance = (car,seconds,cmd) => {for(let i=0;i<Math.round(seconds/DT);i++)car.step(cmd);};

test('A light uphill drive request increases net torque after holding, in both directions',()=>{
  for(const direction of [1,-1])for(const slope of [.15,.30,.39]){
    const car=grade(direction*slope);
    advance(car,1,{}); // automatic stationary hold, no pedal applied
    near(car.X,0);near(car.recoveredWh,0);
    let minPosition=0;
    for(let i=0;i<6/DT;i++){
      car.step({direction,throttle:.15});
      minPosition=Math.min(minPosition,car.X*direction);
    }
    // Compliant tyre take-up can move the vehicle by a fraction of a mm.
    assert.ok(minPosition>-.001 && car.X*direction>.25 && car.u*direction>.04);
    assert.equal(car.recoveredWh,0);
  }
});

test('The change of body axes conserves the applied inertial impulse and work',()=>{
  const car=grade(0);
  let turning=0;
  for(let i=0;i<5/DT;i++){
    const {X,Y,u,v,heading,r,distance}=car,c=Math.cos(heading),s=Math.sin(heading);
    car.step({throttle:.8,steer:Math.sin(i*DT*2)});
    const du=car.ax*DT,dv=car.ay*DT;
    near(car.heading-heading,(r+car.r)*DT/2,1e-12);
    near(car.X-X,DT*(c*(u+du/2)-s*(v+dv/2)),1e-12);
    near(car.Y-Y,DT*(s*(u+du/2)+c*(v+dv/2)),1e-12);
    near(car.distance-distance,Math.hypot(car.X-X,car.Y-Y),1e-12);
    near(car.limit,steeringLimit(car.speed*3.6),1e-12);
    const a=Math.cos(car.heading),b=Math.sin(car.heading);
    near(a*car.u-b*car.v,c*(u+du)-s*(v+dv),1e-11);
    near(b*car.u+a*car.v,s*(u+du)+c*(v+dv),1e-11);
    const work=M*((u+du/2)*du+(v+dv/2)*dv);
    near(M*(car.speed**2-u*u-v*v)/2,work,1e-10);
    if(Math.abs(car.r)>.3)turning++;
  }
  assert.ok(turning>100);
});

test('Wheel power minimum matches the signed bus map on feasible lines and polygons',()=>{
  // Independent certificate. Under the first two rows all feasible changes
  // are [x,y,-x,-y]. The optional third row enforces x=y. A nonnegative
  // directional derivative toward every vertex certifies the convex minimum.
  const random=rng(1234),dot=(u,v)=>u.reduce((sum,x,i)=>sum+x*v[i],0);
  for(let trial=0;trial<200;trial++){
    const rows=[[1,1,1,1],[-1,1,-1,1]],turn=trial%2;
    if(turn)rows.push([1,-1,-1,1]);
    const seed=Array.from({length:4},()=>random()*35+2);
    const lo=seed.map(x=>x*random()),hi=seed.map(x=>x+(42-x)*random());
    if(trial%7===0)lo[0]=hi[0]=seed[0];
    const speed=seed.map(()=>6+random()*4),slope=seed.map(()=>random()*DT/(2*IW));
    const curve=speed.map((s,i)=>driveCurve(s,slope[i]));
    const [b,q,r]=[0,1,2].map(j=>curve.map(row=>row[j]));
    const t=bestTorques(seed,lo,hi,rows,b,q,r);
    const power=(x,i)=>signedBusPower(speed[i]+slope[i]*x,x);
    for(const row of rows)near(dot(row,t),dot(row,seed));
    for(let i=0;i<4;i++){
      assert.ok(t[i]>=lo[i]-1e-9 && t[i]<=hi[i]+1e-9);
      near(power(t[i],i),t[i]*(b[i]+t[i]*(q[i]+r[i]*t[i])));
    }
    const e=1e-4;
    const grad=t.map((x,i)=>(power(x+e,i)-power(x-e,i))/(2*e));
    const [left,right]=[0,1].map(i=>[
      Math.max(lo[i]-seed[i],seed[i+2]-hi[i+2]),
      Math.min(hi[i]-seed[i],seed[i+2]-lo[i+2])
    ]);
    const vertices=turn
      ? [Math.max(left[0],right[0]),Math.min(left[1],right[1])].map(x=>[x,x])
      : left.flatMap(x=>right.map(y=>[x,y]));
    for(const [x,y] of vertices){
      const toward=[x,y,-x,-y].map((d,i)=>seed[i]+d-t[i]);
      assert.ok(dot(grad,toward)>=-1e-6);
    }
  }
});

test('Drive, brake, and coasting keep mechanical and DC energy ledgers consistent',()=>{
  for(const direction of [1,-1])for(const brake of [0,1]){
    const car=grade(0);
    let disc=0,bus=0,regen=0;
    for(let step=0;step<11/DT;step++){
      const driving=step<6/DT;
      const old=car.wheels.map(w=>({omega:w.omega,delta:w.delta}));
      car.step(driving?{direction,throttle:1}:{brake});
      let pack=0;
      for(const [i,w] of car.wheels.entries()){
        assert.ok(Math.hypot(w.Fx,w.Fy)<=MU*w.Fz+1e-7);
        assert.ok(Math.abs(w.delta-old[i].delta)<=STEER_RATE*DT+1e-10);
        near(w.motorTorque+w.brakeTorque,w.torque);
        near(w.motorPower-w.brakeHeatPower,w.torque*w.powerOmega);
        near(w.busPower,signedBusPower(w.powerOmega,w.motorTorque));
        if(w.motorTorque*direction>0){
          const {rolling,gain,offset}=w.contact;
          const fx=offset+gain*DT*R*w.motorTorque/IW;
          near(w.powerOmega,old[i].omega+DT*(w.motorTorque-rolling-R*fx)/(2*IW));
        }
        if(w.busPower<0){
          assert.ok(brake && !driving && w.Fz>0);
          assert.ok(Math.abs(w.omega)>REGEN_LIMITS.cutoutRadS);
          assert.ok(-w.busPower<=REGEN_LIMITS.wheelChargeW+1e-8);
        }
        disc+=w.brakeHeatPower*DT;
        pack+=w.busPower+w.suspensionPower;
      }
      near(car.packPower,pack);
      assert.ok(pack>=-REGEN_LIMITS.packChargeW-1e-8);
      bus+=pack*DT;regen+=Math.max(0,-pack)*DT;
    }
    near(car.speed,0);
    near(bus,(car.drawWh-car.recoveredWh)*3600);
    near(regen,car.recoveredWh*3600);
    assert.ok(disc>10 && (brake ? regen>50 : regen===0));
  }
});

test('The battery charge limit applies after active suspension loads on the shared bus',()=>{
  for(const demand of [0,120,1400]){
    const car={drawWh:0,recoveredWh:0,wheels:[40,-40,39,37].map(omega=>({
      Fz:205,omega,powerOmega:omega,motorTorque:0,suspensionPower:demand/4,
      torque:-36*Math.sign(omega),brakeTorque:-36*Math.sign(omega)
    }))};
    settleElectricalStep(car,true,DT);
    near(car.packPower,Math.max(-REGEN_LIMITS.packChargeW,demand-4*REGEN_LIMITS.wheelChargeW));
    for(const w of car.wheels)near(w.motorTorque+w.brakeTorque,w.torque);
  }
});

test('Fixed-seed cruise maintains the half-second suspension preview and braking recovery',()=>{
  const car=new Vehicle(),plan=new CruisePlanner(rng(55));
  const detector=createSuspensionEvent(),look=createShotLookahead();
  plan.start(car,car.heading);look.start(car,plan);
  const predicted=[],actual=[];
  for(let i=1;i<=30/DT;i++){
    const cmd=plan.command(car,DT);
    car.step(cmd);
    const event=detector.update(car,cmd,DT);
    if(event.entered)actual.push(i);
    if(look.step(car,plan,event,DT))predicted.push(i+Math.round(.5/DT));
    assert.ok(Math.abs(car.heading-plan.forward)<Math.PI/2);
    for(const w of car.wheels)assert.ok(w.Fz>=0 && Math.hypot(w.Fx,w.Fy)<=MU*w.Fz+1e-7);
  }
  assert.ok(actual.length>0 && car.recoveredWh>0);
  assert.equal(car.collisionCount,0);
  assert.deepEqual(predicted.filter(i=>i<=car.tick),actual);
});
