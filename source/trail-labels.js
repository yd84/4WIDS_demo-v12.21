import {Vector3} from 'three';

// Positions come from the two edges of the rendered ribbon, including its
// terrain offset and the camera's asymmetric view. Distances below are
// logical screen pixels, independent of devicePixelRatio and GL resolution.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const fade=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
export function projectRibbon(mesh,camera,width,height,viewWidth,points,turn=false){
  const {position,uv}=mesh.geometry.attributes;
  const last=mesh.geometry.drawRange.count/6;
  if(!mesh.visible||last<1)return 0;
  const end=uv.getY(2*last);
  let n=0;
  for(let i=last;i>=0;i--){
    const k=i*2;
    if(end-uv.getY(k)>(turn?6:3.35))break;
    const p=points[n]??(points[n]=new Vector3());
    p.set((position.getX(k)+position.getX(k+1))*.5,
          (position.getY(k)+position.getY(k+1))*.5,
          (position.getZ(k)+position.getZ(k+1))*.5).project(camera);
    p.x=(1+p.x)*width*.5+(camera.view?.offsetX??0);p.y=(1-p.y)*height*.5;
    if(p.z<-1||p.z>1||p.x<25||p.x>viewWidth-25||p.y<24||p.y>height-28)break;
    p.s=n?points[n-1].s+Math.hypot(p.x-points[n-1].x,p.y-points[n-1].y):0;
    n++;
    if(p.s>(turn?680:255))break;
  }
  return n;
}

function along(points,n,s){
  let i=1;
  while(i<n-1&&points[i].s<s)i++;
  const a=points[i-1],b=points[i];
  const f=clamp((s-a.s)/Math.max(.0001,b.s-a.s),0,1);
  return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f};
}

// The short leader terminates on its own centreline even when the curves
// overlap. The tags are staggered along the path and face opposite sides.
export function placeTrailLabel(points,n,index,side,width,height,obstacles,turn=false){
  if(n<2)return null;
  const length=points[n-1].s;
  if(length<40)return null;
  const hw=turn?(index?68:59):(index?61:53),hh=turn?19:17;
  const target=turn?(index?74:264):(index?111:178);
  const want=Math.min(target,length*(index ? .67 : .94));
  const before=along(points,n,want-35),after=along(points,n,want+35);
  const d=Math.hypot(after.x-before.x,after.y-before.y);
  if(d<2)return null;
  const nx=side*(after.y-before.y)/d,ny=side*(before.x-after.x)/d;
  const gap=hw*Math.abs(nx)+hh*Math.abs(ny)+22;
  // Shift along the same line where needed, never stack or pin to a HUD edge.
  const at=s=>{
    const a=along(points,n,s);
    const x=clamp(a.x+gap*nx,hw+16,width-hw-17);
    const y=clamp(a.y+gap*ny,hh+18,height-hh-22);
    if((x-a.x)*nx+(y-a.y)*ny<gap-14)return null;
    if(obstacles.some(b=>(x+hw>b.l&&x-hw<b.r&&y+hh>b.t&&y-hh<b.b)||
      (a.x>b.l&&a.x<b.r&&a.y>b.t&&a.y<b.b)))return null;
    return {x,y,hw,hh,ax:a.x,ay:a.y,alpha:fade((length-40)/55)};
  };
  let p=at(want);
  for(let delta=4;!p&&delta<=124;delta+=4){
    if(want+delta<length)p=at(want+delta);
    if(!p&&want-delta>=40)p=at(want-delta);
  }
  return p;
}

