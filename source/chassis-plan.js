import body from './assets/plan/body.png';
import purple from './assets/plan/purple.png';
import right from './assets/plan/right.png';
import left from './assets/plan/left.png';
import { A, B } from './physics.js';
import { cornerScale } from './plan-scale.js';

// Keep the fixed carrier over the turning knuckle, as viewed from above.
// The rebaked frame retains its original pivots. Scale the rotating part
// about each pivot by exactly the same factor as the fixed wheel carrier.
export function mountPlan(grid) {
  const density=122;
  grid.style.setProperty('--model-size',2.24*density+'px');
  grid.style.setProperty('--rotor-size',.56*density*cornerScale+'px');
  grid.style.setProperty('--cue-radius',33*cornerScale+'px');
  grid.style.setProperty('--axle',A*density+'px');
  grid.style.setProperty('--half-track',B*density+'px');
  function image(src,cls) {
    const el=new Image();
    el.src=src; el.alt=''; el.className=cls; el.draggable=false;
    return el;
  }
  const plan=document.createElement('div');
  plan.className='plan';plan.setAttribute('aria-hidden','true');
  plan.append(image(body,'plan-body'));
  const wheels=[...grid.querySelectorAll('.wheel')];
  const layers=[purple,right,left,right];
  wheels.forEach((box,i)=>box.append(image(layers[i],'plan-wheel')));
  grid.append(plan);
}
