// Approximate a cubic superellipse at each corner. The first two controls
// lie on the straight edge for zero curvature at the seam. The second half
// mirrors the first about the diagonal, with a common tangent at the join.
export function framePath(width,height,reach) {
  const r=Math.min(reach,width/2,height/2);
  const d=.206*r, b=2*d, c=.73*r;
  let path='M'+r+' 0';
  for(const [x,y,u,v] of [[width,0,1,0],[width,height,0,1],[0,height,-1,0],[0,0,0,-1]]){
    const p=(i,j)=>[x-u*i-v*j,y-v*i+u*j].map(n=>+n.toFixed(3)).join(' ');
    path+='L'+p(r,0)+'C'+p(c,0)+' '+p(b,0)+' '+p(d,d)+'S'+p(0,c)+' '+p(0,r);
  }
  return path+'Z';
}

// Only the two floating panels need continuous corners. The map uses CSS.
export function frameSurfaces(){
  if(!CSS.supports('clip-path', 'path("M0 0L1 1Z")'))return;
  for(const el of document.querySelectorAll('#panel,#detail-panel')){
    const reach=parseFloat(getComputedStyle(el).getPropertyValue('--corner'));
    const path=framePath(el.offsetWidth,el.offsetHeight,reach);
    el.style.clipPath='path("'+path+'")';
    el.insertAdjacentHTML('afterbegin','<svg class="frame-edge" aria-hidden="true"><path d="'+path+'"/></svg>');
  }
}
