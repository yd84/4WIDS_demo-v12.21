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
    window.advance=({frames=1,ms=100,x=0,rt=0,lt=0,button=false,connected=true,mapping='standard'})=>{
      pad.connected=connected;
      pad.mapping=mapping;
      pad.axes[0]=x;
      pad.buttons[0].pressed=button;
      pad.buttons[7].value=rt;
      pad.buttons[6].value=lt;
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
  const zero=[0,0,0,0];
  await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
  assert.match((await advance()).hint,/左摇杆/);
  assert.deepEqual((await advance({frames:2,x:-1,rt:1,mapping:''})).levels,zero);
  const drift={x:.06,rt:.02,lt:.03};
  assert.equal((await advance({...drift,frames:48})).mode,'countdown');
  const auto=await advance({...drift,frames:49});
  assert.equal(auto.mode,'auto');
  assert.match(auto.hint,/手柄接管/);
  const delay=Number(await page.locator('#screensaver').getAttribute('data-delay-seconds'))*1000;
  assert.equal((await advance({...drift,ms:delay-1})).frost,false);
  assert.equal((await advance({...drift,ms:1})).frost,true);
  const drive={x:-.55,rt:.52};
  const manual=await advance(drive);
  assert.equal(manual.frost,false);
  assert.equal(manual.mode,'quiet');
  assert.deepEqual(manual.levels,[.5,0,.5,0]);
  assert.equal((await advance({...drive,frames:102})).mode,'quiet');
  const brake=await advance({x:.55,rt:.6,lt:.76});
  assert.deepEqual(brake.levels,[0,.75,0,.5]);
  assert.equal(brake.action,'brake');
  assert.deepEqual((await advance({...drive,connected:false})).levels,zero);
  assert.deepEqual((await advance()).levels,zero);
  await page.reload();
  await advance();
  assert.equal((await advance({lt:.52,frames:4})).action,'brake');
  const reverse=await advance({lt:.52,frames:7});
  assert.equal(reverse.action,'reverse');
  assert.deepEqual(reverse.levels,[0,.5,0,0]);
  assert.equal((await advance({rt:.52})).action,'brake');
  assert.deepEqual((await advance()).levels,zero);
  await page.keyboard.down('ArrowRight');
  assert.deepEqual((await advance(drive)).levels,[0,0,0,1]);
  await page.keyboard.up('ArrowRight');
  await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:.4,brake:0,steer:-.3,direction:1}));
  assert.deepEqual((await advance(drive)).levels,[.4,0,0,.3]);
  assert.deepEqual((await advance({x:.55,frames:2})).levels,[0,0,0,.5]);
  await advance({frames:101});
  assert.equal((await advance({ms:delay})).frost,true);
  const tap=await advance({button:true});
  assert.equal(tap.mode,'quiet');
  assert.equal(tap.frost,false);
  assert.deepEqual(tap.levels,zero);
  await page.reload();
  await advance({frames:150});
  const story=page.locator('#traction-story');
  assert.equal(await story.isVisible(),true);
  const during=await advance(drive);
  assert.equal(during.mode,'quiet');
  assert.deepEqual(during.levels,[.5,0,.5,0]);
  assert.equal(await story.isVisible(),false);
  await page.reload();
  await advance({frames:174});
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
  await hold(12);await hold(14);
  assert.deepEqual((await advance()).levels,[1,0,1,0]);
  await page.keyboard.down('ArrowRight');
  assert.deepEqual((await advance()).levels,[0,0,0,1]);
  await page.keyboard.up('ArrowRight');
  assert.deepEqual((await advance()).levels,[1,0,1,0]);
  await hold(12,false);await hold(14,false);
  const raw=()=>advance({mapping:''});
  const press=k=>page.keyboard.press(k);
  await raw();
  await press('p');
  assert.ok(await page.locator('#pad-panel').isVisible());
  assert.match(await page.locator('.pad-name').textContent(),/未映射/);
  await press('Enter');
  await axis(2,1);await press('Enter');
  await axis(2,0);await hold(4);await press('Enter');
  await hold(4,false);await hold(5);await press('Enter');
  assert.match(await page.locator('.pad-info').textContent(),/已保存/);
  assert.deepEqual((await raw()).levels,zero);
  await hold(5,false);await axis(2,.55);await hold(4);
  await raw();
  assert.deepEqual(await page.locator('.pad-bars b').allTextContents(),['50%','0%','100%','0%']);
  if(process.env.PAD_SCREEN)await page.screenshot({path:process.env.PAD_SCREEN});
  await press('p');
  assert.deepEqual((await raw()).levels,zero);
  await hold(4,false);await axis(2,0);await raw();
  await hold(4);await axis(2,.55);
  assert.deepEqual((await raw()).levels,[1,0,.5,0]);
  await page.reload();
  await raw();await hold(5);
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
  const firstPulse=async()=>{
    await connect();
    await page.evaluate(()=>{
      for(let i=0;i<35&&!window.rumble.length;i++)window.advance({rt:1,ms:50});
    });
    const events=await log();
    assert.equal(events.length,1);
    assert.equal(events[0].type,'dual-rumble');
    assert.equal(events[0].duration,58);
  };
  await connect();
  await advance({frames:196});
  assert.deepEqual(await log(),[]); // complete automatic story
  assert.equal((await advance({ms:delay})).frost,true);
  assert.deepEqual(await log(),[]);
  await connect();
  await page.keyboard.down('ArrowUp');
  await advance({frames:46,rt:1});
  await page.keyboard.up('ArrowUp');
  assert.deepEqual(await log(),[]);
  await connect();
  await advance({frames:160,rt:1,ms:50});
  const effects=await log();
  assert.ok(effects.length>=5&&effects.some(e=>e.strongMagnitude>.38));
  for(let i=1;i<effects.length;i++)assert.ok(effects[i].at-effects[i-1].at>=175);
  for(const stop of ['release','disconnect','keyboard','bridge','blur','panel','pause']){
    await firstPulse();
    if(stop==='release')await advance({ms:10});
    if(stop==='disconnect')await advance({connected:false,ms:10});
    if(stop==='keyboard'){await page.keyboard.down('ArrowLeft');await advance({rt:1,ms:10});await page.keyboard.up('ArrowLeft');}
    if(stop==='bridge'){
      await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:1,brake:0,steer:0,direction:1}));
      await advance({rt:1,ms:10});
    }
    if(stop==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    if(stop==='panel')await press('p');
    if(stop==='pause')await page.evaluate(()=>window.FourWheelLab.pause());
    assert.deepEqual((await log()).map(x=>x.type),['dual-rumble','reset'],stop);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await connect();
  await advance({rt:1,frames:50});
  assert.deepEqual(await log(),[]);
  assert.deepEqual(errors,[]);
  console.log('Gamepad simulation passed: standard XInput, D-pad, raw calibration, reload/reset, drift, takeover, disconnect, reverse, keyboard, bridge priority, haptic pulses and cancellation.');
} finally { await browser.close(); }
