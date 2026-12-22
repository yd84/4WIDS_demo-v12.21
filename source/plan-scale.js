// Display only. The centre and wheel pivots stay fixed. The two scales
// meet halfway along each half-axis, so the links and cables stay joined.
export const cornerScale=1.12;
export const centreScale=2-cornerScale;
export function scaleAt(x,pivot){
  return Math.abs(x)<=pivot/2 ? centreScale : cornerScale;
}
export function planCoordinate(x,pivot){
  const end=Math.sign(x)*pivot;
  return Math.abs(x)<=pivot/2 ? centreScale*x : end+(x-end)*cornerScale;
}
