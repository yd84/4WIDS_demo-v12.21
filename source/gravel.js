// Field units: metres. Gravel cover is shared by the paint, relief and tyres.
// It varies over several contact lengths, independent of the PBR roughness map.
export function gravelCover(X,Y) {
  const bed=.48+.25*Math.cos(.86*X+.43*Y)+.17*Math.sin(1.42*Y-.47*X)
               +.10*Math.cos(3.72*X+1.26*Y)*Math.sin(2.13*Y-1.38*X);
  return Math.min(1,Math.max(0,bed));
}
export function roadRelief(X,Y,cover=gravelCover(X,Y)){
  const ripple=Math.sin(4.72*X+1.6*Y)*Math.cos(2.55*Y-.8*X);
  const ridge=Math.sin(2.11*Y-.52*X+.85*Math.cos(1.6*X));
  return (.35+.65*cover)*(.006*ripple+.009*ridge);
}
