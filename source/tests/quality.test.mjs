import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBudget} from '../quality.js';
for(const pi of [false,true]){
  test((pi?'Pi 4B':'桌面')+' 短暂卡顿不降档，持续超时逐级降低，稳定时缓慢恢复',()=>{
    const b=createBudget(pi),start=b.pixels;
    let time=0;
    const run=(ms,n)=>{for(let i=0;i<n;i++)b.observe(ms,time+=ms)};
    run(16.667,70);run(55,1);run(16.667,20);
    assert.equal(b.pixels,start);
    run(33.33,200);
    assert.ok(b.pixels<start);
    const low=b.pixels;
    run(16.667,240);assert.equal(b.pixels,low);
    run(16.667,2400);assert.equal(b.pixels,pi?600000:2250000);
    b.reset(time);run(600,10);
    assert.equal(b.pixels,pi?600000:2250000);
  });
}
