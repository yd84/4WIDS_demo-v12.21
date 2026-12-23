// Smoothing is in real seconds. An interrupted return always starts from
// the visible pose. Never reset an orbit on handover to or from the planner.
const rad = degrees => degrees * Math.PI / 180;
const clamp = (x,min,max) => Math.max(min,Math.min(x,max));
const home = { azimuth:.40, elevation:rad(18.8), distance:11.15 };
const wrapped = x => Math.atan2(Math.sin(x),Math.cos(x));
const pitchLimit = angle => clamp(angle,rad(15.5),rad(75.7));
export function createOrbit(canvas, button, enabled, scale, reduced) {
  const view = {...home}, target = {...home};
  let pointer = null, x, y, returning = null, elapsed = 0;
  function release() {
    if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    pointer = null;
    canvas.classList.remove('dragging');
  }
  function restore() {
    if (!enabled()) return;
    release();
    returning = {...view};
    returning.azimuth = home.azimuth + wrapped(view.azimuth-home.azimuth);
    Object.assign(target,home);
    elapsed = 0;
    if (button === document.activeElement) canvas.focus({preventScroll:true});
  }
  function interrupt() {
    if (returning) Object.assign(target,view);
    returning = null;
  }
  function nudge(horizontal,vertical,dt) {
    if (!enabled() || !(horizontal || vertical)) return;
    interrupt();
    const seconds = dt/Math.hypot(horizontal,vertical);
    target.azimuth += horizontal*rad(72)*seconds;
    target.elevation = pitchLimit(target.elevation+vertical*rad(36)*seconds);
  }
  button.addEventListener('click',restore);
  canvas.addEventListener('dblclick',restore);
  canvas.addEventListener('pointerdown', e => {
    if (!enabled() || e.button !== 0 || pointer !== null) return;
    interrupt();
    pointer = e.pointerId;
    x = e.clientX; y = e.clientY;
    canvas.setPointerCapture(pointer);
    canvas.classList.add('dragging');
    canvas.focus({preventScroll:true});
  });
  canvas.addEventListener('pointermove', e => {
    if (pointer !== e.pointerId || !scale()) return;
    if (!e.buttons && e.pointerType === 'mouse') {release();return;}
    target.azimuth -= (e.clientX-x)/scale()*.007;
    target.elevation = pitchLimit(target.elevation+(e.clientY-y)/scale()*.005);
    x = e.clientX; y = e.clientY;
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,e=>{
    if (pointer === e.pointerId) release();
  });
  canvas.addEventListener('wheel',e=>{
    if (!enabled() || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    interrupt();
    const unit = e.deltaMode===1 ? 16 : e.deltaMode===2 ? canvas.clientHeight : 1;
    target.distance = clamp(target.distance*Math.exp(e.deltaY*unit*.001),4,14);
  },{passive:false});
  function advance(dt) {
    if (reduced.matches) { Object.assign(view,target); returning = null; }
    if (returning) {
      elapsed += dt;
      const t = Math.min(1,elapsed/.62);
      const s = t*t*t*(10+t*(-15+6*t));
      for (const k of ['distance','azimuth','elevation']) view[k] = returning[k]+(home[k]-returning[k])*s;
      if (t === 1) returning = null;
    } else {
      const weight = 1-Math.exp(-36*dt);
      view.azimuth += (target.azimuth-view.azimuth)*weight;
      view.elevation += (target.elevation-view.elevation)*weight;
      view.distance += (target.distance-view.distance)*(1-Math.exp(-12*dt));
    }
    const changed = Math.abs(wrapped(view.azimuth-home.azimuth))>.002 ||
      Math.abs(view.elevation-home.elevation)>.002 || Math.abs(view.distance-home.distance)>.02;
    if (button.hidden === changed) button.hidden = !changed;
    return view;
  }
  return {view, target, release, restore, nudge, advance};
}
