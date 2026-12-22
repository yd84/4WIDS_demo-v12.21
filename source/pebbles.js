// The renderer and both physics profiles enumerate the same immutable world
// cells. No frame counter, camera position, display LOD or PRNG state here.
import {gravelCover} from './gravel.js';
import {createSandField} from './sand-field.js';
const field=createSandField();
const TAU=2*Math.PI;
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
export const PEBBLE_GRID=1.35,VARIANTS=9;
export function rand(x,y,s=0) {
  let n = Math.imul(x,374761393) + Math.imul(y,668265263) + Math.imul(s,69069);
  n=Math.imul(n ^ (n>>>13),1274126177);
  return ((n ^ (n>>>16))>>>0)/4294967296;
}
export function noise(x,y,s=0,period=0) {
  let i=Math.floor(x), j=Math.floor(y);
  let fx=x-i, fy=y-j;
  fx*=fx*(3-2*fx); fy*=fy*(3-2*fy);
  let i1=i+1, j1=j+1;
  if(period) {
    i=(i%period+period)%period; j=(j%period+period)%period;
    i1=(i+1)%period; j1=(j+1)%period;
  }
  return mix(mix(rand(i,j,s),rand(i1,j,s),fx),mix(rand(i,j1,s),rand(i1,j1,s),fx),fy);
}

export const stoneCap=[.02,1.04,-.03];
export function stoneRings(kind,seed,small){
  const sides=small ? 6+kind : kind===0?11:kind===1?8:12;
  const layers=small ? [[.87,-.25],[1,.36],[kind===1?.67:.55,.87]] : [[.76,-.23],[1,.12],[.95,.43],[kind===0?.88:.73,.76],[kind===1?.62:.51,.91]];
  const rr=(i,k)=>rand(i,k,seed), rings=[];
  for(let j=0;j<layers.length;j++) {
    const [r,h]=layers[j], ring=[];
    for(let i=0;i<sides;i++){
      const a=TAU*(i+.4*(rr(i,0)-.5))/sides;
      const w=(.76+.27*rr(i,1)+.14*(rr(i,j+2)-.5))*r;
      const x=Math.cos(a)*w+.12*h,z=Math.sin(a)*w-.15*h;
      const y=h+(j>0?.12*(rr(i,7)-.5):0)+.15*x-.08*z;
      ring.push([x,y,z]);
    }
    rings.push(ring);
  }
  return {sides,rings,rr};
}

function fragment(id,kind,X,Y,rx,ry,rz,heading,variant,tint,tilt=false,offset=0){
  return {id,kind,X,Y,rx,ry,rz,heading,variant,tint,tilt,offset};
}
export function apronStones(r,emit){
  for(let k=0;k<14;k++){
    const theta=TAU*rand(k,r.kind,r.seed*10549|0);
    const dist=r.rx*(.77+1.04*rand(k,9,r.seed*5274|0));
    const x=r.X+dist*Math.cos(theta),y=r.Y+dist*Math.sin(theta);
    const rad=.04+.18*rand(k,6,r.seed*1274|0)**2;
    emit(fragment('foot/'+r.id+'/'+k,'apron',x,y,rad,.76*rad,.58*rad,theta,
      k%VARIANTS,.63+.17*r.seed,true));
  }
}
export function pebbleCell(a,b,emit){
  const size=rand(a,b,36),x=(a+rand(a,b,37))*PEBBLE_GRID,y=(b+rand(a,b,38))*PEBBLE_GRID;
  const zone=.32*noise(x*.11,y*.11,22)+.68*gravelCover(x,y);
  const sand=field.coverage(x,y);
  if(rand(a,b,44)<.97*smooth(.19,.91,sand)||rand(a,b,39)>.25+.7*zone)return;
  const rx=(.023+.117*size**2)*(1+Math.max(0,zone-.55)*1.7);
  const ry=rx*(.40+.48*rand(a,b,40)),rz=rx*(.24+.63*rand(a,b,41));
  const v=Math.floor(rand(a,b,42)*VARIANTS),heading=rand(a,b,43)*TAU;
  const id=a+','+b;
  emit(fragment(id,'stone',x,y,rx,ry,rz,heading,v,.43+.46*rand(a,b,45)));
  if(sand<.48&&zone>.53&&size>.68&&rand(a,b,63)>.55){
    const a0=.41+1.5*(rand(a,b,49)-.5),slab=.12+.29*rand(a,b,67);
    const px=x+1.48*(rand(a,b,70)-.5),py=y+1.42*(rand(a,b,71)-.5);
    emit(fragment(id+'/s','slab',px,py,slab,slab*(.37+.26*zone),.035+size*.047,a0,v,.34+.23*zone,true,-.014));
  }
  if(rx>.1)for(let k=0;k<2;k++){
    const px=x+(rand(a,b,50+k)-.5)*.48,py=y+(rand(a,b,52+k)-.5)*.48;
    const s=.17+.32*rand(a,b,54+k);
    emit(fragment(id+'/'+k,'chip',px,py,rx*s,ry*s,rz*s,heading+1,(v+k+1)%VARIANTS,.58+.28*size));
  }
}
