import {COPPER,driveCurve} from './energy.js';
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const clip=(v,a,b)=>Math.max(a,Math.min(b,v));
const unit=i=>Array.from({length:4},(_,j)=>+(i===j));

// Find an orthonormal basis of physical-wrench-preserving perturbations.
// Reorthogonalise: tiny but nonzero steering angles must not cause torque jumps.
function complement(rows){
  const basis=[];
  function add(v){
    const n0=Math.hypot(...v);
    if(n0<1e-12)return false;
    const u=v.map(x=>x/n0);
    for(let pass=0;pass<2;pass++)for(const q of basis){
      const s=dot(u,q);for(let i=0;i<4;i++)u[i]-=s*q[i];
    }
    const n=Math.hypot(...u);
    if(n<1e-9)return false;
    basis.push(u.map(x=>x/n));return true;
  }
  for(const row of rows)add(row);
  const rank=basis.length;
  for(let i=0;i<4 && basis.length<4;i++)add(unit(i));
  return basis.slice(rank);
}

// In a turn, preserving Fx, Fy and yaw usually leaves exactly one direction
// in torque space. Intersect its line with all four motor bounds and solve the
// derivative of the cubic electrical power directly on that interval.
function lineMinimum(n,seed,lo,hi,b,q,r) {
  let left=-Infinity,right=Infinity,d=0,h=0,k=0;
  for(let i=0;i<4;i++){
    const a=n[i],t=seed[i];
    if(Math.abs(a)<1e-12)continue;
    const l=(lo[i]-t)/a,u=(hi[i]-t)/a;
    left=Math.max(left,Math.min(l,u));right=Math.min(right,Math.max(l,u));
    d+=a*(b[i]+t*(2*q[i]+3*r[i]*t));
    h+=a*a*(2*q[i]+6*r[i]*t);
    k+=3*r[i]*a*a*a;
  }
  // dP/dx = d + h*x + k*x² is strictly increasing on [left,right].
  // Use the cancellation-free root, also valid in the quadratic-cost limit.
  const x=d+left*(h+k*left)>=0 ? left : d+right*(h+k*right)<=0 ? right :
    -2*d/(h+Math.sqrt(Math.max(0,h*h-4*k*d)));
  return seed.map((t,i)=>clip(t+x*n[i],lo[i],hi[i]));
}

// Euclidean projection onto the feasible polygon in the two free coordinates.
function project(x,y,edges){
  let bx=0,by=0,dist=x*x+y*y; // seed is feasible by construction
  function check(u,v){
    for(const [a,b,d] of edges)if(a*u+b*v>d+1e-10)return;
    const dd=(u-x)**2+(v-y)**2;
    if(dd<=dist){dist=dd;bx=u;by=v;}
  }
  check(x,y);
  if(dist!==0){
    for(let i=0;i<edges.length;i++){
      const [a,b,d]=edges[i],ss=a*a+b*b;
      if(ss<1e-18)continue;
      const off=(a*x+b*y-d)/ss;check(x-off*a,y-off*b);
      for(let j=0;j<i;j++){
        const [c,e,f]=edges[j],det=a*e-b*c;
        if(Math.abs(det)>1e-10)check((d*e-b*f)/det,(a*f-d*c)/det);
      }
    }
  }
  return [bx,by];
}

// Preserve the actual contact wrench at the feasible reference. In straight
// travel two free coordinates can remain. Use projected gradient on the small
// polygon, with curvature bounds of the same midpoint-speed motor map. The
// legacy fixed-speed quadratic is an exact one-projection special case.
export function bestTorques(seed,lo,hi,rows,b,q=[COPPER,COPPER,COPPER,COPPER],r=[0,0,0,0]) {
  const fixed=[];
  for(let i=0;i<4;i++)if(hi[i]-lo[i]<1e-10)fixed.push(unit(i));
  const N=complement([...fixed,...rows]);
  if(!N.length)return seed.slice();
  if(N.length===1)return lineMinimum(N[0],seed,lo,hi,b,q,r);
  if(N.length>2)throw Error('Invalid four-wheel wrench rank');
  const [nx,ny]=N,edges=[];
  let low=Infinity,high=0;
  for(let i=0;i<4;i++){
    edges.push([nx[i],ny[i],hi[i]-seed[i]],[-nx[i],-ny[i],seed[i]-lo[i]]);
    low=Math.min(low,2*q[i]+6*r[i]*lo[i]);
    high=Math.max(high,2*q[i]+6*r[i]*hi[i]);
  }
  const step=2/(low+high);
  let x=0,y=0;
  for(let pass=0;pass<12;pass++){
    let gx=0,gy=0;
    for(let i=0;i<4;i++){
      const t=seed[i]+x*nx[i]+y*ny[i],g=b[i]+t*(2*q[i]+3*r[i]*t);
      gx+=nx[i]*g;gy+=ny[i]*g;
    }
    const [u,v]=project(x-step*gx,y-step*gy,edges);
    const change=Math.max(Math.abs(u-x),Math.abs(v-y));
    x=u;y=v;
    if(high===low || change<1e-10)break;
  }
  return seed.map((t,i)=>clip(t+x*nx[i]+y*ny[i],lo[i],hi[i]));
}

