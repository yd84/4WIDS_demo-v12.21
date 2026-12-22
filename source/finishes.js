import {compact} from './quality.js';
// Quiet satin housings and one shared motion colour. No texture maps,
// animated glints or independent animation clocks in the detail views.
import {T,addMesh} from './vehicle-kit.js';
export const TAU=2*Math.PI;
const satin=color=>new T.MeshStandardMaterial({color,roughness:.58,metalness:.18});
export const m={
  body:satin('#b2b8bd'), face:satin('#cdd1d3'), edge:satin('#e0e3e3'),
  recess:satin('#747c85'), joint:satin('#525a64'), sleeve:satin('#939ca5'),
  active:satin('#8150ad'), index:satin('#664183'), tick:satin('#89919a')
};
// Profiles run along local Y. Add real chamfers that catch the strip lights.
export function ring(g,ri,ro,lo,hi,m,b=.0008,start=0,span=TAU,n=96){
  n=Math.min(n,Math.max(6,Math.ceil((compact?42:80)*span/TAU)));
  b=Math.min(b,(ro-ri)*.4,(hi-lo)*.4);
  const pts=[[ri,lo],[ro-b,lo],[ro,lo+b],[ro,hi-b],[ro-b,hi],[ri+b,hi],[ri,hi-b],[ri,lo]];
  const geo=new T.LatheGeometry(pts.map(([r,y])=>new T.Vector2(r,y)),n,start,span);
  const flat=geo.toNonIndexed();geo.dispose();flat.computeVertexNormals();
  return addMesh(g,flat,m);
}
