import { mountPlan } from './chassis-plan.js';
import { forceFeedback } from './feedback.js';
import { estimateEnvelopes } from './envelope.js';
import { MAX_STEER } from './physics.js';

const PI = Math.PI;
const positions = ['左前', '右前', '左后', '右后'];
const setText = (el,text) => { if (el.textContent !== text) el.textContent = text; };

function signedDegrees(radians) {
  const value = Math.round(radians * 1800 / PI) / 10;
  return (value < 0 ? '−' : value > 0 ? '+' : '') + Math.abs(value).toFixed(1) + '°';
}
function describeRange(range) {
  if (range.status === 'unloaded') return '未接地';
  if (range.status === 'no-solution') return '未找到联合解';
  return range.bands.map(([lo, hi]) => signedDegrees(lo) + ' ～ ' + signedDegrees(hi)).join('；');
}

// Geometry is resolved only on resize. A normal frame needs no layout reads.
function createDial(canvas,label) {
  canvas.setAttribute('role','img');
  canvas.title='蓝色空心三角为 ECU 目标转角，黑色短针为实际转角，蓝色扇区为估算的可行范围';
  const c=canvas.getContext('2d');
  let w,h,r,marks,sector,marker,reading;
  function resize(density) {
    w=canvas.clientWidth;h=canvas.clientHeight;
    canvas.width=Math.max(1,Math.round(w*density));
    canvas.height=Math.max(1,Math.round(h*density));
    r=Math.max(1,Math.min(w/2-15,h/2-12));
    c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    c.translate(w/2,h/2+4);
    marker=new Path2D();
    marker.moveTo(0,-r-6.1);marker.lineTo(-4.3,-r-12.7);
    marker.lineTo(4.3,-r-12.7);marker.closePath();
    marks=new Path2D();
    for (let n=-14;n<=14;n++) {
      const a=n*PI/36, x=Math.sin(a), y=-Math.cos(a);
      const length=n%6===0 ? 7 : n%2===0 ? 5 : 2.7;
      marks.moveTo(x*(r-length),y*(r-length));marks.lineTo(x*(r-.5),y*(r-.5));
    }
    sector=c.createRadialGradient(0,0,r*.62,0,0,r);
    sector.addColorStop(0,'#2682e300');sector.addColorStop(1,'#2682e338');
  }
  function draw(bands,steer,fx,feedback,target,arrival) {
    if (!w||!h) return;
    c.save();
    c.clearRect(-w/2,-h/2-4,w,h);
    c.lineWidth=1.7;
    c.beginPath();c.arc(0,0,r,-PI/2-MAX_STEER,-PI/2+MAX_STEER);
    c.strokeStyle='#b6c2ce';c.stroke();
    for(const [lo,hi] of bands) {
      const start=-PI/2-hi, end=-PI/2-lo;
      c.beginPath();c.moveTo(0,0);c.arc(0,0,r,start,end);c.closePath();
      c.fillStyle=sector;c.fill();
    }
    c.strokeStyle='#93a5b5';c.lineWidth=1.12;c.stroke(marks);
    for(const [lo,hi] of bands) {
      c.beginPath();c.arc(0,0,r,-PI/2-hi,-PI/2-lo);
      c.strokeStyle='#1479d4';c.lineWidth=5;c.stroke();
    }
    // The two indices have separate radii, so an exact tracking match
    // stays readable without offsetting either angle or widening a band.
    c.save();c.rotate(-target);
    c.lineJoin='round';
    if(arrival>0) {
      c.strokeStyle='rgba(24,163,255,'+(.23*arrival)+')';
      c.lineWidth=5.8;c.stroke(marker);
    }
    c.fillStyle='#f5fcff';c.fill(marker);
    c.strokeStyle=arrival>.1?'#008de5':'#0878c5';c.lineWidth=2.05;c.stroke(marker);
    c.restore();
    c.rotate(-steer);
    // The black index is the measured angle. The blue arc is a union of
    // feasible bands. Do not widen a narrow band to fit the index.
    c.beginPath();c.moveTo(0,-r+4.8);c.lineTo(0,-r-2.6);
    c.lineCap='round';c.lineWidth=5.4;c.strokeStyle='#fafcfd';c.stroke();
    c.lineWidth=3.15;c.strokeStyle='#1f2b36';c.stroke();
    if (feedback.visible) {
      c.save();
      if (fx < 0) c.rotate(PI);
      const len=(r-8)*Math.sqrt(Math.min(1,Math.abs(fx)/120)),head=Math.min(9.4,len*.61);
      const stem=Math.min(2.7,head*.38),wing=Math.min(6.3,head*.68);
      c.fillStyle=feedback.color;
      c.beginPath();c.moveTo(-stem,0);c.lineTo(-stem,-len+head);c.lineTo(-wing,-len+head);
      c.lineTo(0,-len);c.lineTo(wing,-len+head);c.lineTo(stem,-len+head);c.lineTo(stem,0);c.closePath();
      c.strokeStyle='#fff';c.lineWidth=2;c.lineJoin='round';c.stroke();c.fill();
      c.restore();
    }
    c.beginPath();c.arc(0,0,3.35,0,PI*2);c.fillStyle='#293842';c.fill();
    c.beginPath();c.arc(0,0,1.32,0,PI*2);c.fillStyle='#fff';c.fill();
    c.restore();
    const text=label+'轮，ECU 目标转角 '+signedDegrees(target)+'，实际转角 '+signedDegrees(steer);
    if(text!==reading){canvas.setAttribute('aria-label',text);reading=text;}
  }
  return {draw,resize};
}

