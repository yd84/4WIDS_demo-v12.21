import {bedHeight} from './bed.js';
import {gravelCover} from './gravel.js';
export const MU=1.20;
export const hardGrip=(X,Y)=>MU-.16*gravelCover(X,Y);
import {START_HEADING,routeToWorld,worldToRoute} from './coordinates.js';
import {sandWeight} from './sand-shape.js';

// Teaching parameters for a deliberately slippery pocket of loose material.
// This field sets the friction limit. Compaction is solved at each wheel.
export const LOOSE_MU=.22;
const length=54, width=50, start=16;
export const halfLength=15,halfWidth=7.5;
const radius=1.24*Math.hypot(halfLength,halfWidth);
function random(i,j,k) {
  let n=Math.imul(i,0x6f3d0521)^Math.imul(j,0x967a889b)^Math.imul(k,0x4af18841);
  n=Math.imul(n^n>>>16,0x7feb352d);
  n=Math.imul(n^n>>>15,0x846ca68b);
  return ((n^n>>>16)>>>0)/4294967296;
}

// Sparse, fixed world cells. Even with the longest axis transverse to the
// road, a patch and its entire feathered edge lie within its own cell.
function make(i,j) {
  if(i===0 && j===0)return {...routeToWorld(start,1.50),heading:START_HEADING-.50,
    halfLength,halfWidth,seed:65};
  const r=k=>random(i,j,k);
  if(r(1)<.17)return null;
  const f=start+i*length+(r(2)-.5)*7.4;
  const l=j*width+(r(3)-.5)*4.6;
  // On a steep outcrop only a thinner dusting sticks to the hard bed.
  // Sample the bare slope once per site, independently of the vehicle.
  const {X,Y}=routeToWorld(f,l);
  let steep=0;
  for(let x=X-15;x<=X+15;x+=4)for(let y=Y-15;y<=Y+15;y+=4){
    const dx=bedHeight(x+.65,y)-bedHeight(x-.65,y);
    const dy=bedHeight(x,y+.65)-bedHeight(x,y-.65);
    steep=Math.max(steep,Math.hypot(dx,dy)/1.3);
  }
  const thickness=1-Math.min(.24,Math.max(0,steep-.10)*1.55);
  return {X,Y,thickness,heading:START_HEADING+(r(4)-.5)*2.7,
          halfLength,halfWidth,seed:1+Math.floor(r(7)*8190)};
}

export function createSandField() {
  const cells=new Map();
  let lastI,lastJ,last,renderX,renderY,visible=[];
  function cell(i,j){
    if(i===lastI&&j===lastJ)return last;
    const key=i+','+j;
    if(!cells.has(key)){
      // Bound the cache on long exhibition runs. Regeneration is deterministic.
      if(cells.size>=256)cells.delete(cells.keys().next().value);
      cells.set(key,make(i,j));
    }
    lastI=i;lastJ=j;
    return last=cells.get(key);
  }
  function site(X,Y){
    const {f,l}=worldToRoute(X,Y);
    return cell(Math.round((f-start)/length),Math.round(l/width));
  }
  function coverage(X,Y){
    const p=site(X,Y);
    if(!p||Math.abs(X-p.X)>radius||Math.abs(Y-p.Y)>radius)return 0;
    return sandWeight(p,X,Y);
  }
  function grip(X,Y){
    const dry=hardGrip(X,Y);
    return dry+(LOOSE_MU-dry)*coverage(X,Y);
  }
  function nearby(X,Y){
    if((X-renderX)**2+(Y-renderY)**2<4)return visible;
    renderX=X;renderY=Y;
    const {f,l}=worldToRoute(X,Y),i0=Math.round((f-start)/length),j0=Math.round(l/width);
    visible=[];
    for(let i=i0-2;i<=i0+2;i++)for(let j=j0-2;j<=j0+2;j++){
      const p=cell(i,j);
      if(p&&(p.X-X)**2+(p.Y-Y)**2<(radius+25)**2)visible.push(p);
    }
    return visible;
  }
  // The renderer only needs nearby sand. An explicit request can look
  // farther ahead without adding distant meshes or changing the map.
  function ahead(origin,heading) {
    const {f,l}=worldToRoute(origin.X,origin.Y);
    const ii=Math.round((f-start)/length),jj=Math.round(l/width);
    const out=[],c=Math.cos(heading),s=Math.sin(heading);
    for(let i=ii-2;i<=ii+2;i++)for(let j=jj-2;j<=jj+2;j++){
      const p=cell(i,j);
      if(!p)continue;
      const x=p.X-origin.X,y=p.Y-origin.Y,along=c*x+s*y;
      if(along>=4 && along>.42*Math.hypot(x,y))out.push(p);
    }
    const distance=p=>(p.X-origin.X)**2+(p.Y-origin.Y)**2;
    return out.sort((a,b)=>distance(a)-distance(b));
  }
  grip.coverage=coverage;
  return {grip,nearby,coverage,site,ahead};
}