// Per-wheel slew clipping alone can deadlock the vehicle. For example when
// front and rear requests straddle the previous common torque, equal and
// opposite slew increments cancel. Optimising the resulting unchanged total
// splits it equally again forever. First reduce the residual of the requested
// *vehicle* wrench within the same box, then optimise energy at that wrench.
// Moment is measured as an equivalent force at one corner radius.
function trackWrench(seed,goal,lo,hi,[x,y,m],arm2,preferred=null,freedom=0) {
  const longitudinal=1+4*freedom;
  let bound=0;
  for(let i=0;i<4;i++)bound+=longitudinal*x[i]*x[i]+y[i]*y[i]+m[i]*m[i]/arm2;
  if(bound<1e-12)return;
  const bias=preferred?bound*(.012+.35*freedom):0;
  bound+=bias;
  // 1 / squared Frobenius norm is a conservative projected-gradient step.
  for(let pass=0;pass<8;pass++){
    let dx=0,dy=0,dm=0;
    for(let i=0;i<4;i++){
      const e=goal[i]-seed[i];
      dx+=x[i]*e;dy+=y[i]*e;dm+=m[i]*e;
    }
    let progress=0;
    for(let i=0;i<4;i++){
      const d=(longitudinal*x[i]*dx+y[i]*dy+m[i]*dm/arm2+
        (preferred?bias*(preferred[i]-seed[i]):0))/bound;
      const next=clip(seed[i]+d,lo[i],hi[i]);
      progress=Math.max(progress,Math.abs(next-seed[i]));
      seed[i]=next;
    }
    if(progress<1e-9)break;
  }
}

// Divide a tyre-limited shortfall between all loaded contacts. Room is
// measured beyond the wheel's own demand, before the per-tick motor slew.
// A wheel already using most of its friction reserve receives less, even
// when both it and a higher-grip wheel reach the same motor ceiling.
function shareDeficit(goal,room,weights,missing){
  const target=goal.slice();
  const add=[0,0,0,0];
  let remaining=0;
  for(let i=0;i<4;i++){
    target[i]-=missing[i];
    remaining+=missing[i];
  }
  for(let k=0;k<4&&remaining>1e-9;k++){
    const total=weights[0]+weights[1]+weights[2]+weights[3];
    if(total<=0)break;
    const demand=remaining;
    for(let i=0;i<4;i++){
      if(weights[i]<=0)continue;
      const delta=Math.min(room[i]-add[i],demand*weights[i]/total);
      add[i]+=delta;
      target[i]+=delta;
      remaining-=delta;
      if(add[i]>=room[i]-1e-9)weights[i]=0;
    }
  }
  return {target,add};
}

