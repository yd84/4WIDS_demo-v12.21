// Keep ordered extrema and endpoints at 100 ms intervals. Short events survive
// downsampling, while memory stays constant for an all-day demonstration.
const WINDOW=30, HZ=10, COUNT=WINDOW*HZ+2;
const by=id=>document.getElementById(id);
const setText=(el,v)=>{if(el.textContent!==v)el.textContent=v;};
export function formatWatts(power){
  const magnitude=Math.abs(power),num=magnitude.toFixed(magnitude<10?1:0);
  return Number(num)===0 ? '0' : (power>0?'+':'−')+num;
}
export function createHistory() {
  const bins=Array.from({length:COUNT},()=>({key:-1,t0:0,v0:0,tMin:0,min:0,tMax:0,max:0,t1:0,v1:0}));
  let time=0,key=-1;
  function sample(v,dt) {
    if (!Number.isFinite(v)||!Number.isFinite(dt)||dt<=0) return;
    time+=dt;
    key=Math.floor(time*HZ+1e-8);
    const b=bins[key%COUNT];
    if (b.key!==key) {
      b.key=key;b.t0=b.tMin=b.tMax=time;b.v0=b.min=b.max=v;
    } else {
      if (v<b.min) {b.min=v;b.tMin=time;}
      if (v>b.max) {b.max=v;b.tMax=time;}
    }
    b.t1=time;b.v1=v;
  }
  function visit(end,tail,plot) {
    const from=Math.max(0,Math.floor((end-WINDOW)*HZ)-1);
    let last=-Infinity;
    function emit(t,v) {
      if (t<=last || t>=end-1e-9) return;
      plot(t,v);last=t;
    }
    for (let k=from;k<=key;k++) {
      const b=bins[k%COUNT];if(b.key!==k)continue;
      emit(b.t0,b.v0);
      if(b.tMin<=b.tMax){emit(b.tMin,b.min);emit(b.tMax,b.max);}
      else{emit(b.tMax,b.max);emit(b.tMin,b.min);}
      emit(b.t1,b.v1);
    }
    plot(end,tail);
  }
  // Snap to a retained measurement, not a point interpolated between two
  // peaks. The rolling time window keeps moving under the selected sample.
  function nearest(end,tail,at) {
    if(at<Math.max(0,end-WINDOW)-1e-8 || at>end)return null;
    let t=end,v=tail,best=end-at;
    visit(end,tail,(ts,value)=>{
      const d=Math.abs(ts-at);
      if(ts>=end-WINDOW && d<best){t=ts;v=value;best=d;}
    });
    return {t,v};
  }
  return {sample,visit,nearest,get time(){return time;}};
}

