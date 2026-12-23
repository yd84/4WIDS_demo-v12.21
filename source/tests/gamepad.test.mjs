import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePad,createGamepadReader,learnBinding,snapshot,validProfile} from '../gamepad.js';
import {DriverInput} from '../input.js';

function make(index=0,mapping='standard'){
  return {index,id:'8BitDo SN30 Pro USB',mapping,connected:true,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b);

test('only left Y and right X drive, with independent linear travel and centre dead zones',()=>{
  const p=make();
  assert.equal(decodePad(p).active,false);
  p.axes=[1,-.1,.1,-1];
  assert.equal(decodePad(p).active,false);
  p.id='Xbox 360 Controller (XInput STANDARD GAMEPAD)';
  for(const drive of [-1,-.75,-.5,-.15,0,.15,.5,.75,1]){
    for(const steer of [-1,-.25,0,.25,1]){
      const deflect=x=>x===0?0:-Math.sign(x)*(.1+.9*Math.abs(x));
      p.axes=[-1,deflect(drive),deflect(steer),1];
      const s=decodePad(p);
      near(s.up,Math.max(0,drive));near(s.down,Math.max(0,-drive));near(s.steer,steer);
      assert.equal(s.active,!!(drive||steer));
      assert.ok(!(s.up&&s.down));
    }
  }
});

test('triggers, D-pad and other buttons can wake but neither drive nor override the sticks',()=>{
  const p=make();
  for(const [i,button] of p.buttons.entries()){
    button.value=1;button.pressed=true;
    p.axes=[1,0,0,-1];
    assert.deepEqual(decodePad(p),{index:0,steer:0,up:0,down:0,active:![0,1,2,3,4,5,8,9].includes(i)});
    p.axes=[0,-.55,.55,0];
    const s=decodePad(p);
    near(s.up,.5);near(s.down,0);near(s.steer,-.5);
    button.value=0;button.pressed=false;
  }
});

test('SN30 Pro face legends map by physical position, once per press, without waking cruise',()=>{
  const p=make(),read=createGamepadReader({getGamepads:()=>[p]});
  for(const [i,mode] of [null,'sand','turn','suspension'].entries()){
    p.buttons[i].pressed=true;
    const s=read();
    assert.equal(s.freeze,i===0);assert.equal(s.demo,mode);assert.equal(s.active,false);
    for(let j=0;j<10;j++){const s=read();assert.ok(!s.freeze&&!s.demo&&!s.active);}
    p.buttons[i].pressed=false;read();
  }
});

test('SELECT and START select glass pages only on a new press, independently of the triggers and panel buttons',()=>{
  const p=make(),read=createGamepadReader({getGamepads:()=>[p]});
  p.buttons[8].pressed=true;
  const first=read();
  assert.equal(first.glassPage,'info');
  assert.ok(!first.toggleDashboard&&!first.toggleDetails);
  assert.equal(first.active,false);
  for(let i=0;i<50;i++)assert.equal(read().glassPage,null);
  p.buttons[9].value=1;
  assert.equal(read().glassPage,'saver');
  read.waitForRelease();
  assert.equal(read().glassPage,null);
  p.buttons[8].pressed=false;
  p.buttons[9].value=0;
  assert.equal(read().glassPage,null);
  p.buttons[6].value=p.buttons[7].value=1;
  const triggers=read();
  assert.equal(triggers.active,true);
  assert.equal(triggers.glassPage,null);
  p.buttons[9].pressed=true;
  assert.equal(read().glassPage,'saver');
  p.mapping='';
  assert.equal(read().unmapped,true);
});

test('braking is proportional and uses the existing standstill dwell before reversing',()=>{
  const input=new DriverInput(),p=make();
  p.axes[1]=.55;
  const brake=decodePad(p);
  near(input.read(1,.6,0,brake).brake,.5);
  near(input.read(0,.47,0,brake).brake,.5);
  const reverse=input.read(0,.02,0,brake);
  near(reverse.throttle,.5);
  assert.equal(reverse.direction,-1);
  p.axes[1]=-.325;
  near(input.read(-1,.01,0,decodePad(p)).brake,.25);
  near(input.read(0,.01,0,brake).brake,.5);
});

test('active device wins over idle slot, without adding commands from another controller',()=>{
  const a=make(0),b=make(2);
  const read=createGamepadReader({getGamepads:()=>[a,null,b]});
  assert.equal(read().index,0);
  b.axes[1]=-1;
  assert.equal(read().index,2);
  a.axes[2]=1;
  assert.equal(read().steer,0);
  b.connected=false;
  assert.equal(read().index,0);
  assert.equal(read().up,0);
  read.waitForRelease();
  assert.equal(read().active,false);
  a.axes[2]=0;read();a.axes[1]=-1;
  assert.equal(read().up,1);
});

test('raw devices learn two centred, independent, polarised axes and reject old trigger profiles',()=>{
  const p=make(0,'');
  p.axes=[.06,0,-1,-.04];
  const read=createGamepadReader({getGamepads:()=>[p]});
  const rest=snapshot(p);
  p.axes[3]=1;
  assert.equal(read().active,false);
  const drive=learnBinding(rest,snapshot(p));
  p.axes[3]=-.04;p.axes[0]=1;
  const steer=learnBinding(rest,snapshot(p));
  assert.ok(!validProfile(p,{steer,drive:steer}));
  assert.ok(!validProfile(p,{steer,drive:{axis:40,zero:0,sign:1}}));
  assert.ok(!validProfile(p,{steer,up:{button:7},down:{button:6}}));
  assert.equal(read.save(p,{steer,drive}),false); // no localStorage in this test
  assert.equal(read().steer,1);
  p.axes[0]=.06-1.06*.55;p.axes[3]=-.04+1.04*.55;
  near(read().up,.5);near(read().steer,-.5);
  p.axes[3]=-1;
  assert.equal(read().up,0);assert.equal(read().down,1);
  p.id='Unknown pad';
  assert.equal(read().unmapped,true);
  p.mapping='standard';
  assert.ok(!validProfile(p,{steer,drive}));
});

test('absent API, denied access, missing axes and ambiguous bindings never issue drive commands',()=>{
  for(const browser of [{},{getGamepads(){throw Error('denied');}}]){
    const read=createGamepadReader(browser);
    assert.equal(read(),null);
    assert.ok(read.reason());
  }
  const p=make(),neutral=snapshot(p);
  p.axes[1]=p.axes[0]=1;
  assert.equal(learnBinding(neutral,snapshot(p)),null);
  p.axes[0]=0;p.buttons[7].value=1;
  assert.equal(learnBinding(neutral,snapshot(p)),null);
  p.axes[2]=NaN;
  assert.equal(decodePad(p),null);
  p.axes=[];
  assert.equal(decodePad(p),null);
  p.connected=false;
  assert.equal(createGamepadReader({getGamepads:()=>[p]})(),null);
});


test('L and R fire independently once per press and preserve simultaneous stick input',()=>{
  const p=make();
  const read=createGamepadReader({getGamepads:()=>[p]});
  function expect(left,right){
    const s=read();
    assert.equal(s.toggleDashboard,left);
    assert.equal(s.toggleDetails,right);
    assert.equal(s.glassPage,null);
    return s;
  }
  p.buttons[5].pressed=true;
  assert.equal(expect(false,true).active,false);
  for(let frame=0;frame<60;frame++)expect(false,false);
  p.buttons[4].value=1;
  assert.equal(expect(true,false).active,false);
  p.buttons[5].pressed=false;
  expect(false,false);
  p.axes[1]=-.55;p.axes[2]=.55;
  p.buttons[5].pressed=true;
  const s=expect(false,true);
  near(s.steer,-.5);near(s.up,.5);assert.ok(s.active);
  p.buttons[5].pressed=false;p.buttons[4].value=0;
  expect(false,false);
  p.buttons[5].pressed=true;p.buttons[4].value=1;
  expect(true,true);
  expect(false,false);
});

test('panel keys do not repeat after calibration or switching between connected slots',()=>{
  const a=make(),b=make(1);
  const read=createGamepadReader({getGamepads:()=>[a,b]});
  a.buttons[4].pressed=true;
  read.waitForRelease();
  assert.equal(read().toggleDashboard,false);
  b.buttons[5].pressed=true;
  const right=read();
  assert.equal(right.index,1);
  assert.equal(right.toggleDetails,true);
  a.axes[1]=-1;
  assert.equal(read().toggleDashboard,false);
  a.axes[1]=0;
  assert.equal(read().toggleDetails,false);
  b.connected=false;read();
  b.connected=true;
  assert.equal(read().toggleDetails,true);
  read.disconnect(1);
  b.buttons[5].pressed=false;
  assert.equal(read().toggleDetails,false);
});
