import {roadRelief} from './gravel.js';
import {START_HEADING,GRID,worldToRoute,routeToWorld} from './coordinates.js';
import {createSandField} from './sand-field.js';
export {START_HEADING,GRID,worldToRoute,routeToWorld};
const sand=createSandField();
import {bedHeight} from './bed.js';
function hash(i,j,k) {
  let n = Math.imul(i,0x85ebca6b)^Math.imul(j,0xc2b2ae35)^Math.imul(k+93,0x27d4eb2f);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
export function vertexHeight(X,Y) {
  let h=bedHeight(X,Y);
  // Low wind drifts share the exact same triangles as wheel heights.
  const depth=sand.coverage(X,Y);
  h+=(1-depth)*roadRelief(X,Y);
  if(depth>0){
    const {f,l}=worldToRoute(X,Y);
    h+=depth*(.033+.016*Math.sin(f*2.65+l*1.7+Math.sin(.8*l))+
                  .009*Math.cos(l*4.7-f*1.5)+.005*Math.sin(f*5.2-l*.9));
  }
  return h;
}
const size=65536, cacheX=new Float64Array(size).fill(NaN),cacheY=new Float64Array(size), cacheH=new Float64Array(size);
function node(i,j) {
  const k=(Math.imul(i,73856093)^Math.imul(j,19349663))&(size-1);
  if(cacheX[k]!==i || cacheY[k]!==j){
    cacheH[k]=vertexHeight(i*GRID,j*GRID);
    cacheX[k]=i;cacheY[k]=j;
  }
  return cacheH[k];
}
export function groundHeight(X,Y) {
  const x=X/GRID,y=Y/GRID,i=Math.floor(x),j=Math.floor(y);
  const u=x-i,v=y-j,a=node(i,j),d=node(i+1,j+1);
  return u>v ? (1-u)*a+(u-v)*node(i+1,j)+v*d : (1-v)*a+(v-u)*node(i,j+1)+u*d;
}
export function groundGradient(X,Y) {
  const x=X/GRID,y=Y/GRID,i=Math.floor(x),j=Math.floor(y);
  const a=node(i,j),d=node(i+1,j+1);
  if(x-i>y-j){const b=node(i+1,j);return {dx:(b-a)/GRID,dy:(d-b)/GRID};}
  const b=node(i,j+1);return {dx:(d-b)/GRID,dy:(b-a)/GRID};
}
export function rocksNear(X,Y,radius=36) {
  const {f,l}=worldToRoute(X,Y),out=[];
  function cluster(F,L,i,j) {
    for(let k=0;k<3;k++){
      const seed=hash(i,j,31+k);
      const pos=routeToWorld(F+[0,1.95,-1.54][k],L+Math.sign(L)*[0,.7,1.35][k]);
      const rx=(k===0?1.62:.79)*(.86+.31*seed),ry=rx*(.65+.24*hash(i,j,46+k));
      if(Math.hypot(pos.X-X,pos.Y-Y)>radius+rx)continue;
      out.push({...pos,id:i+'/'+j+'/'+k,seed,kind:k,rx,ry,rz:rx*(.65+.44*hash(i,j,k+60)),heading:Math.PI*hash(i,j,52+k)});
    }
  }
  cluster(8.8,-7.6,-826,-182);
  cluster(15,10.8,-154,-812);
  cluster(25,-13.4,-652,-473);
  cluster(34,-8.8,-21147,-983);
  const df=radius+6;
  for(let i=Math.floor((f-df)/31)-1;i<=Math.floor((f+df)/31);i++)
    for(let j=Math.floor((l-df)/30)-1;j<=Math.floor((l+df)/30);j++){
      const F=(i+.2+.6*hash(i,j,18))*31,L=(j+.13+.74*hash(i,j,20))*30;
      if(Math.abs(L)<29 || (Math.abs(F-8)<32 && Math.abs(L)<22))continue;
      cluster(F,L,i,j);
    }
  return out;
}
