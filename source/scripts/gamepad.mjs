// Exercise the browser's standard gamepad path without requiring a USB pad.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:960,height:600},offline:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(()=>{
    let t=0,queue=[];
    Object.defineProperty(performance,'now',{value:()=>t});
    window.requestAnimationFrame=cb=>queue.push(cb);
    const pad=window.fakePad={id:'8BitDo SN30 Pro USB',index:1,mapping:'standard',connected:true,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[null,pad]});
    window.advance=({frames=1,ms=100,lx=0,ly=0,rx=0,ry=0,button=false,connected=true,mapping='standard'})=>{
      pad.connected=connected;
      pad.mapping=mapping;
      if(mapping==='standard')pad.axes=[lx,ly,rx,ry];
      pad.buttons[10].pressed=button;
      for(let i=0;i<frames;i++) {
        t+=ms;
        const callbacks=queue;
        queue=[];
        callbacks.forEach(cb=>cb(t));
      }
      const keys=[...document.querySelectorAll('#legend kbd')];
      const hint=document.querySelector('#hint');
      return {mode:hint.dataset.mode,hint:hint.innerText,frost:!document.querySelector('#screensaver').hidden,
        action:keys[1].closest('button').dataset.action||'',
        levels:keys.map(k=>Number(Number(k.style.getPropertyValue('--level')).toFixed(6)))};
    };
  });
  const advance=(args={})=>page.evaluate(a=>window.advance(a),args);
  const startAuto=async()=>{
    await advance({ms:299900});
    assert.equal((await advance()).mode,'auto');
  };
  // Check the painted layer after the CSS cascade, not just the input level.
  const fillClip=key=>page.locator('#legend kbd[data-key="'+key+'"]').evaluate(
    k=>getComputedStyle(k,'::after').clipPath);
  const zero=[0,0,0,0];
  await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
  const ready=await advance();
  assert.match(ready.hint,/左杆.*前进.*制动.*右杆.*转向/);
  assert.deepEqual((await advance({lx:1,ry:-1})).levels,zero);
  assert.deepEqual((await advance({frames:1,rx:-1,ly:-1,mapping:''})).levels,zero);
  const drift={lx:-1,ly:-.049,rx:.04,ry:1};
  // Three 100 ms samples above. Check the last idle millisecond and each tick.
  assert.equal((await advance({...drift,ms:294999-300})).mode,'ready');
  for(let n=5;n>0;n--){
    assert.equal((await advance({...drift,ms:n===5?1:1000})).mode,'countdown');
    assert.equal(await page.locator('#hint .hint-count').textContent(),String(n));
  }
  const auto=await advance({...drift,ms:1000});
  assert.equal(auto.mode,'auto');
  assert.match(auto.hint,/手柄接管/);
  const delay=Number(await page.locator('#screensaver').getAttribute('data-delay-seconds'))*1000;
  assert.equal(delay,600000);
  assert.equal((await advance({...drift,ms:delay-1})).frost,false);
  assert.equal((await advance({...drift,ms:1})).frost,true);
  const drive={rx:-.515,ly:-.515};
  const manual=await advance(drive);
  assert.equal(manual.frost,false);
  assert.equal(manual.mode,'quiet');
  assert.deepEqual(manual.levels,[.5,0,.5,0]);
  assert.equal(await fillClip('ArrowUp'),'inset(50% 0px 0px)');
  assert.equal(await fillClip('ArrowLeft'),'inset(0px 0px 0px 50%)');
  assert.equal((await advance({...drive,frames:102})).mode,'quiet');
  const brake=await advance({rx:.515,ly:.7575});
  assert.deepEqual(brake.levels,[0,.75,0,.5]);
  assert.equal(await fillClip('ArrowDown'),'inset(0px 0px 25%)');
  assert.equal(await fillClip('ArrowRight'),'inset(0px 50% 0px 0px)');
  assert.equal(brake.action,'brake');
  assert.deepEqual((await advance({...drive,connected:false})).levels,zero);
  assert.deepEqual((await advance()).levels,zero);
  await page.reload();
  await advance();
  assert.equal((await advance({ly:.515,frames:4})).action,'brake');
  const reverse=await advance({ly:.515,frames:7});
  assert.equal(reverse.action,'reverse');
  assert.deepEqual(reverse.levels,[0,.5,0,0]);
  assert.equal(await fillClip('ArrowDown'),'inset(0px 0px 50%)');
  assert.equal((await advance({ly:-.515})).action,'brake');
  assert.deepEqual((await advance()).levels,zero);
  await page.keyboard.down('ArrowRight');
  assert.deepEqual((await advance(drive)).levels,[0,0,0,1]);
  await page.keyboard.up('ArrowRight');
  await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:.4,brake:0,steer:-.3,direction:1}));
  assert.deepEqual((await advance(drive)).levels,[.4,0,0,.3]);
  assert.deepEqual((await advance({rx:.515,frames:2})).levels,[0,0,0,.5]);
  await startAuto();
  assert.equal((await advance({ms:delay})).frost,true);
  const tap=await advance({button:true});
  assert.equal(tap.mode,'quiet');
  assert.equal(tap.frost,false);
  assert.deepEqual(tap.levels,zero);
  await page.reload();
  await startAuto();await advance({frames:50});
  const story=page.locator('#traction-story');
  assert.equal(await story.isVisible(),true);
  const during=await advance(drive);
  assert.equal(during.mode,'quiet');
  assert.deepEqual(during.levels,[.5,0,.5,0]);
  assert.equal(await story.isVisible(),false);
  await page.reload();
  await startAuto();await advance({frames:74});
  assert.equal(await story.isVisible(),true);
  await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:.7,brake:0,steer:0,direction:1}));
  assert.deepEqual((await advance()).levels,[.7,0,0,0]);
  assert.equal(await story.isVisible(),false);
  await page.reload();
  await advance();
  const hold=(button,pressed=true)=>page.evaluate(([i,pressed])=>{
    Object.assign(window.fakePad.buttons[i],{value:Number(pressed),pressed});
  },[button,pressed]);
  const axis=(i,v)=>page.evaluate(([i,v])=>{window.fakePad.axes[i]=v},[i,v]);
  for(const i of [6,7,12,13,14,15]){
    await hold(i);
    assert.deepEqual((await advance()).levels,zero);
    await hold(i,false);
  }
  await page.keyboard.down('ArrowRight');
  assert.deepEqual((await advance(drive)).levels,[0,0,0,1]);
  await page.keyboard.up('ArrowRight');
  assert.deepEqual((await advance(drive)).levels,[.5,0,.5,0]);
  await advance();
  const raw=()=>advance({mapping:''});
  const press=k=>page.keyboard.press(k);
  await raw();
  await press('p');
  assert.ok(await page.locator('#pad-panel').isVisible());
  assert.match(await page.locator('.pad-name').textContent(),/未映射/);
  await press('Enter');
  assert.match(await page.locator('.pad-info').textContent(),/1\/2.*左摇杆/);
  await hold(7);await press('Enter');await hold(7,false);
  assert.match(await page.locator('.pad-info').textContent(),/未识别/);
  await axis(3,1);await press('Enter');
  assert.match(await page.locator('.pad-info').textContent(),/2\/2.*右摇杆/);
  await axis(3,0);await axis(0,1);await press('Enter');
  assert.match(await page.locator('.pad-info').textContent(),/已保存/);
  assert.deepEqual((await raw()).levels,zero);
  await axis(0,.515);await axis(3,1);
  await raw();
  assert.deepEqual(await page.locator('.pad-bars b').allTextContents(),['100%','0%','50%','0%']);
  if(process.env.PAD_SCREEN)await page.screenshot({path:process.env.PAD_SCREEN});
  await press('p');
  assert.deepEqual((await raw()).levels,zero);
  await axis(3,0);await axis(0,0);await raw();
  await axis(3,1);await axis(0,.515);
  assert.deepEqual((await raw()).levels,[1,0,.5,0]);
  await page.reload();
  await raw();await axis(3,-1);
  assert.equal((await raw()).action,'brake');
  await press('p');await press('r');await press('p');
  assert.deepEqual((await raw()).levels,zero);
  await page.keyboard.down('ArrowUp');
  assert.deepEqual((await raw()).levels,[1,0,0,0]);
  await page.keyboard.up('ArrowUp');
  await press('p');
  await advance({connected:false});
  assert.match(await page.locator('.pad-name').textContent(),/等待手柄/);
  await press('Escape');
  assert.equal(await page.locator('#pad-panel').isVisible(),false);
  // Run the actual self-contained file with simulated USB hardware.
  async function connect(){
    await page.reload();
    await page.evaluate(()=>{
      window.rumble=[];
      window.fakePad.vibrationActuator={
        effects:['dual-rumble'],
        playEffect(type,request){
          window.rumble.push({type,...request,at:performance.now()});
          return Promise.resolve('complete');
        },
        reset(){window.rumble.push({type:'reset',at:performance.now()});return Promise.resolve('complete');}
      };
    });
    await advance();
  }
  const log=()=>page.evaluate(()=>window.rumble);
  const info=page.locator('#system-info'),brand=page.locator('.saver-brand');
  const glass=page.locator('#screensaver');
  const expectPage=async name=>{
    assert.equal(await glass.isVisible(),!!name);
    assert.equal(await info.isVisible(),name==='info');
    assert.equal(await brand.isVisible(),name==='saver');
    assert.equal(await glass.getAttribute('aria-hidden'),name==='info'?'false':'true');
    if(name)assert.equal(await glass.getAttribute('data-page'),name);
  };
  const clickPad=async(i,input={})=>{
    await hold(i);
    const state=await advance(input);
    await hold(i,false);await advance(input);
    return state;
  };
  await connect();
  await hold(8);
  assert.equal((await advance()).mode,'ready');
  await expectPage('info');
  assert.equal(await page.locator('#system-info footer kbd').innerText(),'SELECT');
  assert.equal(await page.locator('#info-content').innerText(),'');
  assert.equal(await page.locator('#info-title').innerText(),'四轮独立驱动系统说明');
  assert.deepEqual(await glass.boundingBox(),{x:0,y:0,width:960,height:600});
  await advance({frames:40});
  await expectPage('info');
  await hold(8,false);await advance();await clickPad(8);
  await expectPage(null);
  // Manual START must work before the idle countdown, even during acceleration.
  await advance({ly:-1,frames:3});
  await hold(9);
  assert.equal((await advance({ly:-1})).mode,'auto');
  await expectPage('saver');
  assert.equal((await log()).at(-1).type,'reset');
  await advance({ly:-1,frames:16});
  await expectPage('saver');
  await hold(9,false);await advance();
  await expectPage('saver');
  const resume=await advance(drive);
  assert.equal(resume.mode,'quiet');
  assert.deepEqual(resume.levels,[.5,0,.5,0]);
  await expectPage(null);
  await advance();
  // A wake press consumes every standard button once. Holding it must
  // neither re-enter the saver nor trigger a shortcut on the next frame.
  for(let i=0;i<17;i++){
    assert.equal((await clickPad(9)).mode,'auto');
    await expectPage('saver');
    await hold(i);
    const wake=await advance();
    assert.equal(wake.mode,'quiet','wake button '+i);
    assert.deepEqual(wake.levels,zero);
    await expectPage(null);
    assert.equal((await advance({frames:3})).mode,'quiet');
    await hold(i,false);await advance();
    assert.equal(await page.locator('#stage.dashboard-hidden,#stage.details-hidden').count(),0);
  }
  // Old stick deflections still require a release, but a new key can wake.
  await clickPad(9,{ly:-1});
  await expectPage('saver');
  const blocked=await clickPad(4,{ly:-1});
  assert.equal(blocked.mode,'quiet');
  assert.deepEqual(blocked.levels,zero);
  await advance();
  assert.deepEqual((await advance(drive)).levels,[.5,0,.5,0]);
  await advance();
  // A new stick deflection works in the very same frame as a wake button.
  await clickPad(9);
  const together=await clickPad(1,drive);
  assert.equal(together.mode,'quiet');
  assert.deepEqual(together.levels,[.5,0,.5,0]);
  await advance();
  await clickPad(8);
  await expectPage('info');
  assert.equal((await advance({ms:delay+5000})).mode,'auto');
  await expectPage('info');
  await clickPad(9);
  await expectPage('saver');
  await hold(9);
  assert.equal((await advance()).mode,'quiet');
  await expectPage(null);
  await hold(9,false);
  assert.equal((await advance({ms:294999})).mode,'quiet');
  assert.equal((await advance({ms:1})).mode,'countdown');
  assert.equal((await advance({ms:5000})).mode,'auto');
  await advance({ms:delay-1});
  await expectPage(null);
  await advance({ms:1});
  await expectPage('saver');
  assert.equal(await glass.getAttribute('data-quick'),null);
  assert.equal((await clickPad(8)).mode,'quiet');
  await expectPage(null);
  await clickPad(8);
  await expectPage('info');
  await page.keyboard.down('ArrowUp');
  assert.deepEqual((await advance()).levels,[1,0,0,0]);
  await expectPage(null);
  await page.keyboard.up('ArrowUp');
  await clickPad(8);
  await advance({ms:301000});await advance({ms:delay+1});
  await expectPage('info');
  await clickPad(4);
  await expectPage(null);
  assert.ok(await page.locator('#stage').evaluate(el=>el.classList.contains('dashboard-hidden')));
  await clickPad(9);await advance({button:true});await expectPage(null);
  await clickPad(8);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await expectPage(null);
  const firstPulse=async()=>{
    await connect();
    await advance({ly:-1,ms:10});
    const events=await log();
    assert.equal(events.length,1);
    assert.equal(events[0].type,'dual-rumble');
    assert.equal(events[0].duration,200);
    assert.equal(events[0].strongMagnitude,1);
  };
  // The same thresholds govern takeover, arrows, rumble and calibration.
  await connect();
  await clickPad(9);
  assert.equal((await advance({ly:-.04,rx:.04})).frost,true);
  assert.deepEqual(await log(),[]);
  const engaged=await advance({ly:-.05,rx:.04});
  assert.equal(engaged.frost,false);
  assert.deepEqual(engaged.levels,[.020619,0,0,0]);
  assert.ok(Math.abs((await log()).at(-1).strongMagnitude-.363402062)<1e-8);
  assert.deepEqual((await advance({ly:-.04,rx:.05})).levels,[.010309,0,0,.020619]);
  assert.deepEqual((await advance({ly:-.03,rx:.04})).levels,[0,0,0,.010309]);
  assert.deepEqual((await advance({ly:-.04,rx:.03})).levels,zero);
  assert.deepEqual((await log()).map(e=>e.type),['dual-rumble','reset']);
  await press('p');
  const bars=()=>page.locator('.pad-bars b').allTextContents();
  await advance({ly:-.04,rx:.04});
  assert.deepEqual(await bars(),['0%','0%','0%','0%']);
  await advance({ly:-.05,rx:.05});
  await advance({ly:-.04,rx:.04});
  assert.deepEqual(await bars(),['1%','0%','0%','1%']);
  await press('p');
  assert.deepEqual((await advance({ly:-.04,rx:.04})).levels,zero);
  assert.deepEqual((await advance({ly:-.06,rx:.06})).levels,zero);
  await advance({ly:-.03,rx:.03});
  assert.deepEqual((await advance({ly:-.05,rx:.05})).levels,[.020619,0,0,.020619]);
  await connect();
  await startAuto();await advance({frames:96});
  assert.deepEqual(await log(),[]); // complete automatic story
  assert.equal((await advance({ms:delay})).frost,true);
  assert.deepEqual(await log(),[]);
  await connect();
  await page.keyboard.down('ArrowUp');
  await advance({frames:46,ly:-1});
  await page.keyboard.up('ArrowUp');
  assert.deepEqual(await log(),[]);
  await connect();
  await advance({frames:160,ly:-1,ms:50});
  const effects=await log();
  assert.ok(effects.length===32);
  for(const [i,e] of effects.entries()){
    assert.equal(e.strongMagnitude,e.weakMagnitude);
    assert.equal(e.strongMagnitude,1);
    assert.equal(e.duration,200);
    if(i)assert.ok(e.at-effects[i-1].at===250);
  }
  // Neutral immediately cancels at speed, including with a held steering axis.
  await advance({rx:1,ms:10});
  assert.ok(Number(await page.locator('#speed').textContent())>0);
  assert.equal((await log()).at(-1).type,'reset');
  const stopped=(await log()).length;
  await advance({lx:-1,rx:-1,ry:1,ly:.04,ms:100,frames:3});
  assert.equal((await log()).length,stopped);
  // Hold each travel for a fresh pulse on both channels.
  for(const [ly,level] of [[-.2725,.25],[-.515,.5],[-.7575,.75],[1,1],[.515,.5],[.2725,.25]]){
    const n=(await log()).length;
    const state=await advance({ms:500,ly,rx:1});
    assert.equal(Math.max(...state.levels.slice(0,2)),level);
    assert.equal((await log()).length,n+1);
    const last=(await log()).at(-1);
    assert.equal(last.type,'dual-rumble');
    assert.ok(Math.abs(last.strongMagnitude-(.35+.65*level))<1e-9);
    assert.equal(last.duration,level===1?200:120);
    assert.equal(last.strongMagnitude,last.weakMagnitude);
  }
  await connect();
  await advance({rx:-1,frames:5});
  assert.deepEqual(await log(),[]);
  // The reverse dwell provides a reproducible nonzero input at zero speed.
  const held=await advance({ly:.515,ms:100,frames:3});
  assert.equal(held.action,'brake');
  assert.equal(Number(await page.locator('#speed').textContent()),0);
  assert.ok(Math.abs((await log()).at(-1).strongMagnitude-.675)<1e-9);
  assert.equal((await advance({ly:.515,ms:100,frames:8})).action,'reverse');
  assert.ok(Math.abs((await log()).at(-1).strongMagnitude-.675)<1e-9);
  await advance({ms:10});
  assert.equal((await log()).at(-1).type,'reset');
  for(const stop of ['disconnect','keyboard','bridge','blur','panel','pause']){
    await firstPulse();
    if(stop==='disconnect')await advance({connected:false,ms:10});
    if(stop==='keyboard'){await page.keyboard.down('ArrowLeft');await advance({ly:-1,ms:10});await page.keyboard.up('ArrowLeft');}
    if(stop==='bridge'){
      await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:1,brake:0,steer:0,direction:1}));
      await advance({ly:-1,ms:10});
    }
    if(stop==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    if(stop==='panel')await press('p');
    if(stop==='pause')await page.evaluate(()=>window.FourWheelLab.pause());
    assert.deepEqual((await log()).map(x=>x.type),['dual-rumble','reset'],stop);
  }
  // Use the real CSS transitions, sampling their midpoints synchronously.
  await connect();
  const view=()=>page.evaluate(()=>['#panel','#detail-panel','#stage','.scene','#world'].map(selector=>{
    const el=document.querySelector(selector),r=el.getBoundingClientRect(),style=getComputedStyle(el);
    return {x:r.x,y:r.y,w:r.width,h:r.height,opacity:+style.opacity,visible:style.visibility==='visible',inert:el.inert};
  }));
  const settle=()=>page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))).then(()=>true));
  const original=await view();
  for(const [button,index,sign] of [[5,1,1],[4,0,-1]]){
    await hold(button);
    const mode=await page.evaluate(()=>{
      const current=window.advance({frames:1,ms:16});
      for(const anim of document.getAnimations())if(anim instanceof CSSTransition){
        anim.pause();anim.currentTime=anim.effect.getComputedTiming().duration/2;
      }
      return current.mode;
    });
    assert.equal(mode,'ready');
    await expectPage(null);
    const mid=await view();
    assert.ok(mid[index].opacity>0&&mid[index].opacity<1);
    assert.ok(sign*(mid[index].x-original[index].x)>0);
    assert.ok(Math.abs(mid[index].y-original[index].y)<.1);
    assert.deepEqual(mid[1-index],original[1-index]);
    assert.deepEqual(mid.slice(2),original.slice(2));
    await page.evaluate(()=>document.getAnimations().forEach(a=>{if(a instanceof CSSTransition)a.play();}));
    await advance({frames:12});await settle();
    const hidden=await view();
    assert.equal(hidden[index].visible,false);
    assert.equal(hidden[index].opacity,0);
    assert.ok(hidden[index].inert);
    assert.deepEqual(hidden[1-index],original[1-index]);
    assert.deepEqual(hidden.slice(2),original.slice(2));
    await hold(button,false);await advance();
    await hold(button);await advance();await hold(button,false);await advance();
    await settle();
    assert.deepEqual(await view(),original);
  }
  // Shoulder buttons only wake the saver. Their next press still toggles
  // the panels without interrupting an ordinary, unobscured cruise.
  await startAuto();
  assert.ok((await advance({ms:delay})).frost);
  await hold(4);await hold(5);
  const shown=await advance();
  assert.equal(shown.mode,'quiet');assert.ok(!shown.frost);
  await hold(4,false);await hold(5,false);await advance();await settle();
  assert.deepEqual(await view(),original);
  await startAuto();
  await hold(4);await hold(5);
  assert.equal((await advance()).mode,'auto');
  await hold(4,false);await hold(5,false);await advance();await settle();
  assert.ok((await view()).slice(0,2).every(el=>!el.visible));
  assert.deepEqual(await log(),[]);
  // Buttons work together with manual control, without changing force or steering.
  await hold(4);await hold(5);
  assert.deepEqual((await advance(drive)).levels,[.5,0,.5,0]);
  assert.ok(Math.abs((await log()).at(-1).strongMagnitude-.675)<1e-9);
  await hold(4,false);await hold(5,false);await advance();await settle();
  assert.deepEqual(await view(),original);
  await page.emulateMedia({reducedMotion:'reduce'});
  await connect();
  await hold(4);await hold(5);
  await advance({ly:-1,frames:50});
  assert.ok((await view()).slice(0,2).every(el=>!el.visible));
  await clickPad(8);await expectPage('info');
  assert.equal(await glass.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  await clickPad(9);await expectPage('saver');
  assert.equal(await glass.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  assert.deepEqual(await log(),[]);
  assert.deepEqual(errors,[]);
  console.log('Gamepad simulation passed: SELECT/START pages, held sticks, timer, takeover, dual-stick XInput, raw calibration, drift, disconnect, reverse, keyboard, bridge priority, independent L/R, pulsed rumble, reduced motion.');
} finally { await browser.close(); }