export function allocate(ws,d,dt,radius,torqueMax,mu,inertia,slew,splitGrip=false,equalTorque=false,report=null){
  // An optional readout for the live car only. No feedback into the solver.
  if(report){report.lost.fill(0);report.extra.fill(0);report.added.fill(0);}
  if(!d)return; // Braking is split between the generator and disc after the contact solve.
  const lo=[],hi=[],seed=[],goal=[],b=[],q=[],r=[],rows=[[],[],[]];
  // Same aggregate request, actuator dynamics and local traction protection.
  // The comparison car asks for a quarter at each hub and never reassigns
  // a shortfall. It runs its own wheel and vehicle dynamics after this point.
  const quarter=equalTorque ? Math.min(torqueMax,ws.reduce((sum,w)=>sum+d*w.rawRequest,0)/4) : 0;
  const uniform=equalTorque&&quarter>0;
  const coordinate=splitGrip&&!equalTorque&&d>0;
  const room=[0,0,0,0],weights=[0,0,0,0],missing=[0,0,0,0];
  let clipped=false;
  for(let i=0;i<4;i++){
    const w=ws[i],c=Math.cos(w.delta),s=Math.sin(w.delta);
    const {gain,offset,side,rolling}=w.contact;
    // Before tyre saturation Fx = offset + gainTorque*T. Holding the
    // three sums constant preserves actual Fx, Fy and yaw moment for this
    // integration step, including the effects of steering and wheel inertia.
    const g=gain*dt*radius/inertia;
    rows[0][i]=d*g*c;rows[1][i]=d*g*s;rows[2][i]=d*g*(w.x*s-w.y*c);
    const prev=d*w.torque;
    if(uniform)w.applied=d*clip(quarter,prev-slew*dt,prev+slew*dt);
    const requested=d*w.applied;
    if(requested<0 || prev+slew*dt<0 || d*w.omega<0 || d*w.vLong<-.12){
      lo[i]=hi[i]=seed[i]=goal[i]=b[i]=r[i]=0;q[i]=COPPER;
      continue; // retain the existing mechanical branch
    }
    const capacity=(w.mu??mu)*w.Fz;
    const reserve=Math.sqrt(Math.max(0,capacity**2-side**2));
    const cap=Math.min(torqueMax,radius*reserve);
    // Adhesion takes priority over slew if contact is abruptly lost.
    let L=clip(prev-slew*dt,0,cap),H=clip(prev+slew*dt,0,cap);
    let t=clip(requested,L,H);
    // Intersect with the affine (unsaturated) contact law.
    const f0=d*offset;
    const upper=Math.min(cap,(reserve-f0)/g);
    // Keep the predicted wheel speed in the drive quadrant as well.
    const free=d*(w.omega+dt/inertia*(-rolling-radius*offset));
    const spinGain=dt/inertia*(1-radius*g);
    const lower=Math.max(0,(-reserve-f0)/g,-free/spinGain);
    const l=Math.max(L,lower),h=Math.min(H,upper);
    [b[i],q[i],r[i]]=driveCurve((d*w.omega+free)/2,spinGain/2);
    if(Math.abs(side)>capacity || l>h){L=H=t;} // no redistribution through saturated contacts
    else {L=l;H=h;t=clip(t,L,H);}
    lo[i]=L;hi[i]=H;seed[i]=t;w.applied=d*t;
    // When grip changes, a clipped target would erase the missing torque.
    // Keep that component in the vehicle force/moment residual, even when
    // its own motor is fixed. Only feasible corners may compensate it.
    goal[i]=splitGrip ? Math.max(0,d*w.rawRequest) : H-L<1e-10 ? t : clip(d*w.request,lower,upper);
    if(coordinate){
      // A slew or motor ceiling alone does not count as a tyre limitation.
      const tyreLimit=Math.max(0,Math.min(radius*reserve,(reserve-f0)/g));
      missing[i]=Math.max(0,Math.min(goal[i],torqueMax)-Math.max(t,tyreLimit));
      if(report&&w.sand>.045&&w.Fz>0)report.lost[i]=missing[i];
      if(w.Fz>0&&w.vLong>=0&&H>L&&upper>goal[i]){
        room[i]=upper-goal[i];
        weights[i]=room[i]*(1-goal[i]/(radius*reserve));
      }
    }
    if(Math.abs(goal[i]-t)>1e-9)clipped=true;
  }
  if(uniform)return;
  const redistribution=coordinate&&missing.some(x=>x>1e-8)&&weights.some(x=>x>0)
    ?shareDeficit(goal,room,weights,missing):null;
  if(redistribution){
    const {target,add}=redistribution;
    // Estimate how much opposing yaw authority the available contacts
    // provide. If all increments push yaw the same way, prioritise yaw
    // tracking. No wheel is selected or excluded by its side or axle.
    let signed=0,absolute=0;
    for(let i=0;i<4;i++){
      const moment=rows[2][i]*add[i];
      signed+=moment;absolute+=Math.abs(moment);
      seed[i]=clip(target[i],lo[i],hi[i]);
    }
    const freedom=absolute>1e-10?Math.sqrt(Math.max(0,1-(signed/absolute)**2)):0;
    // Track the requested resultant and yaw, regularising toward the
    // reserve-weighted plan instead of choosing a preferred corner.
    trackWrench(seed,goal,lo,hi,rows,ws[0].y**2/(2-freedom),target,freedom);
    // Preserve the compensation during the subsequent energy minimisation.
    for(let i=0;i<4;i++)if(add[i]>0){
      const margin=.06*add[i];
      lo[i]=Math.max(lo[i],seed[i]-margin);
      hi[i]=Math.min(hi[i],seed[i]+margin);
    }
  }else if(clipped){
    // On a split surface, prioritise the yaw residual. Extra propulsion on
    // the opposite side alone would increase the moment error.
    const arm2=splitGrip ? ws[0].y**2/2 : ws[0].x**2+ws[0].y**2;
    trackWrench(seed,goal,lo,hi,rows,arm2);
  }
  const solution=bestTorques(seed,lo,hi,rows,b,q,r);
  if(report&&redistribution){
    for(let i=0;i<4;i++){
      // Compare against the pre-redistribution feasible seed. Require the
      // added torque to survive the final energy optimisation as well.
      const local=ws[i].applied;
      const agreed=Math.min(seed[i],solution[i]);
      if(redistribution.add[i]<=0)continue;
      report.extra[i]=Math.max(0,agreed-goal[i]);
      report.added[i]=Math.max(0,agreed-Math.max(goal[i],local));
    }
  }
  for(let i=0;i<4;i++)if(hi[i]-lo[i]>1e-10)ws[i].applied=d*solution[i];
  // Flag a literal quarter-share counterfactual if it cannot meet this
  // step's motor/rate/grip or vehicle wrench constraints. Never use it to steer.
  const avg=solution.reduce((a,t)=>a+t,0)/4,diff=solution.map(t=>avg-t);
  return solution.some((_,i)=>avg<lo[i]-1e-6 || avg>hi[i]+1e-6)
    || rows.some(r=>Math.abs(dot(r,diff))>1e-5);
}