export function createTrailLabels(solid,dashed){
  const layer=document.querySelector('#traction-comparison');
  const tags=[...layer.querySelectorAll('.trail-label')];
  const links=[...layer.querySelectorAll('g')].map(group=>({
    group,paths:group.querySelectorAll('path'),dot:group.lastElementChild
  }));
  const traces=[solid,dashed],points=[[],[]],counts=[0,0];
  const v=new Vector3();
  const defaults=tags.map(t=>t.textContent),aria=tags[1].getAttribute('aria-label');
  const originalLabel=layer.getAttribute('aria-label');
  let side=1,entrance=0,turn=false;
  function mode(value){
    if(turn===value)return;
    turn=value;entrance=0;
    layer.classList.toggle('turn',turn);
    tags[0].textContent=turn?'四轮转向':defaults[0];
    tags[1].textContent=turn?'仅前轮转向':defaults[1];
    layer.setAttribute('aria-label',turn?'前轮转角相同时的转弯半径对照':originalLabel);
    if(turn)tags[1].removeAttribute('aria-label');
    else tags[1].setAttribute('aria-label',aria);
  }
  function hide(){
    if(!layer.hidden)layer.hidden=true;
    side=1;entrance=0;
  }
  function paint(i,p){
    const tag=tags[i],{group:line,paths,dot}=links[i];
    if(!p){
      tag.hidden=true;line.style.display='none';return;
    }
    const {x,y,hw,hh,ax,ay}=p;
    if(tag.hidden){tag.hidden=false;line.style.display='';}
    tag.style.opacity=line.style.opacity=p.alpha.toFixed(3);
    tag.style.transform='translate3d('+(x-hw).toFixed(2)+'px,'+(y-hh).toFixed(2)+'px,0)';
    const dx=x-ax,dy=y-ay;
    const inset=Math.max(0,1-1/Math.max(Math.abs(dx)/hw,Math.abs(dy)/hh));
    const path='M'+ax.toFixed(2)+' '+ay.toFixed(2)+'l'+(dx*inset).toFixed(2)+' '+(dy*inset).toFixed(2);
    for(const el of paths)el.setAttribute('d',path);
    dot.setAttribute('cx',ax.toFixed(2));dot.setAttribute('cy',ay.toFixed(2));
  }
  return (frame,camera,width,height,viewWidth,car,ox,oy,dt)=>{
    mode(!!frame?.turn);
    if(!frame||frame.weight<.002)return hide();
    for(let i=0;i<2;i++)counts[i]=projectRibbon(traces[i],camera,width,height,viewWidth,points[i],turn);
    if(counts[0]<2&&counts[1]<2)return hide();
    if(turn)side=-frame.side;
    else if(counts[0]>=2&&counts[1]>=2){
      const s=Math.min(125,points[0][counts[0]-1].s,points[1][counts[1]-1].s);
      const a=along(points[0],counts[0],s),b=along(points[1],counts[1],s);
      const u=along(points[0],counts[0],s-55);
      const offset=((a.x-b.x)*(a.y-u.y)-(a.y-b.y)*(a.x-u.x))/Math.max(1,Math.min(55,s));
      // Hysteresis avoids swapping the captions as coincident trails jitter.
      if(Math.abs(offset)>9)side=Math.sign(offset);
    }
    const obstacles=[{l:viewWidth/2-194,r:viewWidth/2+194,t:height-130,b:height}];
    if(turn)obstacles.push({l:viewWidth/2-158,r:viewWidth/2+158,t:12,b:94});
    // Keep both the labels and their anchors off the chassis when orbiting.
    function avoid(X,Y,z,radius){
      v.set(X-ox,z,oy-Y).applyMatrix4(camera.matrixWorldInverse);
      const r=radius*camera.projectionMatrix.elements[5]*height*.5/Math.max(.2,-v.z)+8;
      v.applyMatrix4(camera.projectionMatrix);
      const x=(v.x+1)*width/2+(camera.view?.offsetX??0),y=(1-v.y)*height/2;
      obstacles.push({l:x-r,r:x+r,t:y-r,b:y+r});
    }
    for(const w of car.wheels)avoid(w.X,w.Y,w.hubH,.28);
    avoid(car.X,car.Y,car.z+.24,.46);
    const a=placeTrailLabel(points[0],counts[0],0,side,viewWidth,height,obstacles,turn);
    if(a)obstacles.push({l:a.x-a.hw-8,r:a.x+a.hw+8,t:a.y-a.hh-8,b:a.y+a.hh+8});
    const b=placeTrailLabel(points[1],counts[1],1,-side,viewWidth,height,obstacles,turn);
    if(turn&&(!a||!b||frame.actual.length<42))return hide();
    if(!a&&!b)return hide();
    // Wait until there is room for a comparison during initial trail growth.
    if((!a||!b)&&frame.actual.length<32&&frame.equal.length<32)return hide();
    if(layer.hidden)layer.hidden=false;
    entrance=Math.min(1,entrance+dt/.15);
    layer.style.opacity=(frame.weight*fade(entrance)).toFixed(3);
    paint(0,a);paint(1,b);
  };
}
