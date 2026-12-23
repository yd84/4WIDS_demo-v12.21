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

test('START and other wake commands end cruise, clear the glass and restart the full idle wait',()=>{
  for(const entry of ['manual','cruising','idle']){
    for(const wake of [c=>c.togglePage('saver',1000000),c=>c.togglePage('info',1000000),
      c=>c.request('turn',1000000),c=>c.displayActivity(1000000),c=>c.wakeSaver(1000000)]){
      const {cruise,glass,events,mode,count}=setup();
      if(entry!=='manual')cruise.update(300000,false);
      if(entry==='idle')cruise.update(900000,false);
      else cruise.togglePage('saver',900000);
      assert.ok(cruise.active&&!glass.hidden);
      assert.equal(glass.dataset.page,'saver');
      wake(cruise);
      assert.equal(mode(),'quiet');
      assert.ok(glass.hidden&&!cruise.active);
      assert.equal(cruise.wakeSaver(1000100),false);
      assert.deepEqual(events,['auto','stop']);
      cruise.update(1294999,false);
      assert.equal(mode(),'quiet');
      cruise.update(1295000,false);
      assert.equal(count.textContent,'5');
      cruise.update(1300000,false);
      assert.equal(mode(),'auto');
      assert.ok(glass.hidden);
    }
  }
});

test('information page and dashboard changes outside the saver still preserve cruise',()=>{
  const {cruise,glass,events}=setup();
  cruise.update(300000,false);
  cruise.togglePage('info',300010);
  assert.equal(cruise.wakeSaver(300020),false);
  assert.equal(glass.dataset.page,'info');
  cruise.togglePage('info',300030);
  cruise.displayActivity(300040);
  assert.ok(glass.hidden&&cruise.active);
  assert.deepEqual(events,['auto']);
});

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
