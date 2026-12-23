// Black box: drive into the first formation from the unmodified launch pose.
// Only the display clock is stepped. Physics, wheel inputs and idle handover
// use the same code that ships in the self-contained files.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const out=process.argv[2];
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},offline:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{
    let now=0,queue=[],seed=13;
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
    Object.defineProperty(performance,'now',{value:()=>now});
    window.requestAnimationFrame=f=>queue.push(f);
    window.nextFrame=dt=>{now+=dt;const q=queue;queue=[];q.forEach(f=>f(now));};
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
      if(e.detail.isScene)e.detail.onAfterRender=(r,scene,camera)=>{
        if(camera.isPerspectiveCamera)window.guide=scene.getObjectByName('Cruise guide');
      };
    });
  });
  const step=(n,ms=50)=>page.evaluate(([n,ms])=>{
    for(let i=0;i<n;i++)window.nextFrame(ms);
    const text=id=>document.getElementById(id).textContent;
    return {speed:+text('speed'),rpm:text('detail-rpm'),mode:document.querySelector('#hint').dataset.mode,
      forward:+document.querySelector('#legend [data-key="ArrowUp"]').style.getPropertyValue('--level'),
      visible:window.guide?.visible,reverse:document.querySelector('#legend button[aria-keyshortcuts="ArrowDown"]').dataset.action==='reverse'};
  },[n,ms]);
  const snapshot=async name=>{if(out)await page.screenshot({path:out+'/'+name+'.png'});};
  const press=key=>page.keyboard.down('Arrow'+key);
  const release=key=>page.keyboard.up('Arrow'+key);
  const url=new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href;
  await page.goto(url);
  async function interrupt(){
    await press('Left');
    const manual=await step(1);
    assert.equal(manual.mode,'quiet');assert.equal(manual.visible,false);
    assert.equal(manual.reverse,false);assert.equal(manual.forward,0);
    await release('Left');
  }
  for(const takeover of ['', 'probe', 'reverse']){
    if(takeover)await page.reload();
    await step(1,0);
    await press('Up');await press('Right');await step(18);
    await release('Right');await step(53);await release('Up');
    await step(98,100);
    const atRock=await step(1,290100);
    assert.equal(atRock.speed,0);assert.equal(atRock.mode,'countdown');
    if(!takeover)await snapshot('blocked');
    const approach=await step(17);
    assert.ok(approach.mode==='auto'&&approach.forward>0&&approach.speed>0&&!approach.reverse);
    const probe=await step(17);
    console.log('probe',probe);
    assert.ok(probe.mode==='auto'&&probe.forward>.3&&probe.speed===0&&!probe.visible&&!probe.reverse);
    if(takeover==='probe'){await interrupt();continue;}
    if(!takeover)await snapshot('probe');
    const pause=await step(18);
    assert.ok(pause.mode==='auto'&&pause.speed===0&&!pause.forward&&!pause.reverse&&!pause.visible);
    const reverse=await step(19);
    console.log('reverse',reverse);
    assert.ok(reverse.mode==='auto'&&reverse.visible&&reverse.reverse&&reverse.rpm.startsWith('−'));
    if(takeover==='reverse'){await interrupt();break;}
    await snapshot('backing');
    const clear=await step(92);
    console.log('departure',clear);
    assert.ok(clear.mode==='auto'&&clear.visible&&!clear.reverse&&clear.speed>2&&!clear.rpm.startsWith('−'));
    await snapshot('around');
    const onward=await step(96);
    assert.ok(onward.mode==='auto'&&onward.speed>3&&!onward.reverse);
    await snapshot('clear');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS · idle at rock, forward effort, pause, reverse, rejoin, guide and takeover in both directions');
}finally{await browser.close();}
