// Count entries on the normal, offline page. A multi-phase sand demonstration
// counts once. Its trailing comparison is part of that encounter.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const seeds=process.argv.length>2?process.argv.slice(2).map(Number):[13,7719,27,55,216,18,2026,88,42,99];
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']});
const rows=[];
try{
  for(const seed of seeds){
    const page=await browser.newPage({viewport:{width:1440,height:900},offline:true});
    const errors=[];
    page.on('pageerror',error=>errors.push(String(error)));
    await page.addInitScript(start=>{
      let now=0,queue=[],seed=start;
      Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
      Object.defineProperty(performance,'now',{value:()=>now});
      window.requestAnimationFrame=f=>queue.push(f);
      window.update=time=>{
        now=time;const q=queue;queue=[];q.forEach(f=>f(now));
      };
    },seed);
    await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
    const counts=await page.evaluate(()=>{
      const q=s=>document.querySelector(s);
      const ring=q('#shot-ring'),story=q('#traction-story'),hint=q('#hint');
      const counters={turn:0,suspension:0,sand:0};
      let prev='';
      // Keep the original five-minute sampling window after the idle period.
      window.update(0);
      window.update(299900);
      for(let ms=300000;ms<600000;ms+=100){
        window.update(ms);
        if(hint.dataset.mode!=='auto'||!q('#screensaver').hidden)throw Error('Unexpected interruption');
        const active=ring.dataset.phase==='focus';
        if(active&&!story.hidden)throw Error('Overlapping shots');
        const kind=active?(ring.title.includes('转弯')?'turn':'suspension'):(!story.hidden?'sand':'');
        if(kind&&kind!==prev)counters[kind]++;
        prev=kind;
      }
      return counters;
    });
    assert.deepEqual(errors,[]);
    rows.push({seed,...counts});
    console.log(rows.at(-1));
    await page.close();
  }
  console.log('Starts per five minutes',Object.fromEntries(['turn','suspension','sand'].map(k=>
    [k,rows.reduce((sum,row)=>sum+row[k],0)/rows.length])));
}finally{await browser.close();}
