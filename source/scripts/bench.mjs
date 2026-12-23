// Controlled time, a fixed route and a synchronous single-pixel readback.
// Not a presentation FPS counter. Readback includes a GPU fence and its overhead.
import { chromium } from 'playwright';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:[]});
try{
 const page=await browser.newPage({offline:true,viewport:{width:1920,height:1080},deviceScaleFactor:1});
 page.on('pageerror',e=>console.error(e.message));page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,800))});
 await page.addInitScript(()=>{
  let seed=7719,clock=0,i=0;
  Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const raf=new Map();window.realNow=performance.now.bind(performance);
  Object.defineProperty(performance,'now',{value:()=>clock});
  window.requestAnimationFrame=f=>{raf.set(++i,f);return i};window.cancelAnimationFrame=k=>raf.delete(k);
  window.step=t=>{clock=t;const list=[...raf.values()];raf.clear();for(const f of list)f(t)};
  const p=WebGL2RenderingContext.prototype;
  window.s={draw:0,tri:0,sub:0,pixels:0};
  for(const k of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','texSubImage2D']){
   const fn=p[k];p[k]=function(...a){
    if(k==='texSubImage2D'){s.sub++;s.pixels+=(a[4]*a[5])||0}
    else {s.draw++;if(a[0]===4)s.tri+=a[k.includes('Arrays')?2:1]*(k.includes('Instanced')?a.at(-1):1)/3}
    return fn.apply(this,a)
   };
  }
 });
 const url=pathToFileURL(resolve(process.argv[2]||'dist/index.html')).href+(process.argv[3]||'');
 await page.goto(url);await page.waitForTimeout(400);
 const info=await page.evaluate(()=>{
  const gl=document.querySelector('#world').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
  const px=new Uint8Array(4);
  window.run=(start,count,stepSize)=>{
   const rows=[];
   for(let i=0;i<count;i++){
    const t=start+i*stepSize;
    s.draw=s.tri=s.pixels=s.sub=0;
    const a=realNow();step(t);const b=realNow();
    if(s.draw)gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
    const c=realNow();
    rows.push({t,cpu:b-a,total:c-a,...s,w:gl.drawingBufferWidth,h:gl.drawingBufferHeight,speed:document.querySelector('#speed').textContent});
   }
   if(gl.getError())throw Error('WebGL');
   return rows;
  };
  step(0);step(299999);step(300000);
  return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'',size:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
 });
 console.log(JSON.stringify(info));
 const hz=Number(process.env.HZ||60);
 const rows=[];
 for(let i=0;i<16;i++)rows.push(...await page.evaluate(([i,hz])=>run(300000+1000*i+1000/hz,hz,1000/hz),[i,hz]));
 for(const [name,lo,hi] of [['entry',.2,1.2],['sand',2.6,8.1],['exit',8.1,11.6],['rock',12,16]]){
  const r=rows.filter(d=>d.t>300000+lo*1000&&d.t<=300000+hi*1000&&d.draw);
  const q=(key,p=.5)=>+r.map(d=>d[key]).sort((a,b)=>a-b)[Math.floor((r.length-1)*p)]?.toFixed(2);
  console.log(name,JSON.stringify({n:r.length,cpu:q('cpu'),total:q('total'),p95:q('total',.95),max:q('total',1),draw:q('draw'),tri:q('tri'),uploads:q('sub'),px:q('pixels'),size:[q('w'),q('h')]}));
 }
 if(process.env.LOG)(await import('node:fs')).writeFileSync(process.env.LOG,JSON.stringify(rows));
}finally{await browser.close()}
