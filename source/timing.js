import { DT } from './physics.js';
export const STEP = DT;
export class FixedClock {
  remainder = 0;
  advance(seconds, step) {
    this.remainder += Math.min(.125,Math.max(0,seconds));
    const count = Math.floor(this.remainder/STEP + 1e-9);
    for(let i=0;i<count;i++) step(i===count-1);
    this.remainder = Math.max(0,this.remainder-count*STEP);
    return this.remainder/STEP;
  }
}
