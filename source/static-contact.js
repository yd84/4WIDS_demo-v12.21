// A stopped chassis on a slope needs a contact wrench of (Fx, Fy, Mz).
// If a corner cannot support one quarter, alternate projections between
// the four friction disks and the force / yaw equilibrium plane. The
// rectangle is centred, so the three constraint rows are orthogonal.
// Reject a non-converged solution and let the rolling/sliding solver act.
export function staticContact(ws,X,Y,maxForce,yaw=0) {
  const norm=Math.hypot(X,Y);
  let total=0,arm2=0;
  for(const w of ws){
    // The circular bound is conservative for a turned wheel. It also
    // enforces the motor brake limit for any steering angle at rest.
    const cap=Math.min(maxForce,w.mu*w.Fz);
    if(cap<=0)return false;
    total+=cap;
    arm2+=w.x*w.x+w.y*w.y;
    w.contact.holdLimit=cap;
    w.contact.holdX=X/ws.length;
    w.contact.holdY=Y/ws.length;
  }
  if(total<norm)return false;
  for(let pass=0;pass<96;pass++){
    let dx=X,dy=Y,dm=yaw;
    for(const {x,y,contact:c} of ws){
      const f=Math.hypot(c.holdX,c.holdY);
      if(f>c.holdLimit){
        c.holdX*=c.holdLimit/f;c.holdY*=c.holdLimit/f;
      }
      dx-=c.holdX;dy-=c.holdY;
      dm-=x*c.holdY-y*c.holdX;
    }
    if(Math.abs(dx)+Math.abs(dy)+Math.abs(dm)<1e-9)return true;
    for(const {x,y,contact:c} of ws){
      c.holdX+=dx/ws.length-y*dm/arm2;
      c.holdY+=dy/ws.length+x*dm/arm2;
    }
  }
  return false;
}
