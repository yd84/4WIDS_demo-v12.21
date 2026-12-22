import * as T from 'three';
import {compact} from './quality.js';
import {halfLength,halfWidth} from './sand-field.js';

import {createSandSpray} from './sand-spray.js';
import diffuse from './assets/sand_03_diff_1k.jpg';
import normal from './assets/sand_03_nor_gl_1k.jpg';
import roughness from './assets/sand_03_rough_1k.jpg';

// Sand 03, Charlotte Baglioni / Poly Haven, CC0. A tile spans two metres.
// One set of scanned maps is shared by the entire field, including all LODs.
const span=2.56;
function maps(redraw){
  const loader=new T.TextureLoader();
  function tile(src){
    const tex=loader.load(src,redraw);
    tex.wrapS=tex.wrapT=T.RepeatWrapping;

    tex.anisotropy=compact?1:2;
    return tex;
  }
  const map=tile(diffuse);map.colorSpace=T.SRGBColorSpace;
  return {map,normalMap:compact?null:tile(normal),roughnessMap:compact?null:tile(roughness)};
}

// A world-locked rut atlas, separate from the static vertex coverage.
// Only rows touched by tyres are sent after the initial texture upload.
function footprint(p,c,s,renderer){
  const W=compact?1024:2048,H=W/2,px=new Uint8Array(W*H*2),sx=W/(span*p.halfLength),sy=H/(span*p.halfWidth);
  const tex=new T.DataTexture(px,W,H,T.RGFormat);
  tex.minFilter=tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=false;tex.needsUpdate=true;
  let ready=false;
  tex.onUpdate=()=>{ready=true;};
  // A CPU view of the very same array lets Three upload one strided rectangle.
  // It is never bound as a sampler. The full CPU copy survives context loss.
  const source=new T.DataTexture(px,W,H,T.RGFormat),rect=new T.Box2();
  const previous=[];
  // Sweep the tyre between successive axle states. A darker groove and
  // narrow raised shoulders respond to actual settlement and tread travel.
  function imprint(wheels){
    let dirty=false;rect.makeEmpty();
    for(let i=0;i<4;i++){
      const w=wheels[i],dx=w.X-p.X,dy=w.Y-p.Y;
      const x=W*.5+(dx*c+dy*s)*sx,y=H*.5+(dy*c-dx*s)*sy;
      const old=previous[i];
      if(w.sand<.012||w.load<1||x<0||x>W||y<0||y>H){previous[i]=null;continue;}
      if(!old){previous[i]={x,y,arc:0};continue;}
      const du=x-old.x,dv=y-old.y,len=Math.hypot(du,dv);
      if(len<.68)continue;
      if(len>2*sx){previous[i]=null;continue;}
      const pressure=Math.min(1,w.sinkage/.030);
      const radius=(.061+.028*pressure)*sx;
      const pad=Math.ceil(radius+3);
      const l=Math.max(0,Math.floor(Math.min(x,old.x))-pad),r=Math.min(W-1,Math.ceil(Math.max(x,old.x))+pad);
      const bottom=Math.max(0,Math.floor(Math.min(y,old.y))-pad),top=Math.min(H-1,Math.ceil(Math.max(y,old.y))+pad);
      for(let j=bottom;j<=top;j++)for(let h=l;h<=r;h++){
        const u=h+.5-old.x,v=j+.5-old.y;
        const along=(du*u+dv*v)/len,across=(dv*u-du*v)/len;
        const d=Math.sqrt(across*across+Math.max(0,-along,along-len)**2)/radius;
        if(d>1.52)continue;
        const k=(j*W+h)*2;
        const tread=.5+.5*Math.cos((old.arc+along-.43*Math.abs(across))*(65.6/sx));
        const groove=Math.min(1,Math.max(0,(1.06-d)*4))*(.61+.39*tread);
        const lip=Math.max(0,1-Math.abs(d-1.08)*2.9);
        px[k]=Math.max(px[k],Math.round(255*pressure*groove));
        px[k+1]=Math.max(px[k+1],Math.round(240*pressure*lip));
      }
      rect.min.x=Math.min(rect.min.x,l);rect.max.x=Math.max(rect.max.x,r+1);
      rect.min.y=Math.min(rect.min.y,bottom);rect.max.y=Math.max(rect.max.y,top+1);
      old.x=x;old.y=y;old.arc+=len;dirty=true;
    }
    if(dirty&&ready)renderer.copyTextureToTexture(source,tex,rect,rect.min);
  }
  return {tex,imprint};
}

// The ground mesh already carries the sand fraction used by the tyres.
// No transparent duplicate of the terrain and no per-deposit mesh rebuild.
export function createSandSurface(scene,redraw,renderer) {
  const shared=maps(redraw),spray=createSandSpray(scene,renderer);
  const empty=new T.DataTexture(new Uint8Array(2),1,1,T.RGFormat);
  empty.needsUpdate=true;
  const uniforms={
    grainMap:{value:shared.map},sandNormal:{value:shared.normalMap},
    sandRough:{value:shared.roughnessMap},rutMap:{value:empty},
    patchPose:{value:new T.Vector4(0,0,1,0)},
    patchSize:{value:new T.Vector2(span*halfLength,span*halfWidth)}
  };
  const traces=new Map();
  let active=null;
  function update(patches,ox,oy,x,y){
    for(const [p,trace] of traces)if(!patches.includes(p)){
      trace.tex.dispose();traces.delete(p);
    }
    // The local tyre track texture is needed only for the nearest bed.
    // Retain nearby tracks when leaving and re-entering on a tight turn.
    let next=null,range=22*22;
    for(const p of patches){
      const d=(x-p.X)**2+(y-p.Y)**2;
      if(d<range){range=d;next=p;}
    }
    if(next===active)return;
    active=next;
    if(!active){uniforms.rutMap.value=empty;return;}
    const c=Math.cos(active.heading),s=Math.sin(active.heading);
    uniforms.patchPose.value.set(active.X,active.Y,c,s);
    if(!traces.has(active))traces.set(active,footprint(active,c,s,renderer));
    uniforms.rutMap.value=traces.get(active).tex;
  }
  function effects(wheels,dt,ox,oy){
    if(dt<=0)return;
    if(active)traces.get(active).imprint(wheels);
    spray(wheels,dt,ox,oy);
  }
  return {update,effects,uniforms};
}
