import { IZ, MAX_STEER, MU, STEER_RATE, lateralForceDemand } from './physics.js';

// A frozen-condition, unsaturated-tire estimate at the end of this slew window.
// A constant moment error of MOMENT_TOLERANCE for HORIZON changes yaw rate by 2°/s.
export const HORIZON = 0.20;
export const YAW_RATE_TOLERANCE = 2 * Math.PI / 180;
export const MOMENT_TOLERANCE = IZ * YAW_RATE_TOLERANCE / HORIZON;
const ANGLE_RESOLUTION = 0.003 * Math.PI / 180;
const MOMENT_SAMPLE_STEP = 0.25 * Math.PI / 180;
const EPS = 1e-10;

function merge(intervals) {
  const result = [];
  intervals.sort((a,b) => a[0]-b[0]);
  for (const [low, high] of intervals) {
    const prev = result[result.length-1];
    if (prev && low <= prev[1] + EPS) prev[1] = Math.max(prev[1], high);
    else result.push([low, high]);
  }
  return result;
}

// Keep spans whose entire image lies inside the allowed set. At an unresolved
// boundary discard the small leaf rather than fill a potentially infeasible gap.
function certifiedSpans(low, high, image, allowed) {
  const spans = [];
  function visit(a,b) {
    const [lower, upper] = image((a+b)/2, (b-a)/2);
    if (allowed.some(([l,h]) => lower >= l-EPS && upper <= h+EPS)) {
      spans.push([a,b]);
      return;
    }
    if (b-a <= ANGLE_RESOLUTION || !allowed.some(([l,h]) => upper >= l && lower <= h)) return;
    const mid=(a+b)/2;
    visit(a,mid);
    visit(mid,b);
  }
  if (low <= high && allowed.length) visit(low,high);
  return merge(spans);
}

function makeCorner(state, wheel) {
  const {x,y,Fx,Fz,delta} = wheel;
  const normalCapacity = (wheel.mu ?? MU) * Fz;
  const u=state.u-state.r*y, v=state.v+state.r*x;
  const speed = Math.hypot(u,v), lever = Math.hypot(x,y);
  const limit = Math.min(MAX_STEER,state.limit);
  const low = Math.max(-limit, delta-STEER_RATE*HORIZON);
  const high = Math.min(limit, delta+STEER_RATE*HORIZON);

  // Over [angle-half,angle+half], each rotated velocity or lever component
  // varies by at most the vector norm times half (angles in radians).
  function bounds(angle,half,needMoment) {
    const s=Math.sin(angle), c=Math.cos(angle);
    const lon=u*c+v*s, lat=-u*s+v*c;
    const fxArm=x*s-y*c, fyArm=x*c+y*s;
    if (half===0) {
      const fy=lateralForceDemand(lon,lat,fyArm);
      const value=needMoment ? Fx*fxArm+fy*fyArm : fy;
      return [value,value];
    }
    const dv=speed*half, da=lever*half;
    const loLon=Math.max(0,Math.abs(lon)-dv), hiLon=Math.abs(lon)+dv;
    const loArm=Math.max(0,Math.abs(fyArm)-da), hiArm=Math.abs(fyArm)+da;
    // |Fy| per unit lateral slip falls as either |lon| or |fyArm| grows.
    const strong=lateralForceDemand(loLon,-1,loArm);
    const weak=lateralForceDemand(hiLon,-1,hiArm);
    const negativeLat=-lat-dv, positiveLat=-lat+dv;
    const minFy=negativeLat*(negativeLat<0 ? strong : weak);
    const maxFy=positiveLat*(positiveLat>0 ? strong : weak);
    if (!needMoment) return [minFy,maxFy];
    const a=fyArm-da,b=fyArm+da;
    const products=[minFy*a,minFy*b,maxFy*a,maxFy*b];
    return [Fx*fxArm-Math.abs(Fx)*da+Math.min(...products),
            Fx*fxArm+Math.abs(Fx)*da+Math.max(...products)];
  }

  const moment=(angle,half) => bounds(angle,half,true);
  if (Fz<=0) return {unloaded:true,moments:[[0,0]],local:[],moment};
  const fyCapacitySquared=normalCapacity**2-Fx**2;
  if (fyCapacitySquared < -EPS || low>high) return {local:[],moments:[],moment};
  const fyMax=Math.sqrt(Math.max(0,fyCapacitySquared));
  const local=certifiedSpans(low,high,(a,h)=>bounds(a,h,false),[[-fyMax,fyMax]]);
  // With no lateral reserve the only rolling solution can be a single exact
  // wheel heading. Preserve that solution even if the subdivision misses it.
  if (speed>0) {
    const heading=Math.atan2(v,u);
    for (const a of [heading-Math.PI,heading,heading+Math.PI]) {
      if (a>=low && a<=high && !local.some(([l,h]) => l<=a && a<=h)) local.push([a,a]);
    }
  }
  const bands=merge(local);
  // The continuous image of each connected angle band is an interval. Its
  // sampled extrema provide certified *inner* moment bounds by continuity.
  const moments=merge(bands.map(([l,h]) => {
    const steps=Math.max(1,Math.ceil((h-l)/MOMENT_SAMPLE_STEP));
    let min=Infinity,max=-Infinity;
    for (let i=0;i<=steps;i++) {
      const [m]=moment(l+(h-l)*i/steps,0);
      min=Math.min(min,m); max=Math.max(max,m);
    }
    return [min,max];
  }));
  return {local:bands,moments,moment};
}

function sumIntervals(left,right) {
  const sums=[];
  for (const [a,b] of left) for (const [c,d] of right) sums.push([a+c,b+d]);
  return merge(sums);
}

export function estimateEnvelopes(state) {
  const corners=state.wheels.map(wheel=>makeCorner(state,wheel));
  const desired=state.yawMomentRequest;
  return corners.map((corner,index) => {
    if (corner.unloaded) return {bands:[],status:'unloaded'};
    let others=[[0,0]];
    for (let j=0;j<corners.length;j++) {
      if (j!==index) others=sumIntervals(others,corners[j].moments);
    }
    const allowed=merge(others.map(([min,max]) =>
      [desired-MOMENT_TOLERANCE-max,desired+MOMENT_TOLERANCE-min]));
    const bands=merge(corner.local.flatMap(([l,h]) => certifiedSpans(l,h,corner.moment,allowed)));
    return {bands,status:bands.length ? 'ok' : 'no-solution'};
  });
}
