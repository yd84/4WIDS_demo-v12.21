// Exercise the preview offline. Observe the real scene without injecting
// commands into the planner or requesting the shot from the renderer.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']});
try{
  const errors=[];
  const page=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  await page.addInitScript(()=>{
    let t=0,queue=[],seed=13;
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
    Object.defineProperty(performance,'now',{value:()=>t});
    window.requestAnimationFrame=f=>queue.push(f);
    const pad=window.pad={id:'8BitDo SN30 Pro USB',index:0,mapping:'standard',connected:true,
      axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
      if(e.detail.isScene)e.detail.onAfterRender=(renderer,scene,camera)=>{
        if(camera.isPerspectiveCamera)window.scene=scene;
      };
    });
    window.advance=(ms=100)=>{
      t+=ms;
      const callbacks=queue;queue=[];callbacks.forEach(f=>f(t));
    };
  });
  const preview=new URL('../dist/turn-preview.html',import.meta.url).href;
  for(const take of ['keyboard','pad','saver','info','finish','reduce']){
    await page.emulateMedia({reducedMotion:take==='reduce'?'reduce':'no-preference'});
    await page.goto(preview);
    const report=await page.evaluate(take=>{
      const q=s=>document.querySelector(s);
      let paired=0,focused=0;
      window.advance(0);
      for(let i=1;i<=(take==='finish'?150:102);i++){
        window.advance();
        const title=q('#turn-title'),layer=q('#traction-comparison');
        if(!title.hidden){
          focused++;
          if(!q('#traction-story').hidden||!q('#suspension-comparison').hidden)throw Error('simultaneous comparisons');
          for(const corner of ['左前','右前','左后','右后']){
            for(const prefix of ['电能流-','转向指令-']){
              if(window.scene.getObjectByName(prefix+corner).visible)throw Error('overlapping flow');
            }
          }
        }
        if(layer.hidden||!layer.classList.contains('turn'))continue;
        const [a,b]=layer.querySelectorAll('span');
        if(a.textContent!=='四轮转向'||b.textContent!=='仅前轮转向')throw Error('stale labels');
        const boxes=[a,b].map(tag=>tag.getBoundingClientRect());
        if(boxes[0].width<=0||boxes[1].width<=0)throw Error('unpaired labels');
        if(boxes[0].left<boxes[1].right&&boxes[1].left<boxes[0].right&&
           boxes[0].top<boxes[1].bottom&&boxes[1].top<boxes[0].bottom)throw Error('overlapping labels');
        paired++;
      }
      return {paired,focused,mode:q('#hint').dataset.mode,phase:q('#shot-ring').dataset.phase};
    },take);
    assert.equal(report.mode,'auto');
    if(take==='reduce'){
      assert.equal(report.focused+report.paired,0);continue;
    }
    assert.ok(report.paired>=28&&report.focused>55);
    if(take==='finish'){
      assert.equal(report.phase,'cooldown');
      assert.equal(await page.locator('#turn-title').isVisible(),false);
      assert.deepEqual(await page.locator('.trail-label').allTextContents(),['独立分配','等转矩分配']);
      continue;
    }
    assert.equal(report.phase,'focus');
    if(take==='saver'||take==='info'){
      const state=await page.evaluate(key=>{
        window.pad.buttons[key].value=1;
        window.advance(17);
        const q=s=>document.querySelector(s);
        return [q('#hint').dataset.mode,q('#screensaver').dataset.page,q('#screensaver').hidden,q('#turn-title').hidden];
      },take==='saver'?9:8);
      assert.deepEqual(state,['auto',take,false,true]);
      continue;
    }
    if(take==='keyboard')await page.keyboard.down('ArrowUp');
    else await page.evaluate(()=>{window.pad.axes[1]=-1;});
    const state=await page.evaluate(()=>{
      window.advance(17);
      const q=s=>document.querySelector(s);
      return [q('#hint').dataset.mode,q('#turn-title').hidden,q('#traction-comparison').hidden,
        +q('[data-key="ArrowUp"]').style.getPropertyValue('--level')];
    });
    assert.deepEqual(state,['quiet',true,true,1]);
    if(take==='keyboard')await page.keyboard.up('ArrowUp');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS · independent steering labels, exclusive overlays, finish, reduced motion, keyboard and SN30 Pro takeover');
}finally{await browser.close();}
