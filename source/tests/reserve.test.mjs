import test from 'node:test';
import assert from 'node:assert/strict';
import {allocate} from '../allocator.js';
import {DT} from '../physics.js';

// Straight wheels, symmetric longitudinal gains and equal nominal demands.
// Use a non-binding slew limit to isolate grip, except in the slew test.
function solve(mu,edit=()=>{},slew=10000){
  const ws=mu.map((m,i)=>({
    mu:m,x:i<2 ? .78 : -.78,y:i%2 ? -.66 : .66,delta:0,
    contact:{gain:500,offset:0,side:0,rolling:0},omega:10,vLong:2.45,
    rawRequest:12,request:12,applied:12,torque:12,Fz:200,sand:m<1?1:0
  }));
  edit(ws);
  const report={lost:new Float64Array(4),extra:new Float64Array(4),added:new Float64Array(4)};
  allocate(ws,1,DT,.245,42,1.2,.16,slew,true,false,report);
  ws.forEach((w,i)=>{
    const limit=.245*Math.sqrt(Math.max(0,(w.mu*w.Fz)**2-w.contact.side**2));
    assert.ok(w.applied<=Math.min(42,limit,w.torque+slew*DT)+1e-8);
    assert.ok(report.extra[i]<=Math.max(0,w.applied-w.rawRequest)+1e-8);
  });
  return {ws,...report};
}
test('任一轮受限时，另外三个轮端都可实际增矩',()=>{
  for(let source=0;source<4;source++){
    const mu=Array(4).fill(1.2);
    mu[source]=.1;
    const {lost,extra,ws}=solve(mu);
    assert.ok(lost[source]>7);
    for(let i=0;i<4;i++){
      assert.equal(extra[i]>0,i!==source);
      assert.equal(ws[i].applied>12,i!==source);
    }
  }
});
test('相同横摆力臂下，附着余量更多的轮端获得更多转矩，交换路面后分配随之反转',()=>{
  const first=solve([.1,.36,1.2,1.2]),second=solve([.1,1.2,1.2,.36]);
  assert.ok(first.ws[3].applied>first.ws[1].applied+1);
  assert.ok(second.ws[1].applied>second.ws[3].applied+1);
  assert.ok(Math.abs(first.ws[3].applied-second.ws[1].applied)<1e-8);
  const partial=solve([.1,1.2,.36,1.2]);
  assert.ok([1,2,3].every(i=>partial.extra[i]>.35));
});
test('横向力用尽附着、卸载或电机达到上限的轮端不能继续分担',()=>{
  for(const edit of [w=>{w.Fz=0;},w=>{w.contact.side=w.mu*w.Fz;},
    w=>{w.torque=w.applied=w.request=w.rawRequest=42;}]){
    const {extra}=solve([.1,1.2,1.2,1.2],ws=>edit(ws[1]));
    assert.equal(extra[1],0);
    assert.ok(extra[2]>0||extra[3]>0);
  }
});
test('双轮与单轮补偿遵守各轮上限，余量用尽时不生成虚假补偿',()=>{
  for(const count of [2,3,4]){
    const {extra}=solve(Array.from({length:4},(_,i)=>i<count ? .1 : 1.2));
    assert.equal(extra.filter(x=>x>0).length,4-count);
  }
  const {extra}=solve([.1,1.2,1.2,1.2],undefined,110);
  assert.ok(extra.slice(1).every(t=>t>0&&t<=110*DT+1e-9));
});
