import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfflineJournalModel} from './journal_model.mjs';
const k='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|4H:H:1796198400000:BREAK';
const other='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|1D|1D:L:1796083200000:BREAK';
const args=key=>({key,scope:'Bff6ymmQ',expectedWorkspaceVersion:40});
let now=1800000000000;const model=()=>createOfflineJournalModel({nowMs:()=>now});
test('E8.14 offline model marks itself explicitly NON-DURABLE',()=>{
 const m=model();assert.equal(m.durable,false);
 assert.equal(m.kind,'OFFLINE_NON_DURABLE_JOURNAL_MODEL');
});
test('E8.14 two simultaneous claims return ONE winner and one non-acquired',async()=>{
 now=1800000000000;const m=model();
 const [a,b]=await Promise.all([m.reserve(args(k)),m.reserve(args(k))]);
 assert.equal([a,b].filter(r=>r.acquired).length,1);
 assert.equal([a,b].filter(r=>!r.acquired).length,1);
 assert.equal((await m.peek(k)).status,'PENDING');
});
test('E8.14 single-workspace lease blocks different event until terminal',async()=>{
 const m=model(),r=await m.reserve(args(k));
 assert.equal((await m.reserve(args(other))).status,'WORKSPACE_QUARANTINED_OR_LEASE_HELD');
 await m.markAborted({key:k,fenceToken:r.fenceToken});
 assert.equal((await m.reserve(args(other))).acquired,true);
});
test('E8.14 expired PENDING is never auto-reclaimed as unknown add status',async()=>{
 now=1800000000000;const m=model();await m.reserve(args(k));
 now+=300000;
 assert.equal((await m.reserve(args(k))).acquired,false);
 assert.equal((await m.reserve(args(other))).acquired,false);
});
test('E8.14 UNKNOWN never permits retry after expiry',async()=>{
 now=1800000000000;const m=model(),r=await m.reserve(args(k));
 assert.equal((await m.markUnknown({key:k,fenceToken:r.fenceToken})).ok,true);
 now+=300000;
 assert.equal((await m.reserve(args(k))).status,'UNKNOWN');
 assert.equal((await m.reserve(args(other))).acquired,false);
});
test('E8.14 wrong fence cannot commit, abort or mark unknown',async()=>{
 now=1800000000000;const m=model();await m.reserve(args(k));
 const x={key:k,fenceToken:'fence:wrong'};
 assert.equal((await m.markCommitted({...x,drawingId:'id12345678',workspaceVersion:41})).ok,false);
 assert.equal((await m.markAborted(x)).ok,false);
 assert.equal((await m.markUnknown(x)).ok,false);
});
test('E8.14 expired lease cannot be marked committed with stale claim',async()=>{
 now=1800000000000;const m=model(),r=await m.reserve(args(k));now+=300000;
 assert.equal((await m.markCommitted({key:k,fenceToken:r.fenceToken,
   drawingId:'id12345678',workspaceVersion:41})).ok,false);
});
test('E8.14 successful commit is stable DUPLICATE_NOOP on replay',async()=>{
 now=1800000000000;const m=model(),r=await m.reserve(args(k));
 assert.equal((await m.markCommitted({key:k,fenceToken:r.fenceToken,
   drawingId:'id12345678',workspaceVersion:41})).ok,true);
 assert.equal((await m.reserve(args(k))).status,'COMMITTED');
 assert.equal((await m.peek(k)).drawingId,'id12345678');
});
test('E8.14 invalid identity or workspace blocks claim',async()=>{
 const m=model();
 assert.equal((await m.reserve(args('some-other-key'))).status,'INVALID');
 assert.equal((await m.reserve({...args(k),scope:'other'})).status,'INVALID');
});
