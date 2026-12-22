// Footprint shared by actual collision resolution and the slow manoeuvre
// planner. A positive gap separates the vehicle and the 12-sided footprint.
// Axes and half-widths are fixed for each rock, independent of camera LOD.
const shapes=new WeakMap();
const halfLength=1.01,halfWidth=.77;
function shape(rock){
  const c=Math.cos(rock.heading),s=Math.sin(rock.heading);
  const vertices=[],axes=[];
  for(let i=0;i<12;i++){
    const x=rock.rx*Math.cos(i*Math.PI/6),y=rock.ry*Math.sin(i*Math.PI/6);
    vertices.push({x:c*x-s*y,y:s*x+c*y});
  }
  for(let i=0;i<6;i++){
    const a=vertices[i],b=vertices[i+1],x=a.y-b.y,y=b.x-a.x,len=Math.hypot(x,y);
    axes.push({x:x/len,y:y/len,width:Math.abs(a.x*x+a.y*y)/len});
  }
  const result={axes,vertices};
  shapes.set(rock,result);
  return result;
}
export function rockGap(X,Y,c,s,rock,normal){
  const dx=rock.X-X,dy=rock.Y-Y;
  const cx=dx*c+dy*s,cy=-dx*s+dy*c;
  const {axes,vertices}=shapes.get(rock)??shape(rock);
  let length=0,width=0;
  for(let i=0;i<6;i++){
    const p=vertices[i];
    length=Math.max(length,Math.abs(p.x*c+p.y*s));
    width=Math.max(width,Math.abs(p.y*c-p.x*s));
  }
  let gap=Math.abs(cx)-halfLength-length,nx=cx>=0?-1:1,ny=0;
  const lateral=Math.abs(cy)-halfWidth-width;
  if(lateral>gap){gap=lateral;nx=0;ny=cy>=0?-1:1;}
  for(const a of axes){
    const x=c*a.x+s*a.y,y=c*a.y-s*a.x;
    const offset=dx*a.x+dy*a.y;
    const d=Math.abs(offset)-a.width-halfLength*Math.abs(x)-halfWidth*Math.abs(y);
    if(d>gap){gap=d;nx=offset>0?-x:x;ny=offset>0?-y:y;}
  }
  if(normal){
    normal.nx=nx;normal.ny=ny;
    normal.px=Math.max(-halfLength,Math.min(halfLength,cx));
    normal.py=Math.max(-halfWidth,Math.min(halfWidth,cy));
  }
  return gap;
}

export function clearance(X,Y,heading,rocks){
  const c=Math.cos(heading),s=Math.sin(heading);
  let gap=1.5;
  for(const rock of rocks){
    const radius=1.28+Math.max(rock.rx,rock.ry)+gap;
    if((rock.X-X)**2+(rock.Y-Y)**2>radius*radius)continue;
    gap=Math.min(gap,rockGap(X,Y,c,s,rock));
  }
  return gap;
}
