import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePad,createGamepadReader,learnBinding,snapshot,validProfile} from '../gamepad.js';
import {DriverInput} from '../input.js';
function make(index=0,mapping='standard'){
  return {index,id:'8BitDo SN30 Pro USB',mapping,connected:true,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
}
function push(p,i,v=1){p.buttons[i]={value:v,pressed:v>.5};}

test('SN30 Pro USB accepts buttons, analogue triggers, D-pad and generic XInput names',()=>{
  const p=make();
  assert.equal(decodePad(p).active,false);
  p.axes[0]=-.55;push(p,7);
  assert.ok(Math.abs(decodePad(p).steer-.5)<1e-12);
  assert.equal(decodePad(p).up,1);
  p.id='Xbox 360 Controller (XInput STANDARD GAMEPAD)';
  push(p,7,.52);push(p,6,.28);
  const cmd=new DriverInput().read(2,.01,0,decodePad(p));
  assert.ok(Math.abs(cmd.brake-.25)<1e-12&&cmd.throttle===0);
  push(p,15);push(p,12);
  assert.equal(decodePad(p).steer,-1);
  assert.equal(decodePad(p).up,1);
  push(p,14);push(p,13);
  assert.equal(decodePad(p).steer,0);
  assert.equal(decodePad(p).down,1);
  p.axes[0]=0;push(p,7,0);push(p,6,0);push(p,12,0);push(p,14,0);push(p,15,0);
  const input=new DriverInput();
  assert.equal(input.read(0,.47,0,decodePad(p)).brake,1);
  assert.equal(input.read(0,.02,0,decodePad(p)).direction,-1);
});

test('active device wins over idle slot, without adding commands from another controller',()=>{
  const a=make(0),b=make(2);
  const read=createGamepadReader({getGamepads:()=>[a,null,b]});
  assert.equal(read().index,0);
  push(b,7);
  assert.equal(read().index,2);
  a.axes[0]=1;
  assert.equal(read().steer,0);
  b.connected=false;
  assert.equal(read().index,0);
  assert.equal(read().up,0);
  read.waitForRelease();
  assert.equal(read().active,false);
  a.axes[0]=0;read();push(a,7);
  assert.equal(read().up,1);
});

test('unknown layouts stay neutral until calibrated, including inverted stick and signed split triggers',()=>{
  const p=make(0,'');
  p.axes.push(-1,1);
  const read=createGamepadReader({getGamepads:()=>[p]});
  const rest=snapshot(p);
  p.axes[2]=1;
  assert.equal(read().active,false);
  const steer=learnBinding(rest,snapshot(p),true);
  p.axes[2]=0;p.axes[4]=1;
  const up=learnBinding(rest,snapshot(p));
  p.axes[4]=-1;p.axes[5]=-1;
  const down=learnBinding(rest,snapshot(p));
  assert.ok(!validProfile(p,{steer,up,down:up}));
  assert.ok(!validProfile(p,{steer,up,down:{axis:40,zero:0,sign:1}}));
  assert.equal(read.save(p,{steer,up,down}),false); // no localStorage in this test
  assert.equal(read().down,1);
  p.axes[5]=1;p.axes[4]=.04;p.axes[2]=-.55;
  assert.ok(Math.abs(read().up-.5)<1e-10&&Math.abs(read().steer+.5)<1e-10);
  const both={steer,up:{axis:1,zero:0,sign:1},down:{axis:1,zero:0,sign:-1}};
  assert.ok(validProfile(p,both));
  p.axes[1]=-1;
  assert.equal(decodePad(p,both).down,1);
  assert.equal(decodePad(p,both).up,0);
  p.id='Unknown pad';
  assert.equal(read().unmapped,true);
});

test('absent API, denied access, missing axes and ambiguous bindings never issue drive commands',()=>{
  for(const browser of [{},{getGamepads(){throw new Error('denied');}}]){
    const read=createGamepadReader(browser);
    assert.equal(read(),null);
    assert.ok(read.reason());
  }
  const p=make(),neutral=snapshot(p);
  p.axes[1]=p.axes[0]=1;
  assert.equal(learnBinding(neutral,snapshot(p),true),null);
  p.axes=[];
  assert.equal(decodePad(p),null);
  p.connected=false;
  assert.equal(createGamepadReader({getGamepads:()=>[p]})(),null);
});
