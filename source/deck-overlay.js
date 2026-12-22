import {Euler,Matrix4,Vector3} from 'three';

// Use the same sprung-frame transform as vehicle.js. Remove the reference
// vehicle's translation, heave and yaw only in the presentation. The vehicle
// running in parallel keeps its own world pose, road heights and wheel loads.
export function createDeckGeometry({frame,upperMounts}) {
  const pins=[0,1,3,2].map(i=>upperMounts[i]);
  const centre=pins.reduce((sum,p)=>sum.add(p),new Vector3()).multiplyScalar(.25);
  const local=pins.map(p=>p.clone().sub(centre));
  const active=pins.map(()=>new Vector3()),passive=pins.map(()=>new Vector3());
  const anchor=new Vector3(),rotation=new Euler(),matrix=new Matrix4();
  const planes={active,passive};
  return pose=>{
    anchor.copy(centre).applyMatrix4(frame.matrix);
    rotation.set(Math.atan(pose.roll),0,Math.atan(pose.pitch),'ZXY');
    matrix.makeRotationFromEuler(rotation).setPosition(anchor).premultiply(frame.parent.matrixWorld);
    for(let i=0;i<4;i++){
      active[i].copy(pins[i]).applyMatrix4(frame.matrixWorld);
      passive[i].copy(local[i]).applyMatrix4(matrix);
    }
    return planes;
  };
}

// Intersect a vertical line with the projected upper perimeter. Sampling
// opposite portions of the two outlines keeps the keys separate even when
// both planes coincide. No corner selection or left/right swaps on turns.
export function deckAnchor(points,side){
  let left=Infinity,right=-Infinity,top=Infinity;
  for(const p of points){
    left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);
  }
  const x=(left+right)/2+side*.28*(right-left);
  let y=Infinity;
  for(let i=0;i<4;i++){
    const a=points[i],b=points[(i+1)%4];
    if(a.x===b.x||x<Math.min(a.x,b.x)||x>Math.max(a.x,b.x))continue;
    y=Math.min(y,a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x));
  }
  return {x,y:Number.isFinite(y)?y:top,top};
}

function createDeckLabels(legend){
  const tags=[...legend.querySelectorAll('span')];
  const links=[...legend.querySelectorAll('g')].map(g=>({
    paths:g.querySelectorAll('path'),dot:g.querySelector('circle')
  }));
  function place(i,anchor,x,y){
    const {paths,dot}=links[i];
    const tag=tags[i];
    tag.style.transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0) translate(-50%,-100%)';
    const ax=anchor.x.toFixed(2),ay=anchor.y.toFixed(2);
    const stem=x+(anchor.x-x)*.45;
    const line='M'+ax+' '+ay+'L'+stem.toFixed(2)+' '+y.toFixed(2);
    for(const path of paths)path.setAttribute('d',line);
    dot.setAttribute('cx',ax);dot.setAttribute('cy',ay);
  }
  return (active,passive,width)=>{
    const a=deckAnchor(active,-1),b=deckAnchor(passive,1);
    // All coordinates use logical stage pixels, independent of GL density.
    // Reserve the panel on the right and keep a gap at the centre.
    const y=Math.max(55,Math.min(a.top,b.top)-60);
    const left=Math.max(100,Math.min(width/2-95,a.x-60));
    const right=Math.min(width-87,Math.max(width/2+82,b.x+60));
    place(0,a,left,y);place(1,b,right,y);
  };
}

// Project the actual 3D pivots through the main camera, including the lens
// offset used to centre the car to the left of the detail panel.
export function createDeckOverlay(model) {
  const geometry=createDeckGeometry(model);
  const layer=document.getElementById('passive-deck');
  const legend=document.getElementById('suspension-comparison');
  const drawLabels=createDeckLabels(legend);
  const projected=()=>Array.from({length:4},()=>({x:0,y:0}));
  const activeXY=projected(),passiveXY=projected();
  const solid=layer.querySelector('#active-perimeter');
  const dashed=layer.querySelector('#passive-perimeter');
  const gap=layer.querySelector('.deck-gap');
  const dots=[...layer.querySelectorAll('circle')];
  const point=new Vector3();
  let lastOpacity='';
  function opacity(value) {
    const s=value.toFixed(3);
    if(s===lastOpacity)return;
    lastOpacity=s;
    layer.style.opacity=legend.style.opacity=s;
    legend.hidden=s==='0.000';
    layer.style.display=legend.hidden?'none':'block';
  }
  function path(points,camera,width,height,screen,markers) {
    let d='';
    for(let i=0;i<4;i++){
      point.copy(points[i]).project(camera);
      const x=((1+point.x)*width*.5+(camera.view?.offsetX??0)).toFixed(2);
      const y=((1-point.y)*height*.5).toFixed(2);
      screen[i].x=+x;screen[i].y=+y;
      d+=(i?'L':'M')+x+' '+y;
      if(markers){
        markers[i].setAttribute('cx',x);markers[i].setAttribute('cy',y);
      }
    }
    return d+'Z';
  }
  return {
    hide(){opacity(0);},
    resize(w,h){layer.setAttribute('viewBox','0 0 '+w+' '+h);},
    draw(camera,w,h,pose,weight,viewWidth){
      if(!pose||weight<.001){opacity(0);return;}
      const planes=geometry(pose);
      const active=path(planes.active,camera,w,h,activeXY,dots);
      const passive=path(planes.passive,camera,w,h,passiveXY);
      drawLabels(activeXY,passiveXY,viewWidth);
      solid.setAttribute('d',active);
      dashed.setAttribute('d',passive);
      // Even-odd fill lights only the projected difference. When the two
      // planes coincide the strip has zero area, at every camera angle.
      gap.setAttribute('d',active+passive);
      opacity(weight);
    }
  };
}
