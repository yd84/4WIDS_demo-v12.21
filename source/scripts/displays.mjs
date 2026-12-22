// Device scale factors exercise both the DOM stage fit and scissored views.
// Uses a real animation clock and locally installed Playwright browser engines.
import {chromium,firefox} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const dir=process.argv[2];
if(dir)await mkdir(dir,{recursive:true});
const requested=process.env.TEST_ENGINE||'chromium';
assert.ok(['chromium','firefox','all'].includes(requested));
for(const engine of [chromium,firefox].filter(e=>requested==='all'||e.name()===requested)){
  const name=engine.name();
  const browser=await engine.launch(engine===chromium ? {
    executablePath:process.env.CHROME_PATH||undefined,
    args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']
  }:{timeout:20000});
  try{
    for(const [width,height,deviceScaleFactor] of [[1440,900,2],[1536,864,1.25],[3840,2160,1]]){
      const page=await browser.newPage({viewport:{width,height},deviceScaleFactor,offline:true});
      page.setDefaultTimeout(15000);
      const errors=[];
      let logs=0;
      page.on('console',msg=>{
        if(msg.type()==='error')errors.push(msg.text());
        if(['error','warning'].includes(msg.type())&&logs++<8)console.warn(msg.text().slice(0,300));
      });
      page.on('pageerror',e=>errors.push(String(e)));
      await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
      const get=()=>page.evaluate(()=>{
        const q=s=>document.querySelector(s),b=s=>q(s).getBoundingClientRect();
        const stage=b('#stage'),world=q('#world'),motors=q('#detail-motors').getContext('webgl2');
        const glass=['#panel','#detail-panel'].every(sel=>{
          const style=getComputedStyle(q(sel));
          return style.backdropFilter.includes('blur(')&&style.backgroundColor==='rgba(0, 0, 0, 0)';
        });
        const aligned=[['#world','#stage'],['#detail-motors','#detail-panel']].every(([a,c])=>
          ['left','top','right','bottom'].every(side=>Math.abs(b(a)[side]-b(c)[side])<.1));
        const clip=[...document.querySelectorAll('.wheel-readouts,.load,.wheel-heading,.limit,figcaption,#legend,#power-card header,.metrics,.pack-axis')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.innerText);
        return {boot:!!window.FourWheelLab,error:q('#error').textContent,
          fit:b('#demo-title').top>=0&&b('#copyright').bottom<=innerHeight&&Math.abs(stage.left+stage.right-innerWidth)<.25&&Math.abs(stage.width/stage.height-16/9)<.0001,
          glass,aligned,transparent:motors.getContextAttributes()?.alpha,
          speed:+q('#speed').textContent,clip,buffer:[world.width,world.height],gl:world.getContext('webgl2').getError()||motors.getError()};
      });
      const ready=await get();
      console.log(name,width,height,deviceScaleFactor,JSON.stringify(ready));
      assert.ok(ready.boot && ready.fit && !ready.error && !ready.gl);
      assert.ok(ready.glass && ready.aligned && ready.transparent);
      const frames=await page.evaluate(()=>{
        const rect=sel=>document.querySelector(sel).getBoundingClientRect();
        const stage=rect('#stage'),left=rect('#panel'),right=rect('#detail-panel');
        const s=stage.width/1600, hint=rect('#hint');
        const gaps=[left.left-stage.left,left.top-stage.top,stage.bottom-left.bottom,stage.right-right.right];
        const planClear=[...document.querySelectorAll('.wheel')].every(wheel=>{
          const tyre=wheel.querySelector('.plan-wheel'),b=tyre.getBoundingClientRect();
          const x=(b.left+b.right)/2,y=(b.top+b.bottom)/2;
          const r=parseFloat(getComputedStyle(wheel).getPropertyValue('--cue-radius'));
          const near=el=>{
            const t=el.getBoundingClientRect();
            return Math.hypot(Math.max(0,t.left-x,x-t.right),Math.max(0,t.top-y,y-t.bottom))/s;
          };
          return parseFloat(getComputedStyle(tyre).width)>.56*122 && r>33 &&
            [...wheel.querySelectorAll('.force-label,.force,.rail,.steer')].every(el=>near(el)>r);
        });
        const cornerHits=[];
        for(const el of document.querySelectorAll('#stage,#panel,#detail-panel')){
          const box=el.getBoundingClientRect();
          for(const x of [0,1])for(const y of [0,1]){
            const hit=d=>el.contains(document.elementFromPoint(x?box.right-d*s:box.left+d*s,y?box.bottom-d*s:box.top+d*s));
            cornerHits.push(el.id==='stage' ? !hit(1)&&hit(8) : !hit(3)&&hit(12));
          }
        }
        return {
          planClear,gaps:gaps.every(g=>Math.abs(g/s-24)<.1),
          middle:Math.abs(right.top+right.bottom-stage.top-stage.bottom)<.1,
          corners:cornerHits.length===12&&cornerHits.every(Boolean),
          map:getComputedStyle(document.querySelector('#stage')).borderRadius==='15px'&&
            getComputedStyle(document.querySelector('#stage')).clipPath==='none',
          rims:!document.querySelector('#stage > .frame-edge')&&
            document.querySelectorAll('#panel > .frame-edge,#detail-panel > .frame-edge').length===2,
          baseline:Math.abs((hint.top+hint.bottom)/2-rect('#legend').top-.5*s)<.1,
          plan:Math.abs(rect('#wheel-grid').height/s-426)<.1&&Math.abs(rect('#wheel-grid').width/s-331)<.1
        };
      });
      assert.ok(Object.values(frames).every(Boolean),JSON.stringify(frames));
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction(()=>+document.getElementById('speed').textContent>3,null,{timeout:12000});
      await page.keyboard.down('ArrowRight');
      await page.waitForFunction(()=>document.getElementById('detail-angle').textContent.includes('右'),null,{timeout:8000});
      const moving=await get();
      assert.ok(moving.speed>0 && moving.fit && !moving.gl && !moving.error);
      assert.deepEqual(moving.clip,[]);
      if(dir&&deviceScaleFactor===2)await page.screenshot({path:join(dir,name+'-retina.png'),scale:'css'});
      await page.keyboard.up('ArrowUp');await page.keyboard.up('ArrowRight');
      if(engine===chromium&&deviceScaleFactor===1.25){
        for(const id of ['world','detail-motors']){
          await page.evaluate(id=>{
            const canvas=document.getElementById(id);
            const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
            canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),180),{once:true});
            ext.loseContext();
          },id);
          await page.locator('#error').waitFor({state:'visible',timeout:4000});
          await page.locator('#error').waitFor({state:'hidden',timeout:10000});
          assert.equal((await get()).gl,0);
        }
        await page.keyboard.down('ArrowUp');
        await page.waitForFunction(()=>+document.getElementById('speed').textContent>8,null,{timeout:10000});
        const restored=await get();
        console.log('Context recovery',JSON.stringify(restored));
        assert.equal(restored.gl,0);
        assert.equal(restored.error,'');
        await page.setViewportSize({width:1280,height:800});
        await page.waitForTimeout(350);
        assert.equal((await get()).gl,0);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();}
}
