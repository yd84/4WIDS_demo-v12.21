// Offline, real renderer and physics with a standard SN30 Pro and a controlled RAF.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']});
const output=process.argv[2];
if(output)await mkdir(output,{recursive:true});
try{
  const errors=[];
  const page=await browser.newPage({viewport:{width:1280,height:800},offline:true});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  await page.addInitScript(()=>{
    let time=0,queue=[],seed=142;
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
    Object.defineProperty(performance,'now',{value:()=>time});
    window.requestAnimationFrame=f=>queue.push(f);
    const pad=window.pad={id:'8BitDo SN30 Pro USB',index:0,mapping:'standard',connected:true,
      axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
    window.pulses=[];
    pad.vibrationActuator={playEffect(type,p){window.pulses.push([time,p.duration,p.strongMagnitude]);},
      reset(){window.pulses.push([time,0,0]);}};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    const q=s=>document.querySelector(s);
    window.frame=(button=-1,ms=100,y=0)=>{
      pad.axes[1]=y;
      for(let i=0;i<pad.buttons.length;i++)pad.buttons[i].value=+(button===i);
      time+=ms;
      const callbacks=queue;queue=[];callbacks.forEach(f=>f(time));
      const info=q('#hint'),ring=q('#shot-ring'),box=q('#traction-story');
      const turn=!q('#turn-title').hidden,passive=!q('#suspension-comparison').hidden;
      if(+turn+ +passive+ +(!box.hidden)>1)throw Error('Overlapping close-ups');
      return {mode:info.dataset.mode,route:info.textContent.includes('车辆正在前往演示区域...'),
        auto:info.textContent.includes('智能演示中'),speed:q('#speed').textContent,
        grade:q('#grade').textContent,progress:ring.dataset.progress,glass:!q('#screensaver').hidden,
        shot:turn?'turn':passive?'suspension':!box.hidden?box.dataset.stage:null,
        phase:ring.dataset.phase};
    };
  });
  const step=(...args)=>page.evaluate(a=>window.frame(...a),args);
  const init=async()=>{
    await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
    await step();
  };
  const tap=async button=>{const state=await step(button,17);await step(-1,17);return state;};
  const capture=async name=>{if(output)await page.screenshot({path:output+'/'+name+'.png'});};
  const waitFor=async(name,kind='shot',frames=570)=>{
    const result=await page.evaluate(({name,kind,frames})=>{
      let status;
      for(let i=0;i<frames;i++){
        status=window.frame();
        if(status.mode!=='auto'||status.glass)throw Error('Cruise interrupted: '+JSON.stringify(status));
        if(status[kind]===name)return {status,i};
        const prior=({dispatch:'limit',assist:'dispatch'})[name];
        if(kind==='shot'&&name&&status.shot&&status.shot!==prior)throw Error('Unexpected '+status.shot+' before '+name);
      }
      throw Error('Timed out waiting for '+name+' '+JSON.stringify(status));
    },{name,kind,frames});
    console.log('observed',kind,name,'in',result.i+1,'ticks',result.status.grade);
    return result.status;
  };
  async function freeze(label){
    const paused=await step(0,16);
    await page.waitForTimeout(100);
    const before=await page.screenshot();
    for(const b of [0,0,-1,9,4,2,1,3,-1])assert.deepEqual(await step(b,49000,-1),paused);
    assert.ok(before.equals(await page.screenshot()),'Image changed during freeze: '+label);
    assert.deepEqual(await step(0,16),paused);
    await step(-1,16);
    await capture(label);
  }
  const take=async()=>{
    const s=await step(-1,30,-.515);
    assert.equal(s.mode,'quiet');assert.ok(!s.route&&!s.glass);
    assert.equal((await page.evaluate(()=>window.pulses.at(-1)))[2],.675);
    await step();
  };
  await init();
  await step(-1,50,-1);
  await freeze('manual');
  assert.equal((await page.evaluate(()=>window.pulses.at(-1)))[1],0);
  await init();
  for(const [y,interval,level,pulseMs] of [[-.515,345.099,.675,120],[1,220,1,200],[-.2725,482.192,.5125,120],[.7575,268.703,.8375,120],[-.903,237.197,.935,168]]){
    await step(-1,20,y);
    const n=await page.evaluate(()=>window.pulses.length);
    await step(-1,interval-1,y);
    assert.equal(await page.evaluate(()=>window.pulses.length),n);
    await step(-1,1,y);
    assert.equal(await page.evaluate(()=>window.pulses.length),n+1);
    const [duration,magnitude]=await page.evaluate(()=>window.pulses.at(-1).slice(1));
    assert.equal(duration,pulseMs);
    assert.ok(Math.abs(magnitude-level)<1e-9);
    await step();
  }
  await init();
  assert.ok((await tap(2)).route);
  await capture('approach');
  // Replace before any shot. Holding the new request must never restart it.
  await tap(3);
  for(let i=0;i<6;i++)await step(3);
  await waitFor('suspension');
  for(let i=0;i<9;i++)await step();
  await freeze('suspension');
  // Queue two distinct choices; latest wins, and the playing shot finishes.
  await tap(1);await tap(2);await tap(2);
  assert.equal((await step()).shot,'suspension');
  await waitFor(true,'route',85);
  await waitFor('turn');
  for(let i=0;i<19;i++)await step();
  await freeze('turn');
  await tap(1);
  assert.equal((await step()).shot,'turn');
  await waitFor(true,'route',120);
  await waitFor('limit');
  await waitFor('dispatch','shot',32);
  for(let i=0;i<6;i++)await step();
  await freeze('dispatch');
  await waitFor('assist','shot',32);
  for(let i=0;i<32;i++)await step();
  const finished=await step();
  assert.ok(finished.auto&&!finished.route&&!finished.shot);
  await take();
  await init();
  await tap(9);
  assert.ok((await step()).glass);
  const awake=await tap(1);
  assert.ok(!awake.glass&&!awake.auto&&!awake.route&&!awake.shot);
  assert.ok((await tap(1)).route);
  await waitFor('limit');
  await take();
  await init();
  await tap(2);
  await take();
  await init();
  await tap(8);assert.ok(await page.locator('#system-info').isVisible());
  assert.ok((await tap(2)).route);
  await waitFor('turn');
  await take();
  await init();
  assert.ok((await step(-1,300000)).auto);
  await step(-1,599000);
  await freeze('idle-timer');
  assert.ok(!(await step(-1,500)).glass);
  assert.ok((await step(-1,600)).glass);
  await init();
  await tap(3);
  await step(-1,625000);
  assert.ok(!(await step()).glass);
  await waitFor('suspension');
  await waitFor('cooldown','phase',90);
  assert.ok(!(await step(-1,599000)).glass);
  assert.ok((await step(-1,1100)).glass);
  // A point request after a joystick interrupted the lens return must
  // still produce a complete new shot rather than consuming that return.
  await init();
  await tap(3);
  await waitFor('suspension');
  await take();
  assert.ok((await tap(3)).route);
  await waitFor('suspension');
  await take();
  assert.deepEqual(errors,[]);
  console.log('PASS physical face buttons, pulse spacing, frozen pixels and timers, retarget, queue, all three shots, cruise and takeover');
}finally{await browser.close();}
