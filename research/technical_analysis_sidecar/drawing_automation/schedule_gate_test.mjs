import test from 'node:test';
import assert from 'node:assert/strict';
import {assessUtcClosedCandleSchedule,SCHEDULE_VERSION} from './schedule_gate.mjs';
import {fixtures} from './plan_test.mjs';
const slot=Date.UTC(2026,11,7,4);
const run=(nowMs=slot+5*60000,enabled=true,preview=fixtures().preview)=>
  assessUtcClosedCandleSchedule({nowMs,enabled,preview});
test('no work by default, even on a valid close boundary',()=>{
 const p=run(slot+5*60000,false);assert.equal(p.status,'BLOCKED');
 assert.equal(p.should_invoke_writer,false);assert.equal(p.cron_created,false);
});
test('4H + 5m UTC window recognized as advisory only',()=>{
 const p=run();assert.equal(p.version,SCHEDULE_VERSION);assert.equal(p.status,'SLOT_ELIGIBLE');
 assert.equal(p.expected_close,new Date(slot).toISOString());
 assert.equal(p.includes_daily_close,false);
 assert.equal(p.should_invoke_writer,false);assert.equal(p.scheduler_activated,false);
});
test('outside tolerance or before candle close is blocked',()=>{
 for(const t of [slot-1,slot,slot+4*60000,slot+16*60000,slot+3*3600000]){
  const p=run(t);assert.equal(p.status,'BLOCKED');
 }
});
test('daily close identified at UTC 00:05 with exactly corresponding frames',()=>{
 const p=fixtures().preview;
 p.frames.find(f=>f.tf==='4H').last_close='2026-12-07T00:00:00.000Z';
 const x=run(Date.UTC(2026,11,7,0,5),true,p);
 assert.equal(x.status,'SLOT_ELIGIBLE');assert.equal(x.includes_daily_close,true);
});
test('stale, future and mismatched timeframes fail closed',()=>{
 for(const m of [p=>p.frames[0].last_close='2026-12-07T00:00:00.000Z',
 p=>p.frames[1].last_close='2026-12-06T00:00:00.000Z',
 p=>p.frames.pop(),p=>p.provider='okx',p=>p.market='PERPETUAL']){
  const p=fixtures().preview;m(p);assert.equal(run(slot+5*60000,true,p).status,'BLOCKED');
 }
});
test('untrusted clock never schedules anything',()=>{
 for(const x of [undefined,null,'2026-12-07T04:05:00Z',-1,Infinity]){
  const p=assessUtcClosedCandleSchedule({nowMs:x,enabled:true,preview:fixtures().preview});
  assert.equal(p.status,'BLOCKED');assert.equal(p.cron_created,false);
 }
});