export function createInstruments() {
  const grid = document.querySelector('#wheel-grid');
  const cards = positions.map(label => {
    const box=document.createElement('section');
    box.className='wheel';box.setAttribute('aria-label',label+'轮');
    box.innerHTML='<div class="wheel-heading"><span class="wheel-label">'+label+'</span><span class="limit"></span></div>'+
      '<canvas class="dial"></canvas>'+
      '<div class="wheel-readouts"><span class="steer-label" aria-hidden="true">转角</span><output aria-label="实际转角" aria-live="off" class="steer"><span class="steer-side"></span><span class="steer-number"></span><span class="readout-unit angle-unit">°</span></output>'+
      '<div class="load"><span class="rail" aria-hidden="true"><i></i></span><span class="force-label" aria-hidden="true"></span><output aria-live="off" class="force"><span class="force-number"></span><span class="readout-unit"> N</span></output></div></div>';
    grid.append(box);
    const sel=s=>box.querySelector(s);
    return {dial:createDial(sel('canvas'),label),limit:sel('.limit'),side:sel('.steer-side'),steer:sel('.steer-number'),
      force:sel('.force-number'),label:sel('.force-label'),output:sel('.force'),bar:sel('.load'),color:'',lastDegrees:null,lastForce:null};
  });
  mountPlan(grid);
  grid.querySelectorAll('.plan-wheel').forEach((el,i)=>{ cards[i].tyre=el; });
  const speed=document.querySelector('#speed'),grade=document.querySelector('#grade'),incline=document.querySelector('#incline');
  let lastGrade=NaN;
  function draw(state) {
    setText(speed,(state.speed*3.6).toFixed(1));
    const deg=Math.round(Math.atan(state.p)*1800/PI)/10;
    if(deg!==lastGrade) {
      lastGrade=deg;
      setText(grade,!deg?'0':(deg>0?'+':'−')+Math.abs(deg).toFixed(1));
      incline.setAttribute('transform','rotate('+(-deg)+' 14 9)');
    }
    const ranges=estimateEnvelopes(state);
    cards.forEach((c,i)=>{
      const wheel=state.wheels[i];
      const angle=Math.round(wheel.delta*1800/PI)/10;
      const f=forceFeedback(wheel.Fx,wheel.vLong);
      const range=ranges[i],description=describeRange(range);
      setText(c.limit,range.bands.length>1 ? range.bands.length+' 段可行' : description);
      const title='当前工况下的可行转角范围　'+description;
      if (c.limit.title!==title) c.limit.title=title;
      if (c.limit.dataset.status!==range.status) c.limit.dataset.status=range.status;
      setText(c.side,angle>0?'左 ':angle<0?'右 ':'');
      setText(c.steer,Math.abs(angle).toFixed(1));
      setText(c.force,String(f.magnitude));
      const color=f.kind>0?'#007867':f.kind<0?'#b24a18':f.color;
      if (c.color!==color) {
        c.color=color;c.bar.style.setProperty('--force-color',color);
      }
      const direction=f.visible?Math.sign(wheel.Fx):0;
      const signedForce=direction*f.magnitude;
      if (c.lastForce!==signedForce || c.lastKind!==f.kind) {
        c.lastForce=signedForce;c.lastKind=f.kind;
        setText(c.label,f.label);
        c.bar.dataset.direction=String(direction);
        const fill=Math.min(1,f.magnitude/120);
        c.bar.style.setProperty('--fill',fill);
        const detail=f.label+(direction===0?'':direction>0?'，沿车轮向前':'，沿车轮向后');
        c.output.setAttribute('aria-label',detail+'，'+f.magnitude+' 牛顿');
        c.bar.title=detail+' · '+f.magnitude+' N';
      }
      if (c.lastDegrees!==angle) {
        c.lastDegrees=angle;
        c.tyre.style.transform='rotate('+(-angle)+'deg)';
      }
      c.dial.draw(range.bands,wheel.delta,wheel.Fx,f,wheel.target,state.steeringCue.arrival);
    });
  }
  draw.resize=density=>{for (const c of cards) c.dial.resize(density);};
  return draw;
}
