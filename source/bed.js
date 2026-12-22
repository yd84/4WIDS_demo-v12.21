import {worldToRoute} from './coordinates.js';
const clamp01 = x=>Math.min(1,Math.max(0,x));
const smooth = t=>t*t*(3-2*t);
function hash(i,j,k) {
  let n = Math.imul(i,0x85ebca6b)^Math.imul(j,0xc2b2ae35)^Math.imul(k+93,0x27d4eb2f);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
function station(i) {if(i===-1)return -13;return 17+28*i+(i===0?0:(hash(i,1,9)-.5)*6);}
function amplitude(i) {return (Math.abs(i)%2===0?-1:1)*(1.43+.32*hash(i,3,12));}
function interp(a,b,x,lo,hi) {return a+(b-a)*smooth(clamp01((x-lo)/(hi-lo)));}
function baseline(t) {
  let i=Math.floor((t-17)/28);
  if(t<station(i)) i--;
  else if(t>=station(i+1)) i++;
  if(i===-1) {
    if(t<-1) return interp(amplitude(-1),0,t,station(-1),-1);
    return interp(0,amplitude(0),t,2,17);
  }
  return interp(amplitude(i),amplitude(i+1),t,station(i),station(i+1));
}
// Distance to a round-ended segment, followed by a rounded conical profile.
// Its gradient magnitude never exceeds S. max/min preserve Lipschitz bounds.
const S=.264, ROUND=.24;
function distanceProfile(f,l,item) {
  const u=f-item.f,v=l-item.l;
  const t=Math.max(-item.half,Math.min(item.half,u*item.cf+v*item.cl));
  const df=u-item.cf*t,dl=v-item.cl*t;
  return S*(Math.sqrt(df*df+dl*dl+ROUND*ROUND)-ROUND);
}
function feature(f,l,top,theta=0,half=0,cut=false) {
  return {f,l,top,cf:Math.cos(theta),cl:Math.sin(theta),half,cut};
}
const fixed=[
  feature(5.8,.85,1.09,1.97,1.5),
  feature(7.3,7.1,1.59,.43,1),
  feature(13,-7.8,1.19,-.53,.7)
];
const regions=new Map();
function itemsInRegion(i,j) {
  const key=i+','+j;
  if(regions.has(key))return regions.get(key);
  const list=[];
  // Neighbours outside this rectangle are >= 32 m away on one axis.
  // A segment can influence the baseline only within ~23 m of its centre.
  for(let a=i-2;a<=i+2;a++)for(let b=j-2;b<=j+2;b++){
    const f=(a+.15+.7*hash(a,b,4))*19, l=(b+.15+.7*hash(a,b,5)+(a%2===0?0:.15))*16;
    if(Math.abs(l)<15 || (Math.abs(f-6)<28 && Math.abs(l)<24)) continue;
    const cut=hash(a,b,9)<.35;
    const top=baseline(f)+(cut?-(.52+.42*hash(a,b,10)):.96+.62*hash(a,b,10));
    list.push(feature(f,l,top,Math.PI*hash(a,b,11),2.1*hash(a,b,12),cut));
  }
  if(regions.size>640)regions.clear();
  regions.set(key,list);
  return list;
}
export function bedHeight(X,Y) {
  const {f,l}=worldToRoute(X,Y);
  // Slight sideways bend; zero in the starting valley.
  const bend=.55*(1-Math.cos(l*.09));
  let h=baseline(f+bend),cut=Infinity;
  if(f>-17 && f<35 && Math.abs(l)<30) for(const item of fixed) h=Math.max(h,item.top-distanceProfile(f,l,item));
  for(const item of itemsInRegion(Math.floor(f/19),Math.floor(l/16))) {
    if(Math.abs(f-item.f)>28 || Math.abs(l-item.l)>28)continue;
    const d=distanceProfile(f,l,item);
    if(item.cut)cut=Math.min(cut,item.top+d);
    else h=Math.max(h,item.top-d);
  }
  h=Math.min(h,cut);
  // A gently crowned approach leaves a traction reserve when all four
  // tyres reach the sand. Blend it into the original hills off the test lane.
  if(f>0 && f<36 && Math.abs(l)<24){
    const weight=smooth(clamp01((24-Math.abs(l))/13))*smooth(clamp01((36-f)/10));
    const crown=.6*(1-Math.cos(Math.PI*clamp01((f-1)/6)))*.5
                -1.26*(1-Math.cos(Math.PI*clamp01((f-7)/14)))*.5
                +1.04*(1-Math.cos(Math.PI*clamp01((f-21)/13)))*.5
                +.084*Math.sin(l*.64)*smooth(clamp01((f-5)/7));
    h+=weight*(crown-h);
  }
  return h;
}
