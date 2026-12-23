export const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const signedAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const spacing=.32;
export const radians=Math.PI/180;
export const slowBend={gain:.88,maxCurvature:.64};
export const tightDetour={gain:1.5,maxCurvature:.78};

// Obstacles are deliberately inflated to allow for the vehicle's swept corners.
export function extension(start, goal, count, obstacles, arc, turnSteps=0) {
  const points=[];
  let {X,Y,heading}=start;
  let margin=Infinity, firstUnsafe=count;
  const changeNeeded=signedAngle(goal-heading);
  // A steering arc with a tighter centre and curved shoulders. The integral
  // is exactly one, so headings remain between the entry and exit tangents.
  const fraction=t=>{
    const u=clamp((t-.28)/.44,0,1);
    return .52*t+.48*(u-Math.sin(2*Math.PI*u)/(2*Math.PI));
  };
  for(let i=0;i<count;i++){
    // Spread the heading change along the bend so the entry and exit both
    // carry curvature. The extra horizon checks the exit tangent for hazards.
    const target=arc.sand ? start.heading+28*radians*clamp(((i+1)*spacing-11)/9,0,1) : goal;
    const error=signedAngle(target-heading);
    const curvature=clamp(turnSteps && i<turnSteps ? changeNeeded*(fraction((i+1)/turnSteps)-fraction(i/turnSteps))/spacing : error*arc.gain,
                          -arc.maxCurvature,arc.maxCurvature);
    const change=curvature*spacing;
    X+=spacing*Math.cos(heading+.5*change);
    Y+=spacing*Math.sin(heading+.5*change);
    heading+=change;
    points.push({X,Y,heading,curvature});
    for(const rock of obstacles){
      // On a tight detour use the swept body rectangle plus tracking margin.
      // The rock's bounding circle still contains every vertex of its footprint.
      const dx=rock.X-X,dy=rock.Y-Y,r=Math.max(rock.rx,rock.ry);
      let gap=Math.hypot(dx,dy)-r-1.6;
      if(arc===tightDetour && gap<2){
        const c=Math.cos(heading),s=Math.sin(heading);
        gap=Math.hypot(Math.max(0,Math.abs(c*dx+s*dy)-1.01),
                       Math.max(0,Math.abs(-s*dx+c*dy)-.77))-r-.24;
      }
      margin=Math.min(margin,gap);
      if(gap<0)firstUnsafe=Math.min(firstUnsafe,i);
    }
  }
  return {points,margin,firstUnsafe};
}
