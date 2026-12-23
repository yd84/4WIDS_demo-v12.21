import test from 'node:test';
import assert from 'node:assert/strict';
import {createCruiseMode} from '../cruise-mode.js';

function setup(){
  const count={},message={};
  const hint={dataset:{},classList:{toggle(){}},
    querySelector:s=>s==='.hint-count'?count:message};
  const glass={dataset:{delaySeconds:'600'},hidden:true,setAttribute(){},toggleAttribute(){}};
  const events=[];
  const cruise=createCruiseMode(hint,glass,kind=>events.push(kind||'auto'),()=>events.push('stop'),()=>0);
  cruise.reset();
  return {cruise,glass,count,events,mode:()=>hint.dataset.mode};
}

test('five minutes idle include the five-second warning, then ten minutes of visible cruise',()=>{
  const {cruise,glass,count,events,mode}=setup();
  for(const ms of [0,5000,10000,294999]){
    cruise.update(ms,false);
    assert.equal(mode(),'ready');
    assert.ok(count.hidden);
  }
  for(let n=5;n>0;n--){
    for(const t of [300000-1000*n,300000-1000*n+999]){
      cruise.update(t,false);
      assert.equal(mode(),'countdown');
      assert.equal(count.textContent,String(n));
    }
  }
  for(const ms of [300000,600000,899999]){
    cruise.update(ms,false);
    assert.equal(mode(),'auto');
    assert.ok(count.hidden&&glass.hidden);
  }
  cruise.update(900000,false);
  assert.equal(glass.hidden,false);
  assert.equal(glass.dataset.page,'saver');
  assert.deepEqual(events,['auto']);
  cruise.activity(900001);
  assert.ok(glass.hidden&&!cruise.active);
  assert.deepEqual(events,['auto','stop']);
});

test('input cancels a pending countdown and held input postpones the full idle interval',()=>{
  const {cruise,count,mode}=setup();
  cruise.update(299999,false);
  assert.equal(count.textContent,'1');
  cruise.activity(299999);
  assert.ok(count.hidden);
  cruise.update(600000,true);
  cruise.update(894999,false);
  assert.equal(mode(),'quiet');
  cruise.update(895000,false);
  assert.equal(count.textContent,'5');
  cruise.update(900000,false);
  assert.equal(mode(),'auto');
});

test('late initial frame and requested presentations both allow a full ten minutes on return',()=>{
  const {cruise,glass}=setup();
  cruise.update(350000,false);
  cruise.update(949999,false);
  assert.ok(cruise.active&&glass.hidden);
  cruise.request('sand',949999);
  cruise.update(1550000,false);
  assert.ok(glass.hidden);
  cruise.presenting(false,1550000);
  cruise.update(2149999,false);
  assert.ok(glass.hidden);
  cruise.update(2150000,false);
  assert.equal(glass.hidden,false);
});
