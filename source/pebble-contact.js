// A stationary piece of exposed rock is a support surface, not a perimeter
// wall. Use the same facets and placement as the instanced terrain. Only
// stones within one wheel radius get a sampled contact hull.
import {pebbleCell,apronStones,PEBBLE_GRID,stoneRings,stoneCap,VARIANTS} from './pebbles.js';
import {groundHeight,groundGradient,rocksNear} from './world.js';

const forms=Array.from({length:VARIANTS},(_,i)=>stoneRings(i%3,31+i,true));
export function fragmentsNear(X,Y,radius,obstacles=rocksNear){
  const list=[];
  const add=p=>{
    const range=radius+1.28*p.rx;
    if((p.X-X)**2+(p.Y-Y)**2<=range*range)list.push(p);
  };
  // A slab can sit 1.03 m across a cell boundary and has a 0.41 m radius.
  const pad=radius+1.6;
  for(let i=Math.floor((X-pad)/PEBBLE_GRID);i<=(X+pad)/PEBBLE_GRID;i++)
    for(let j=Math.floor((Y-pad)/PEBBLE_GRID);j<=(Y+pad)/PEBBLE_GRID;j++)pebbleCell(i,j,add);
  for(const b of obstacles(X,Y,radius+4))apronStones(b,add);
  return list;
}

// Barycentric samples of sides, shoulders and cap, including every original
// vertex. Bake only once per nearby stone. No per-tick raycasts or GL reads.
export function contactHull(p,ground=groundHeight){
  const {rings,sides}=forms[p.variant],out=[];
  const {X,Y,heading,tilt}=p, c=Math.cos(heading),s=Math.sin(heading);
  const dx=tilt?(ground(X+.12,Y)-ground(X-.12,Y))/.24:0;
  const dy=tilt?(ground(X,Y+.12)-ground(X,Y-.12))/.24:0;
  const nz=1/Math.hypot(1,dx,dy),along=dx*c+dy*s,fx=1/Math.hypot(1,along);
  const base=ground(X,Y)+p.offset;
  // World X,Y,Z are Three.js x,-z,y. The third basis vector is right.
  function transform([x,h,z]){
    x*=p.rx*fx;h*=p.rz*nz;z*=p.ry*fx*nz;
    return [X+x*c-h*dx+z*(s+along*dy),Y+x*s-h*dy-z*(c+along*dx),
            base+h+x*along+z*(s*dx-c*dy)];
  }
  const cap=transform(stoneCap),layers=rings.map(row=>row.map(transform));
  const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function face(a,b,c){
    const n=Math.max(1,Math.ceil(Math.max(length(a,b),length(b,c),length(a,c))/.026));
    for(let i=0;i<=n;i++)for(let j=0;j<=n-i;j++){
      const u=i/n,v=j/n,t=1-u-v;
      out.push(a[0]*t+b[0]*u+c[0]*v,a[1]*t+b[1]*u+c[1]*v,a[2]*t+b[2]*u+c[2]*v);
    }
  }
  for(let i=0;i<sides;i++){
    const k=(i+1)%sides;
    for(let j=1;j<layers.length;j++){
      const a=layers[j-1][i],b=layers[j-1][k],c=layers[j][i],d=layers[j][k];
      face(a,c,b);face(c,d,b);
    }
    face(layers[2][i],cap,layers[2][k]);
  }
  return new Float64Array(out);
}

// The tyre rolls onto the foremost high point before the centre reaches
// it. Evaluate a circular longitudinal section and rounded shoulders over
// the entire steered width. A weakly compliant shoulder avoids a step at
// the sidewall. Support is a maximum, never a sum over overlapping rocks.
export function samplePebbles(w,heading,R,near,ground=groundHeight){
  w.stoneId=null;w.stoneRise=0;w.stoneSlopeX=0;w.stoneSlopeY=0;
  let best=w.h,ax=0,ay=0,dx,dy,c,s;
  for(const p of near){
    const r=1.28*p.rx+.285;
    if((w.X-p.X)**2+(w.Y-p.Y)**2>r*r)continue;
    if(c===undefined){
      c=Math.cos(heading+w.delta);s=Math.sin(heading+w.delta);
      if(ground===groundHeight)({dx,dy}=groundGradient(w.X,w.Y));
      else dx=dy=0;
    }
    const hull=p.hull??=contactHull(p,ground);
    for(let i=0;i<hull.length;i+=3){
      const x=hull[i]-w.X,y=hull[i+1]-w.Y;
      const u=c*x+s*y,v=c*y-s*x;
      if(Math.abs(u)>=R||Math.abs(v)>.158)continue;
      const radial=Math.sqrt(R*R-u*u),edge=Math.max(0,Math.abs(v)-.052);
      const z=hull[i+2]-dx*x-dy*y-(R-radial)-edge*edge/.052;
      if(z<=best)continue;
      best=z;
      w.stoneId=p.id;
      ax=u/Math.max(.065,radial);
      ay=Math.sign(v)*edge/.026;
    }
  }
  if(w.stoneId!==null){
    w.stoneRise=best-w.h;
    w.h=best;
    // Relative to the macroscopic grade; roll-up resistance changes sign
    // across the crest. Feather the transfer from bed to stone over the
    // loaded contact patch (about 5 mm of static tyre compression).
    const share=Math.min(1,w.stoneRise/.005);
    const scale=share/Math.max(1,Math.hypot(ax,ay)/1.35);
    const a=Math.cos(w.delta),b=Math.sin(w.delta);
    w.stoneSlopeX=(a*ax-b*ay)*scale;
    w.stoneSlopeY=(b*ax+a*ay)*scale;
  }
}
