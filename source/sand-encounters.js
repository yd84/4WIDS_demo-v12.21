import {DT} from './physics.js';
import {sandWeight} from './sand-shape.js';

// Owned by the live cruise, never by the half-second forecast. Keep decisions
// across manual takeovers until the vehicle has driven clear of the site.
export class SandEncounters {
  constructor(field,inView,draw=Math.random){
    this.field=field;
    this.inView=inView;
    this.draw=draw;
    this.passes=new Map();
    // Keep only coordinates for played sites, even after terrain cache eviction.
    this.played=new Set();
    this.first=true;
    this.pending=null;
  }
  start(entry){
    const opening=this.first&&entry;
    this.first=false;
    return opening;
  }
  opening(){
    this.openingSite=this.field.site(0,0);
    this.passes.set(this.openingSite,'story');
  }
  select(car,crossing){
    const distance=p=>Math.hypot(p.X-car.X,p.Y-car.Y);
    for(const p of this.passes.keys())if(distance(p)>55)this.passes.delete(p);
    const c=Math.cos(car.heading),s=Math.sin(car.heading);
    const candidates=this.field.nearby(car.X,car.Y)
      .filter(p=>!this.passes.has(p)&&(p.X-car.X)*c+(p.Y-car.Y)*s>0&&this.inView(p))
      .sort((a,b)=>distance(a)-distance(b));
    for(const p of candidates){
      const route=crossing(p);
      if(!route)continue;
      this.passes.set(p,!this.played.has(p.X+','+p.Y)&&this.draw()<.90?'story':'normal');
      return route;
    }
    return null;
  }
  // Reserve the presentation at first contact, before the reference can
  // paint a single frame. Never interrupt a comparison already released.
  prepare(car,allowed,requested=false){
    if(this.pending){
      if(!allowed||car.tick>=this.deadline||!car.wheels.some(w=>w.sand>.01))this.release();
      return;
    }
    for(const w of car.wheels){
      if(!(w.sand>.01))continue;
      const p=this.field.site(w.X,w.Y);
      if(!p||(!requested&&this.passes.get(p)!=='story'))continue;
      if(!allowed){this.passes.set(p,'normal');break;}
      this.pending=p;
      this.deadline=car.tick+Math.round(3.5/DT);
      break;
    }
  }
  release(){
    if(this.pending)this.passes.set(this.pending,'normal');
    this.pending=null;
  }
  tryStory(wheels,story,transfer,ahead,tick){
    const p=this.pending;
    if(!p||!wheels.some((w,i)=>(transfer&(1<<i))&&
      this.field.site(w.X,w.Y)===p&&sandWeight(p,w.X,w.Y)>0))return false;
    const brief=!ahead.sustained(tick,transfer);
    if(brief&&(p===this.openingSite||!ahead.sustained(tick,transfer,20)))return false;
    if(!story.begin(transfer,brief))return false;
    this.played.add(p.X+','+p.Y);
    this.passes.set(p,'played');
    this.pending=null;
    return true;
  }
}
