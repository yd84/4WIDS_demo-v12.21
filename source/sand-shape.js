// One footprint in world coordinates for colour, relief and tyre contact.
export function sandWeight(p,X,Y){
  const dx=X-p.X,dy=Y-p.Y,c=Math.cos(p.heading),s=Math.sin(p.heading);
  const u=(dx*c+dy*s)/p.halfLength,v=(dy*c-dx*s)/p.halfWidth;
  if(Math.abs(u)>1.24||Math.abs(v)>1.24)return 0;
  const phase=p.seed*2.39996;
  const a=Math.abs(u+.045*Math.sin(5*v+phase)+.025*Math.cos(10*v-3*u));
  const b=Math.abs(v+.072*Math.sin(6*u+phase)+.045*Math.sin(9*u+3*v));
  const r=Math.pow(a**4+b**4,.25);
  const irregular=.017*Math.sin(14*u+6*v-phase)+.008*Math.cos(28*u-16*v+phase)
                +.005*Math.sin(43*u+19*v-3*phase);
  const t=Math.max(0,Math.min(1,(1.088-r+irregular)/.216,(1.24-Math.max(Math.abs(u),Math.abs(v)))/.12));
  // A narrow loose rim in the existing transition zone. The inner
  // thickness stays slope-dependent and the outer feather still reaches
  // zero. Terrain, tyre grip and the two comparison cars share this mask.
  const edge=Math.max(0,Math.min(1,(r-.82)/.075));
  const thick=p.thickness??1;
  return (thick+(1-thick)*edge*edge*(3-2*edge))*t*t*(3-2*t);
}
