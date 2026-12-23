import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']
});
try{
  for(const name of ['index.html','pi4.html']){
    const page=await browser.newPage({viewport:{width:1200,height:720},offline:!process.env.TEST_BASE_URL});
    const errors=[];
    page.on('pageerror',error=>errors.push(String(error)));
    await page.addInitScript(()=>{
      let t=0,queue=[],pose;
      Object.defineProperty(performance,'now',{value:()=>t});
      window.requestAnimationFrame=cb=>queue.push(cb);
      const pad=window.pad={id:'8BitDo SN30 Pro USB',index:0,mapping:'standard',connected:true,
        axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
      Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
        if(e.detail.isScene)e.detail.onAfterRender=(renderer,scene,camera)=>{
          if(!camera.isPerspectiveCamera)return;
          const m=camera.matrixWorld.elements;
          pose={yaw:Math.atan2(m[8],m[10]),pitch:Math.asin(m[9])};
        };
      });
      window.step=({keys,frames,ms,throttle})=>{
        pad.axes[1]=-throttle;
        pad.buttons.forEach((b,i)=>b.value=Number(keys.includes(i)));
        for(let i=0;i<frames;i++){
          t+=ms;
          const callbacks=queue;
          queue=[];
          callbacks.forEach(cb=>cb(t));
        }
        const el=id=>document.getElementById(id);
        return {...pose,mode:el('hint').dataset.mode,glass:!el('screensaver').hidden,
          reset:!el('reset-view').hidden,full:!!document.fullscreenElement,
          drive:[...document.querySelectorAll('#legend kbd')].map(k=>+k.style.getPropertyValue('--level'))};
      };
    });
    const file=process.env.TEST_BASE_URL?new URL(name==='index.html'?'':name,process.env.TEST_BASE_URL):
      new URL('../dist/'+name,import.meta.url);
    if(process.env.TEST_REVISION)file.searchParams.set('v',process.env.TEST_REVISION);
    const response=await page.goto(file.href,{timeout:100000});
    if(process.env.TEST_BASE_URL)assert.equal(response.status(),200);
    const step=(keys=[],frames=1,ms=50,throttle=0)=>page.evaluate(a=>window.step(a),{keys,frames,ms,throttle});
    const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,x+' ≠ '+y);
    const home=await step();
    near(home.yaw,.4);
    near(home.pitch,18.8*Math.PI/180);
    const left=await step([14],6);
    assert.ok(left.yaw<home.yaw-.3&&left.reset);
    const up=await step([12],8);
    assert.ok(up.pitch>home.pitch+.2);
    const right=await step([15],4);
    assert.ok(right.yaw>up.yaw+.2);
    const settled=await step([],10),still=await step([],8);
    near(settled.yaw,still.yaw);near(settled.pitch,still.pitch);
    const mid=await step([13],6);
    assert.deepEqual(mid.drive,[0,0,0,0]);
    assert.ok(mid.pitch<still.pitch&&mid.pitch>home.pitch);
    assert.ok(mid.yaw>still.yaw&&mid.yaw<home.yaw);
    const reset=await step([13],10);
    near(reset.pitch,home.pitch);near(reset.yaw,home.yaw);
    assert.ok(!reset.glass&&!reset.reset);
    await step();
    // Exercise native fullscreen with a trusted gesture available.
    await page.keyboard.press('Shift');
    await step([16]);
    const full=on=>page.waitForFunction(on=>!!document.fullscreenElement===on&&
      document.querySelector('#fullscreen-toggle').dataset.fullscreen===String(on),on,{polling:25,timeout:4000});
    await full(true);
    assert.ok((await step([16],8)).full);
    await step();
    await step([16]);
    await full(false);
    await step();
    await page.evaluate(()=>{
      document.documentElement.requestFullscreen=()=>Promise.reject(new Error('Denied by browser'));
    });
    await step([16]);
    assert.ok(await page.locator('#fullscreen-message').isVisible());
    assert.match(await page.locator('#fullscreen-message').innerText(),/键盘 F/);
    await step();
    assert.ok((await step([9])).glass);
    await step();
    const wake=await step([12],12);
    assert.ok(!wake.glass&&!wake.reset&&wake.mode==='quiet');
    near(wake.pitch,home.pitch);
    await step();
    await step([14],6);
    const before=await step([],10);
    assert.ok((await step([9])).glass);
    await step();
    const resumed=await step([13],16);
    assert.ok(!resumed.glass&&resumed.reset&&resumed.mode==='quiet');
    near(resumed.yaw,before.yaw);
    await step();
    await step([13]);
    near((await step([],15)).yaw,home.yaw);
    assert.equal((await step([],1,300000)).mode,'auto');
    const cruise=await step([12,15],6);
    assert.equal(cruise.mode,'auto');
    assert.ok(cruise.yaw>home.yaw&&cruise.pitch>home.pitch);
    const centered=await step([13],14);
    assert.equal(centered.mode,'auto');
    near(centered.yaw,home.yaw);near(centered.pitch,home.pitch);
    const drive=await step([14],5,50,.515);
    assert.equal(drive.mode,'quiet');
    near(drive.drive[0],.5);
    assert.ok(drive.yaw<home.yaw);
    const drivingReset=await step([13],14,50,.515);
    near(drivingReset.drive[0],.5);near(drivingReset.yaw,home.yaw);
    await step([15],4);
    await step();
    await page.keyboard.press('Home');
    const restored=await step([],15);
    near(restored.pitch,home.pitch);near(restored.yaw,home.yaw);
    assert.deepEqual(errors,[]);
    console.log('PASS',file.href,'Down tap and hold, Up/Left/Right, START, HOME, wake-only press, cruise and driving');
    await page.close();
  }
}finally{await browser.close();}
