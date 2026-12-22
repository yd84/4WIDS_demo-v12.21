// Opt-in hardware check. Count completed application renders at the display's
// actual RAF timestamps. No gl.finish(), readPixels or timer loop in this path.
export function createExhibitionCheck(canvas) {
  const host=document.createElement('output');
  host.style.cssText='position:fixed;z-index:9999;top:1.2vh;left:1vw;padding:9px 14px;border:1px solid #ced7df;border-radius:9px;background:#fff;color:#20303d;box-shadow:0 2px 12px #23344214;font:600 15px/1.65 system-ui,sans-serif;white-space:pre;pointer-events:none';
  document.body.append(host);
  const rows=[[],[]];
  let start=0,last=0,done=false;
  function result(list){
    if(!list.length)return '等待采样';
    const sorted=list.slice().sort((a,b)=>a-b);
    const fps=list.length*1000/list.reduce((a,b)=>a+b,0);
    return fps.toFixed(1)+' 帧/秒   ·   P95 帧间隔 '+sorted[Math.ceil(.95*list.length)-1].toFixed(1)+' ms';
  }
  host.textContent='性能检测  ·  请保持页面在前台，静置进入智能演示';
  return (time,automatic,vehicle)=>{
    if(done)return;
    if(!automatic){
      if(start) {host.textContent='检测中断，刷新页面可重新检测';done=true;}
      return;
    }
    if(!start){start=last=time;host.textContent='正在检测  ·  智能演示前 20 秒';return;}
    const sand=vehicle.wheels.some(w=>w.sand>.5);
    rows[+sand].push(time-last);last=time;
    if(time-start<20000)return;
    done=true;
    const label=innerWidth+' × '+innerHeight+' 窗口   ·   三维缓冲 '+canvas.width+' × '+canvas.height;
    host.textContent=label+'\n松沙    '+result(rows[1])+'\n硬地    '+result(rows[0]);
    console.info('4WIDS',host.textContent);
  };
}
