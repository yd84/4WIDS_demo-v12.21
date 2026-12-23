// Offline integration smoke test with real WebGL, controlled simulation time
// and real browser keyboard/pointer events. No changes to the shipping page.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const output=process.argv[2];
if(output)await mkdir(output,{recursive:true});
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},offline:true,deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.addInitScript(()=>{
    let now=0,id=0,seed=7719;
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    Object.defineProperty(performance,'now',{value:()=>now});
    const callbacks=new Map();
    window.requestAnimationFrame=f=>{callbacks.set(++id,f);return id;};
    window.cancelAnimationFrame=id=>callbacks.delete(id);
    window.step=ms=>{now+=ms;const frame=[...callbacks.values()];callbacks.clear();frame.forEach(fn=>fn(now));};
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
      if(e.detail.isScene)e.detail.onAfterRender=(renderer,scene,camera)=>{
        if(camera.isPerspectiveCamera){window.mainScene=scene;window.mainCamera=camera;window.zoom=camera.zoom;}
        if(camera.isPerspectiveCamera) window.pose=camera.matrixWorld.elements.slice();
      };
    });
  });
  await page.goto(new URL(process.env.PI4?'../dist/pi4.html':'../dist/index.html',import.meta.url).href);
  const tick=(n=1,ms=100)=>page.evaluate(([n,ms])=>{for(let i=0;i<n;++i)window.step(ms);},[n,ms]);
  const state=()=>page.evaluate(()=>{
    const q=s=>document.querySelector(s),text=s=>q(s).textContent;
    return {pose:window.pose,mode:q('#hint').dataset.mode,count:text('.hint-count'),speed:+text('#speed'),
      rpm:text('#detail-rpm'),angle:text('#detail-angle'),watts:text('#pack-current'),flow:q('.pack-reading').dataset.flow,
      keys:[...document.querySelectorAll('kbd.on')].map(k=>k.dataset.key),reset:!q('#reset-view').hidden};
  });
  const cdp=await page.context().newCDPSession(page);
  const verifyPlan=async name=>{
    const records=await page.evaluate(()=>Array.from(document.querySelectorAll('.wheel'),wheel=>{
      const layer=wheel.querySelector('.plan-wheel'),bar=wheel.querySelector('.load');
      const measured=+wheel.querySelector('.steer-number').textContent;
      const side=wheel.querySelector('.steer-side').textContent.trim();
      const reading=+bar.querySelector('.force-number').textContent;
      const rotation=Number.parseFloat(layer.style.transform.slice(7));
      const rail=bar.querySelector('.rail'),r=rail.getBoundingClientRect();
      const tile=wheel.getBoundingClientRect(),fill=rail.querySelector('i').getBoundingClientRect();
      const dir=+bar.dataset.direction;
      const dial=wheel.querySelector('.dial'),ctx=dial.getContext('2d');
      const a=rotation*Math.PI/180;
      // Sample the wheel vector inside its shaft, away from the centre dot,
      // scale and blue sector. Leave short arrows to the geometry checks.
      const point=d=>new DOMPoint(d*Math.sin(a),-d*Math.cos(a)).matrixTransform(ctx.getTransform());
      const opacity=d=>{
        const p=point(d);
        return ctx.getImageData(Math.floor(p.x),Math.floor(p.y),1,1).data[3];
      };
      const track=getComputedStyle(rail);
      const label=bar.querySelector('.force-label'),quantity=bar.querySelector('.force-number');
      const labelBox=label.getBoundingClientRect(),numberBox=bar.querySelector('.force').getBoundingClientRect();
      const row=bar.getBoundingClientRect(),unit=tile.height/213;
      const right=wheel.matches(':nth-child(even)');
      const gaps=[labelBox,numberBox].map(box=>(right?r.left-box.right:box.left-r.right)/unit);
      const valueColor=getComputedStyle(quantity).color;
      return {dir,title:bar.title,
        vector:reading<15||(opacity(dir*8)>180&&opacity(-dir*8)<50),
        plain:['::before','::after'].every(p=>getComputedStyle(rail,p).content==='none'),
        within:r.top>=tile.top&&r.bottom<=tile.bottom&&r.left>=tile.left&&r.right<=tile.right,
        scale:track.width==='10px'&&track.height==='102px'&&track.borderRadius==='5px',
        label:label.textContent,legible:labelBox.width>0&&numberBox.top>=labelBox.bottom-.05&&
          numberBox.width>0&&getComputedStyle(label).color===valueColor,
        nearby:gaps.every(gap=>gap>=5&&gap<=7)&&row.left>=tile.left&&row.right<=tile.right&&
          r.top<labelBox.bottom&&r.bottom>numberBox.top,
        valueColor,barColor:getComputedStyle(rail.querySelector('i')).backgroundColor,
        angleLabel:wheel.querySelector('.steer-label').textContent,
        bottom:Math.abs(r.bottom-fill.bottom)<.1,ratio:fill.height/r.height,
        rotation,expected:side==='左'?-measured:measured,reading,
        fraction:+bar.style.getPropertyValue('--fill'),width:bar.scrollWidth-bar.clientWidth,
        loaded:layer.naturalWidth>0&&document.querySelector('.plan-body').naturalWidth>0};
    }));
    assert.equal(records.length,4);
    for(const r of records){
      assert.ok(r.loaded&&r.width<=1);
      assert.ok(r.within&&r.plain&&r.scale&&r.bottom&&r.vector&&r.legible&&r.nearby,JSON.stringify(r));
      assert.equal(r.angleLabel,'转角');
      assert.ok(r.title.startsWith(r.label)&&r.label.length>0,JSON.stringify(r));
      assert.equal(r.valueColor,r.barColor);
      assert.equal(r.valueColor,{'牵引力':'rgb(0, 120, 103)','制动力':'rgb(178, 74, 24)','纵向力':'rgb(50, 67, 62)'}[r.label]);
      assert.ok(Math.abs(r.ratio-r.fraction)<.0001,JSON.stringify(r));
      const mode={ready:[0,'纵向力'],turn:[1,'牵引力'],regen:[-1,'制动力'],reverse:[-1,'牵引力'],'reverse-brake':[1,'制动力']}[name];
      if(mode){
        assert.equal(r.dir,mode[0]);
        assert.ok(r.title.startsWith(mode[1]));
      }
      assert.ok(Math.abs(r.rotation-r.expected)<.001);
      assert.ok(Math.abs(r.fraction-Math.min(r.reading/120,1))<1e-6);
    }
  };
  const grab=async name=>{
    await verifyPlan(name);
    if(!output)return;
    const data=(await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true})).data;
    await writeFile(resolve(output,name+'.png'),Buffer.from(data,'base64'));
  };
  assert.equal(await page.evaluate(()=>!!window.FourWheelLab),true,JSON.stringify(errors));
  await tick(1,16);
  const initial=await state();
  assert.ok(initial.pose);
  await grab('ready');
  const key=key=>page.locator('kbd[data-key="'+key+'"]');
  const hold=async control=>{
    const box=await control.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
  };
  await hold(key('ArrowUp'));
  await tick(13);
  assert.ok((await state()).speed>1);
  await page.keyboard.down('ArrowUp');
  await page.mouse.move(900,390);
  await page.mouse.up();
  assert.deepEqual((await state()).keys,['ArrowUp']);
  await hold(key('ArrowLeft'));
  await tick(4);
  assert.match((await state()).angle,/左/);
  await grab('turn');
  await page.mouse.up();await page.keyboard.up('ArrowUp');
  await page.keyboard.down('ArrowDown');await tick(3);
  assert.equal((await state()).flow,'regen');
  await grab('regen');
  await tick(15);
  assert.match((await state()).rpm,/^−/);
  await grab('reverse');
  await page.keyboard.up('ArrowDown');await tick(15);
  await page.mouse.move(670,435);await page.mouse.down();
  await page.mouse.move(825,527,{steps:4});await page.mouse.up();
  await page.mouse.wheel(0,-450);await page.waitForTimeout(60);
  await tick(6);
  assert.equal((await state()).reset,true);
  await grab('orbit');
  await page.keyboard.press('Home');
  await tick(8);
  const reset=await state();
  assert.equal(reset.reset,false);
  for(let i=0;i<12;i++)assert.ok(Math.abs(reset.pose[i]-initial.pose[i])<1e-6,'orientation restored');
  await page.mouse.move(710,390);await page.mouse.down();
  await page.mouse.move(623,435);await page.mouse.up();await tick(4);
  assert.equal((await state()).reset,true);
  await page.locator('#reset-view').click();
  await tick(9);
  assert.equal((await state()).reset,false);
  await page.keyboard.down('ArrowUp');
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await tick();
  const before=await state();
  assert.deepEqual(before.keys,[]);
  await tick(4);
  assert.deepEqual(await state(),before);
  await page.keyboard.up('ArrowUp');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await tick(1,294900);
  assert.notEqual((await state()).mode,'countdown');
  for(let i=5;i>=1;i--) {
    await tick(i===5?1:10);
    assert.equal((await state()).count,String(i));
  }
  await tick(10);
  assert.equal((await state()).mode,'auto');
  await tick(37);
  await grab('demo');
  const plot=await page.locator('#pack-curve').boundingBox();
  const probe=page.locator('#pack-probe');
  await page.mouse.move(plot.x+plot.width*.94,plot.y+plot.height*.45);
  await tick();
  assert.equal(await probe.isVisible(),true);
  assert.equal((await state()).mode,'auto');
  const inspect=await probe.textContent();
  await grab('inspect');
  await tick(5);
  assert.equal((await probe.textContent()).split('·')[1],inspect.split('·')[1]);
  await page.mouse.move(620,410);
  assert.equal(await probe.isVisible(),false);
  const comparison=await page.evaluate(()=>{
    const svg=document.getElementById('passive-deck');
    const badge=document.getElementById('suspension-comparison');
    const path=id=>document.getElementById(id).getAttribute('d');
    // Wheel impacts change the turn that first sustains the pitch/roll
    // thresholds. Wait for a real event without injecting a camera cue.
    for(let i=0;i<750;i++){
      window.step(100);
      if(+svg.style.opacity<.95)continue;
      const active=path('active-perimeter'),passive=path('passive-perimeter');
      return !badge.hidden && svg.style.opacity===badge.style.opacity &&
        document.getElementById('shot-ring').dataset.phase==='focus' &&
        active!==passive && !/NaN|Infinity/.test(active+passive);
    }
    return false;
  });
  assert.equal(comparison,true,'A close-up shows two independently computed planes');
  await grab('comparison');
  await page.keyboard.press('a');await tick();
  assert.notEqual((await state()).mode,'auto');
  assert.equal(await page.locator('#suspension-comparison').isVisible(),false);
  assert.equal(await page.locator('#passive-deck').isVisible(),false);
  await hold(key('ArrowRight'));
  await page.evaluate(()=>window.FourWheelLab.pause());await tick();
  assert.deepEqual((await state()).keys,[]);
  await page.mouse.up();await page.evaluate(()=>window.FourWheelLab.resume());await tick();
  const invalid=await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true}));
  assert.equal(invalid,false);
  // A late frame must start a full demo interval, not jump straight to frost.
  const glass=page.locator('#screensaver');
  const delay=Number(await glass.getAttribute('data-delay-seconds'))*1000;
  assert.equal(delay,600000);
  await tick(1,307000);
  assert.equal((await state()).mode,'auto');
  await tick(1,delay-1);
  assert.equal(await glass.isVisible(),false);
  await tick(1,1);
  assert.equal(await glass.isVisible(),true);
  assert.deepEqual(await glass.boundingBox(),{x:0,y:0,width:1440,height:900});
  const mark=glass.locator('.saver-brand .mark');
  const wordmark=glass.locator('.word-stack .wordmark');
  const subtitle=glass.locator('.word-stack > span');
  assert.equal(await wordmark.getAttribute('aria-label'),'4WIDS');
  assert.equal(await wordmark.getAttribute('viewBox'),'0 0 488 56');
  assert.equal(await subtitle.textContent(),'四轮独立驱动演示系统');
  const typography=el=>{
    const {fontFamily,fontWeight,letterSpacing,fontSize}=getComputedStyle(el);
    return [fontFamily,fontWeight,Math.round(parseFloat(letterSpacing)/parseFloat(fontSize)*1000)];
  };
  assert.deepEqual(await subtitle.evaluate(typography),await page.locator('#demo-title').evaluate(typography));
  assert.equal(await glass.locator('.mark rect').first().getAttribute('fill'),'#8566A8');
  const [symbol,upper,lower]=await Promise.all([mark.boundingBox(),wordmark.boundingBox(),subtitle.boundingBox()]);
  assert.ok(upper.height > lower.height && upper.height < lower.height*1.10);
  assert.ok(Math.abs(upper.width / upper.height - 488/56)<.02);
  assert.ok(symbol.x+symbol.width<Math.min(upper.x,lower.x));
  assert.ok(upper.y<symbol.y && lower.y+lower.height>symbol.y+symbol.height);
  assert.ok(upper.y+upper.height<lower.y);
  assert.ok(Math.abs(upper.x+upper.width/2-lower.x-lower.width/2)<1);
  const viewport=page.viewportSize();
  assert.ok(upper.width<lower.width && upper.width>lower.width*.85);
  assert.ok(Math.abs((symbol.x+lower.x+lower.width)/2 - viewport.width/2)<viewport.width*.004);
  assert.ok(Math.abs((upper.y+lower.y+lower.height)/2 - viewport.height/2)<viewport.height*.005);
  // The first shortcut only dismisses the saver. A second press works normally.
  const button=page.locator('#fullscreen-toggle');
  const expectFull=async active=>{
    await page.waitForFunction(value=>
      (document.fullscreenElement===document.documentElement)===value &&
      document.querySelector('#fullscreen-toggle').dataset.fullscreen===String(value),
      active,{polling:30,timeout:4000});
  };
  assert.equal(await button.isVisible(),false);
  await page.keyboard.press('f');
  assert.equal(await glass.isVisible(),false);
  assert.equal((await state()).mode,'quiet');
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  await page.keyboard.press('f');
  await expectFull(true);
  await tick(1,300000);await tick(1,delay);
  await page.keyboard.press('p');
  assert.equal(await glass.isVisible(),false);
  assert.equal((await state()).mode,'quiet');
  assert.equal(await page.locator('#pad-panel').isVisible(),false);
  await tick(1,300000);await tick(1,delay);
  assert.equal(await glass.isVisible(),true);
  assert.equal((await state()).mode,'auto');
  const frozenAt=await state();
  await page.mouse.move(120,340);
  await tick(12);
  assert.equal(await glass.isVisible(),true);
  assert.equal((await state()).mode,'auto');
  assert.notEqual((await state()).rpm,frozenAt.rpm);
  await page.keyboard.down('ArrowLeft');
  assert.equal(await glass.isVisible(),false);
  assert.equal(await mark.isVisible(),false);
  await tick();
  assert.deepEqual((await state()).keys,['ArrowLeft']);
  assert.equal(await key('ArrowLeft').evaluate(k=>+k.style.getPropertyValue('--level')),1);
  await page.keyboard.up('ArrowLeft');
  assert.equal(await page.evaluate(()=>document.fullscreenElement===document.documentElement),true);
  const fullButton=await button.boundingBox();
  await page.mouse.move(fullButton.x+fullButton.width/2,fullButton.y+fullButton.height/2);
  await page.waitForTimeout(240);
  assert.equal(await button.evaluate(b=>getComputedStyle(b).opacity),'1');
  await grab('fullscreen-exit');
  await page.mouse.down();await page.mouse.up();
  await expectFull(false);
  await page.waitForTimeout(180);
  await tick();
  await grab('fullscreen-control');
  const enterGlass=async()=>{
    await tick(1,300000);
    await tick(1,delay);
    assert.equal(await glass.isVisible(),true);
  };
  await enterGlass();
  await hold(key('ArrowRight'));
  assert.equal(await glass.isVisible(),false);
  assert.deepEqual((await state()).keys,['ArrowRight']);
  await page.mouse.up();
  await enterGlass();
  await page.evaluate(()=>window.FourWheelLab.submitInput({valid:true,throttle:.25,brake:0,steer:0,direction:1}));
  assert.equal(await glass.isVisible(),false);
  await tick();
  assert.equal(await key('ArrowUp').evaluate(k=>+k.style.getPropertyValue('--level')),.25);
  await enterGlass();
  await page.evaluate(()=>window.FourWheelLab.pause());
  assert.equal(await glass.isVisible(),false);
  await page.evaluate(()=>window.FourWheelLab.resume());
  const sizes=[[940,725],[1920,1080],[2560,1080]];
  for(const [width,height] of sizes) {
    await page.setViewportSize({width,height});await page.waitForTimeout(75);await tick();
    const layout=await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const stage=rect('#stage'),credit=rect('#copyright'),title=rect('#demo-title');
      const plan=rect('.plan');
      const aligned=[...document.querySelectorAll('.dial')].every((e,i)=>{
        const b=e.getBoundingClientRect(), f=stage.width/1600;
        const wheel=e.closest('.wheel'),layer=wheel.querySelector('.plan-wheel'),tyre=layer.getBoundingClientRect();
        const x=(b.left+b.right)/2,y=(b.top+b.bottom)/2+4*f;
        return layer.naturalWidth>0&&Math.abs(x-(tyre.left+tyre.right)/2)<1&&Math.abs(y-(tyre.top+tyre.bottom)/2)<1&&
          Math.abs(x-plan.left-plan.width/2-(i%2?1:-1)*.66*122*f)<1 &&
          Math.abs(y-plan.top-plan.height/2-(7+(i<2?-1:1)*.78*122)*f)<1;
      });
      const clipped=[...document.querySelectorAll('.wheel-readouts,.load,.wheel-heading,.limit,figcaption,#legend,#power-card header,.metrics,.pack-axis')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.innerText);
      return {aspect:stage.width/stage.height,visible:credit.bottom<=innerHeight&&title.top>=0&&stage.left>=0,
        aligned,clipped,gl:document.querySelector('#world').getContext('webgl2').getError()};
    });
    assert.ok(Math.abs(layout.aspect-16/9)<1e-4);assert.ok(layout.visible);assert.ok(layout.aligned);assert.deepEqual(layout.clipped,[]);assert.equal(layout.gl,0);
    if(width===940)await grab('narrow');
  }
  // Exercise a production start on the new patch, including the visible
  // WebGL paths, fade-out, and takeover while the two cars are moving.
  await page.setViewportSize({width:1440,height:900});
  for(const automatic of [true,false]){
    await page.reload();
    await tick(1,0);
    if(automatic)await tick(1,300000);
    else await page.keyboard.down('ArrowUp');
    const observation=await page.evaluate(automatic=>{
      const q=s=>document.querySelector(s);
      const legend=q('#traction-comparison'),deck=q('#suspension-comparison');
      const find=name=>window.mainScene.getObjectByName(name);
      let paired=false,packet=false,maxGap=0,compensation=false,overlap=false,live=0,spray=0;
      const story=q('#traction-story'),labels=new Set(),stages=[0,0,0];
      const quadrants=[...document.querySelectorAll('#wheel-grid .wheel')];
      const gridStyle=getComputedStyle(q('#wheel-grid'));
      const split=parseFloat(gridStyle.getPropertyValue('--divider-shift'));
      const inset=parseFloat(gridStyle.getPropertyValue('--tint-inset'));
      if(!(inset>=3&&inset<=6))throw Error('Missing or oversized gap between wheel tints');
      function checkTints(kind,mask){
        quadrants.forEach((card,j)=>{
          const tint=getComputedStyle(card,'::after');
          if(mask[j]==='0'){
            if(card.dataset.emphasis||tint.content!=='none')throw Error('Unexpected wheel highlight '+j);
            return;
          }
          const gap=j<2?[inset,split+inset]:[inset-split,inset];
          if(card.dataset.emphasis!==kind||tint.content==='none'||parseFloat(tint.left)!==inset||
            parseFloat(tint.right)!==inset||parseFloat(tint.borderTopLeftRadius)<=0||
            parseFloat(tint.top)!==gap[0]||parseFloat(tint.bottom)!==gap[1]||
            getComputedStyle(card.querySelector('.wheel-heading'),'::before').content!=='none')
            throw Error('Tint must stay inside its own wheel quadrant '+j);
          if(+card.style.getPropertyValue('--strength')>.8&&+tint.opacity<.1)throw Error('Invisible tint '+j);
        });
      }
      const flows=['左前','右前','左后','右后'].map(n=>find('电能流-'+n));
      let zoom=1,attached=0,hiddenPower=false,returnFrames=0,restoredPower=false;
      const spans=[...legend.querySelectorAll('.trail-label')],dots=[...legend.querySelectorAll('circle')];
      const labelNames=spans.map(el=>el.textContent);
      const anchors=[];
      const overlaps=(a,b)=>a.right>b.left&&b.right>a.left&&a.top<b.bottom&&b.top<a.bottom;
      function onStrip(mesh,dot){
        const g=mesh.geometry,pos=g.attributes.position;
        const canvas=q('#world'),camera=window.mainCamera;
        const x=dot.cx.baseVal.value,y=dot.cy.baseVal.value;
        let prev=null;
        for(let i=g.drawRange.count/6;i>=0;i--){
          const p=mesh.position.clone().fromBufferAttribute(pos,2*i);
          p.lerp(mesh.position.clone().fromBufferAttribute(pos,2*i+1),.5).project(camera);
          const u=canvas.offsetLeft+(1+p.x)*canvas.clientWidth/2,v=(1-p.y)*canvas.clientHeight/2;
          if(prev){
            const dx=prev.u-u,dy=prev.v-v;
            const t=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1)));
            if(Math.hypot(x-u-dx*t,y-v-dy*t)<.03)return true;
          }
          prev={u,v};
        }
        return false;
      }
      for(let i=0;i<(automatic?135:47);i++){
        window.step(100);
        const others=['右前','左后','右后'];
        const assists=others.map(n=>find('补偿牵引力-'+n)),wires=others.map(n=>find('转向指令-'+n));
        const assist=assists[1],wire=wires[1];
        const ring=find('轮端接地与附着提示').material.uniforms.amber.value;
        if(assist.visible&&ring[0]>.6)paired=true;
        zoom=Math.max(zoom,window.zoom);
        const narrating=automatic&&(!story.hidden||window.zoom>1);
        if(narrating){
          if(flows.some(f=>f.visible))throw Error('Power overlay visible during traction story');
          if(flows.some(f=>Math.abs(f.userData.power)>20))hiddenPower=true;
          if(story.hidden)returnFrames++;
        }else if(automatic&&labels.size===3&&flows.some(f=>f.visible)){
          restoredPower=true;
        }
        if(!story.hidden){
          const kind=story.dataset.stage;
          labels.add(story.textContent.trim());
          if(!deck.hidden||q('#shot-ring').dataset.phase==='focus')overlap=true;
          if(kind==='limit'&&q('.wheel:first-child[data-emphasis=limit]')&&ring[0]>.8)stages[0]++;
          const icons=Array.from(story.querySelectorAll('.story-wheels rect'),r=>Number(r.classList.contains('active'))).join('');
          if(icons!==({limit:'1000',dispatch:'0000',assist:'0111'})[kind])throw Error('Wrong highlighted wheels '+icons);
          checkTints(kind,icons);
          if(kind==='dispatch'&&wires.every(w=>w.visible&&w.material.uniforms.drive.value))stages[1]++;
          const rings=find('轮端接地与附着提示').material.uniforms.assist.value;
          if(kind==='assist'&&rings[0]===0&&rings.slice(1).every(x=>x>.8)&&assists.every((a,j)=>a.visible&&a.material.uniforms.boost.value>.8&&q('.wheel:nth-child('+(j+2)+')[data-emphasis=assist]')))stages[2]++;
        }else checkTints(null,'0000');
        if(wire.visible&&wire.material.uniforms.drive.value>0)packet=true;
        if(find("轮后流沙")?.visible)spray++;
        const trails=[find('独立分配轨迹'),find('等分请求轨迹')];
        const forces=[...document.querySelectorAll('.force-number')].map(n=>Number(n.textContent));
        if(forces[2]-forces[0]>40)compensation=true;
        if(automatic&&(!labels.has('右前、左后、右后轮增加转矩')||!story.hidden||window.zoom>1.000001)){
          if(!legend.hidden||trails.some(m=>m.visible||find(m.name+'端点').visible))
            throw Error('Trails were shown before narration finished at step '+i);
        }
        if(!deck.hidden&&!legend.hidden)overlap=true;
        if(legend.hidden||!trails.every(m=>m.visible&&m.geometry.drawRange.count>0))continue;
        live++;
        if(+legend.style.opacity>.8){
          if(spans.some(t=>t.hidden))throw Error('Missing path label');
          const [a,b]=spans.map(t=>t.getBoundingClientRect());
          if(overlaps(a,b)||[a,b].some(r=>overlaps(r,q('#detail-panel').getBoundingClientRect())||
            (!q('#hint').classList.contains('gone')&&overlaps(r,q('#hint').getBoundingClientRect()))))throw Error('Overlapping path labels');
          if(!trails.every((m,i)=>onStrip(m,dots[i])))throw Error('Anchor moved off trail');
          anchors.push(dots[0].cx.baseVal.value);
          attached++;
        }
        const [a,b]=trails.map(m=>find(m.name+'端点').geometry.attributes.position.array);
        maxGap=Math.max(maxGap,Math.hypot(a[0]-b[0],a[2]-b[2]));
      }
      return {hiddenPower,returnFrames,restoredPower,labelNames,attached,travel:Math.max(...anchors)-Math.min(...anchors),zoom,stages,labels:[...labels],restored:story.hidden&&window.zoom===1,paired,packet,maxGap,spray,live,compensation,overlap,hasSand:!!find('Loose sand')};
    },automatic);
    assert.deepEqual(observation.labelNames,['独立分配','等转矩分配']);
    assert.ok(observation.attached>=18&&observation.travel>10,JSON.stringify(observation));
    assert.deepEqual(observation.labels,automatic?['左前轮附着受限','ECU 重新分配驱动转矩','右前、左后、右后轮增加转矩']:[]);
    assert.ok(observation.restored&&(!automatic||observation.zoom>1.5&&observation.stages.every(n=>n>=13)),JSON.stringify(observation));
    assert.ok(observation.paired&&observation.packet,JSON.stringify({automatic,...observation}));
    assert.ok(observation.spray>0 && observation.live>20 && observation.compensation && observation.hasSand,JSON.stringify(observation));
    assert.ok(observation.maxGap>.08 && !observation.overlap);
    if(automatic){
      assert.equal((await state()).mode,'auto');
      assert.ok(observation.hiddenPower&&observation.returnFrames>=9&&observation.restoredPower,JSON.stringify(observation));
      await grab('sand-compare');
      await page.keyboard.down('ArrowLeft');await tick();
      assert.notEqual((await state()).mode,'auto');
      assert.deepEqual((await state()).keys,['ArrowLeft']);
      await page.keyboard.up('ArrowLeft');
    }else{
      await page.keyboard.up('ArrowUp');
    }
    await tick(88);
    assert.equal(await page.locator('#traction-comparison').isVisible(),false);
    assert.ok(await page.evaluate(()=>['独立分配轨迹','等分请求轨迹'].every(name=>
      !window.mainScene.getObjectByName(name).visible&&!window.mainScene.getObjectByName(name+'端点').visible)));
  }
  // Inspect the synchronized chassis and vehicle highlights at both ends of the story.
  if(output) {
    await page.reload();
    await tick(1,0);await tick(1,300000);await tick(31);
    assert.equal(await page.locator('#traction-story').getAttribute('data-stage'),'limit');
    await grab('limit');
    await tick(45);
    assert.equal(await page.locator('#traction-story').getAttribute('data-stage'),'assist');
    await grab('assist');
  }
  // Take over mid-dispatch. The first input is consumed by the car immediately.
  await page.reload();
  await tick(1,0);await tick(1,300000);await tick(51);
  const caption=page.locator('#traction-story');
  assert.equal(await caption.isVisible(),true);
  assert.equal(await caption.getAttribute('data-stage'),'dispatch');
  await page.keyboard.down('ArrowDown');await tick(1,17);
  assert.equal(await caption.isVisible(),false);
  assert.deepEqual((await state()).keys,['ArrowDown']);
  await tick(7);
  assert.equal(await page.evaluate(()=>window.zoom),1);
  await page.keyboard.up('ArrowDown');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();await tick(1,0);await tick(1,300000);await tick(51);
  assert.equal(await caption.isVisible(),false);
  assert.ok((await state()).speed>0);
  assert.equal(await page.evaluate(()=>window.zoom),1);
  // A complete automatic suspension shot including the first approach
  // frame and all of the return. Preserve the energy accounting throughout.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.reload();await tick(1,0);await tick(1,300000);
  const trace=await page.evaluate(()=>{
    const find=n=>window.mainScene.getObjectByName(n);
    const names=['左前','右前','左后','右后'];
    const energy=names.map(n=>find('电能流-'+n));
    const signals=names.map(n=>find('转向指令-'+n));
    const ecu=find('ECU-转向下发'),ring=document.querySelector('#shot-ring');
    const deck=document.querySelector('#passive-deck');
    const legend=document.querySelector('#suspension-comparison');
    const labels=[...legend.querySelectorAll('span')],dots=[...legend.querySelectorAll('circle')];
    const outlines=['active','passive'].map(name=>document.getElementById(name+'-perimeter'));
    function attached(dot,outline){
      const v=outline.getAttribute('d').match(/-?[0-9.]+/g).map(Number);
      const x=dot.cx.baseVal.value,y=dot.cy.baseVal.value;
      for(let k=0;k<8;k+=2){
        const dx=v[(k+2)%8]-v[k],dy=v[(k+3)%8]-v[k+1];
        const u=Math.max(0,Math.min(1,((x-v[k])*dx+(y-v[k+1])*dy)/(dx*dx+dy*dy||1)));
        if(Math.hypot(x-v[k]-u*dx,y-v[k+1]-u*dy)<.025)return true;
      }
      return false;
    }
    const checks={labels:0,frames:0,positive:false,negative:false,afterDrive:false,afterRegen:false,afterSignal:false};
    // Random driving legs are interrupted when sand becomes visible.
    // Observe the full following cooldown for a fresh steering command.
    for(let i=0;i<2880;i++){
      if(i>=520&&checks.frames>=50&&checks.labels>=45&&Object.values(checks).every(Boolean))break;
      window.step(100);
      const focused=ring.dataset.phase==='focus',after=ring.dataset.phase==='cooldown';
      if(!legend.hidden){
        if(!focused||legend.style.opacity!==deck.style.opacity)throw Error('Suspension keys not aligned with shot');
        const [a,b]=labels.map(tag=>tag.getBoundingClientRect());
        const panel=document.querySelector('#detail-panel').getBoundingClientRect();
        const area=document.querySelector('.scene').getBoundingClientRect();
        if(a.right>=b.left||a.left<area.left||b.right>=panel.left||a.top<area.top||
           a.bottom>=area.top+area.height*.65)throw Error('Suspension keys overlap another display');
        if(!dots.every((dot,i)=>attached(dot,outlines[i])))throw Error('Leader detached from suspension perimeter');
        checks.labels++;
      }
      const pulse=signals.some(m=>m.visible)||ecu.visible;
      if(focused){
        checks.frames++;
        if(pulse||energy.some(m=>m.visible))throw Error('Cable effect leaked into suspension close-up');
      }
      if(after&&pulse)checks.afterSignal=true;
      for(const m of energy){
        const power=m.userData.power;
        if(focused&&power>20)checks.positive=true;
        if(focused&&power<-20)checks.negative=true;
        const tractionShot=!document.querySelector('#traction-story').hidden||(!focused&&window.zoom>1);
        if(m.visible!==(!focused&&!tractionShot&&Math.abs(power)>2))throw Error('Energy overlay out of sync');
        if(after&&m.visible&&power>20)checks.afterDrive=true;
        if(after&&m.visible&&power<-20)checks.afterRegen=true;
      }
    }
    return checks;
  });
  assert.ok(trace.frames>=50&&trace.labels>=45&&Object.values(trace).every(Boolean),JSON.stringify(trace));
  assert.deepEqual(errors,[]);
  // While reversing, a drive command and a braking command have opposite
  // Fx signs to their forward equivalents, although colours retain meaning.
  await page.reload();await tick(1,16);
  await page.keyboard.down('ArrowDown');await tick(19);
  assert.match((await state()).rpm,/^−/);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.down('ArrowUp');await tick(2);
  await grab('reverse-brake');
  await page.keyboard.up('ArrowUp');
  console.log('PASS · mixed input, braking, reverse, return view, blur, idle, history probe, fullscreen, screensaver, takeover, pause, layout, split-grip trajectories and WebGL');
} finally {await browser.close();}