export function createPackChart(){
  const chart=by('pack-chart'),canvas=by('pack-curve'),ctx=canvas.getContext('2d');
  const watts=by('pack-current'),status=by('pack-status'),reading=watts.closest('.pack-reading');
  const history=createHistory(), limit=Number(chart.dataset.limit);
  // Margins in the 1600px design. Match the axis label centres, including
  // the two rightmost columns of pixels reserved for the current marker.
  const L=60,top=12;
  let w,h,R,zero,half,drawFill,regenFill,drawColor,regenColor;
  const probe=by('pack-probe'),caption=probe.firstElementChild;
  let selected=null,lastTime=0,lastPower=0,hideTimer,hideAt=0,frozen=false;
  function dismiss() {
    if(frozen)return;
    selected=null;probe.hidden=true;
    chart.classList.remove('inspecting');
    clearTimeout(hideTimer);
  }
  function showSample() {
    if(!selected)return;
    const age=lastTime-selected.t;
    if(age<0 || age>WINDOW){dismiss();return;}
    const x=R-age*(R-L)/WINDOW, v=selected.v;
    const y=half*(1-Math.max(-1,Math.min(1,v/limit)));
    probe.style.left=x+'px';
    probe.style.setProperty('--value-y',y+'px');
    probe.style.setProperty('--sample-ink',v>0?drawColor:v<0?regenColor:'#5c7181');
    probe.classList.toggle('right',x>(L+R)*.5-12);
    probe.classList.toggle('above',v>0);
    setText(caption,(age<.05?'现在':age.toFixed(1)+' 秒前')+'  ·  '+formatWatts(v)+' W');
    probe.hidden=false;
  }
  chart.addEventListener('pointermove',e=>{
    if(frozen)return;
    if(e.pointerType==='touch'||e.buttons||!w||!lastTime)return dismiss();
    const rect=canvas.getBoundingClientRect();
    const x=(e.clientX-rect.left)*w/rect.width,y=(e.clientY-rect.top)*h/rect.height;
    if(x<L||x>R||y<top||y>zero+half)return dismiss();
    selected=history.nearest(lastTime,lastPower,lastTime-(R-x)*WINDOW/(R-L));
    if(!selected)return dismiss();
    chart.classList.add('inspecting');
    showSample();
    clearTimeout(hideTimer);
    hideAt=performance.now()+3500;
    hideTimer=setTimeout(dismiss,3500);
  },{passive:true});
  for(const event of ['pointerleave','pointerdown','pointercancel'])chart.addEventListener(event,dismiss);
  window.addEventListener('blur',dismiss);
  window.addEventListener('keydown',dismiss);
  function resize(density) {
    dismiss();
    w=chart.clientWidth; h=chart.clientHeight;
    R=w-5;half=(h-top-28)/2;zero=top+half;
    canvas.width=Math.round(w*density);canvas.height=Math.round(h*density);
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    const style=getComputedStyle(by('power-card'));
    drawColor=style.getPropertyValue('--pack-out').trim();
    regenColor=style.getPropertyValue('--pack-in').trim();
    const gradient=(c,dir)=>{
      const g=ctx.createLinearGradient(0,zero,0,zero+dir*half);
      g.addColorStop(0,c+'17');g.addColorStop(1,c+'50');return g;
    };
    drawFill=gradient(drawColor,-1);regenFill=gradient(regenColor,1);
  }
  function draw(rendered,lag) {
    const power=rendered.packPower;
    if (!Number.isFinite(power)||!w||!h) return;
    const num=formatWatts(power),sign=num==='0'?0:Math.sign(power);
    const flow=sign>0?'draw':sign<0?'regen':'idle';
    if (reading.dataset.flow!==flow) reading.dataset.flow=flow;
    setText(status,sign>0?'耗电':sign<0?'回收':'平衡');
    setText(watts,num);

    // The 3D pose is interpolated one fractional physics tick behind the
    // newest sample. Use the same instant for the number, trace and marker.
    const end=Math.max(0,history.time-lag);
    lastTime=end;lastPower=power;
    showSample();
    const yOf=v=>zero-half*v/limit;
    ctx.clearRect(0,0,w,h);
    ctx.beginPath();
    for (const y of [zero-half/2,zero+half/2]) {ctx.moveTo(L,y);ctx.lineTo(R,y);}
    ctx.strokeStyle='#eef2f5';ctx.lineWidth=.95;ctx.stroke();
    ctx.beginPath();
    for (const y of [top,zero+half]) {ctx.moveTo(L,y);ctx.lineTo(R,y);}
    ctx.strokeStyle='#dbe2e7';ctx.lineWidth=1;ctx.stroke();
    ctx.beginPath();ctx.moveTo((L+R)/2,top);ctx.lineTo((L+R)/2,zero+half);
    ctx.setLineDash([2,4]);ctx.stroke();ctx.setLineDash([]);
    ctx.beginPath();ctx.moveTo(L,zero);ctx.lineTo(R,zero);
    ctx.strokeStyle='#95a3ad';ctx.lineWidth=1.15;ctx.stroke();

    const trace=new Path2D(),area=new Path2D();
    let firstX,previousFlat=false;
    history.visit(end,power,(t,v)=>{
      const x=R-(end-t)*(R-L)/WINDOW,y=yOf(Math.max(-limit,Math.min(limit,v)));
      // Leave the neutral baseline grey during a stop. Two semi-transparent
      // half-strokes would otherwise imply draw and recovery at the same time.
      const flat=Math.abs(v)<.05;
      if(firstX===undefined || (flat&&previousFlat))trace.moveTo(x,y);
      else trace.lineTo(x,y);
      if(firstX===undefined){firstX=x;area.moveTo(x,zero);}
      area.lineTo(x,y);
      previousFlat=flat;
    });
    area.lineTo(R,zero);area.lineTo(firstX,zero);area.closePath();
    function halfPlot(direction,color,fill) {
      ctx.save();
      ctx.beginPath();ctx.rect(L,zero+direction*.48,R-L,direction*half);
      ctx.clip();
      ctx.fillStyle=fill;ctx.fill(area);
      ctx.lineWidth=2.1;ctx.lineJoin='round';ctx.lineCap='round';
      ctx.strokeStyle=color;ctx.stroke(trace);
      ctx.restore();
    }
    halfPlot(-1,drawColor,drawFill);halfPlot(1,regenColor,regenFill);
    ctx.beginPath();
    const y=Math.min(zero+half,Math.max(top,yOf(power)));
    ctx.arc(R,y,3.8,0,Math.PI*2);
    ctx.fillStyle=sign>0?drawColor:sign<0?regenColor:'#84919b';ctx.fill();
    ctx.strokeStyle='#fff';ctx.lineWidth=1.1;ctx.stroke();
  }
  function freeze(on){
    frozen=on;
    if(!selected)return;
    if(on){
      clearTimeout(hideTimer);
      hideAt=Math.max(0,hideAt-performance.now());
    }else{
      hideTimer=setTimeout(dismiss,hideAt);
      hideAt+=performance.now();
    }
  }
  return {sample:history.sample,draw,resize,freeze};
}
