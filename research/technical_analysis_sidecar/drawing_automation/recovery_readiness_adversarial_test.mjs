// E8.14 Recovery Readiness: adversarial OFFLINE assessment.
// NO network, database, chart change or production code. "NEGATIVE EVIDENCE"
// tests intentionally pass when an in-memory prototype is shown to be inadequate
// for production durability/fencing. A passing CI must NEVER be treated as release.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfflineJournalModel} from './journal_model.mjs';
import {inspectUnknownDrawing} from './recovery.mjs';

const K='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|4H:H:1796198400000:BREAK';
const OTHER='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|1D|1D:L:1796083200000:BREAK';
const scope='Bff6ymmQ';
const args=key=>({key,scope,expectedWorkspaceVersion:40});
const started=1800000000000;
const state=()=>{let now=started;return {
 model:()=>createOfflineJournalModel({nowMs:()=>now}),
 advance:ms=>{now+=ms;}
};};

test('POSITIVE single in-memory model: 64 competing SAME key reservations have exactly one winner',async()=>{
 const env=state(),m=env.model();
 const outcomes=await Promise.all(Array.from({length:64},()=>m.reserve(args(K))));
 assert.equal(outcomes.filter(x=>x.acquired).length,1);
 assert.equal(outcomes.filter(x=>x.acquired===false).length,63);
 assert.equal((await m.peek(K)).status,'PENDING');
});
test('POSITIVE single in-memory model: different event keys still use workspace-wide exclusion',async()=>{
 const env=state(),m=env.model();
 const ks=Array.from({length:32},(_,i)=>'Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|4H:H:'+
  String(1796198400000+i*14400000)+':BREAK');
 const outcomes=await Promise.all(ks.map(key=>m.reserve(args(key))));
 assert.equal(outcomes.filter(x=>x.acquired).length,1);
 assert.equal(outcomes.filter(x=>x.acquired===false).length,31);
});
test('POSITIVE pending timeout keeps both same-event and cross-event claims blocked after expiry',async()=>{
 const env=state(),m=env.model();await m.reserve(args(K));env.advance(600000);
 assert.equal((await m.reserve(args(K))).acquired,false);
 assert.equal((await m.reserve(args(OTHER))).acquired,false);
});
test('POSITIVE UNKNOWN timeout remains quarantined even after lease expiry and never auto retries',async()=>{
 const env=state(),m=env.model(),r=await m.reserve(args(K));
 assert.equal((await m.markUnknown({key:K,fenceToken:r.fenceToken})).ok,true);
 env.advance(600000);
 assert.equal((await m.reserve(args(K))).status,'UNKNOWN');
 assert.equal((await m.reserve(args(OTHER))).acquired,false);
 assert.equal((await m.peek(K)).status,'UNKNOWN');
});
test('POSITIVE stale/incorrect fence cannot mark committed',async()=>{
 const env=state(),m=env.model(),r=await m.reserve(args(K));
 assert.equal((await m.markCommitted({key:K,fenceToken:'fence:wrong',
  drawingId:'drawing-12345678',workspaceVersion:41})).ok,false);
 env.advance(600000);
 assert.equal((await m.markCommitted({key:K,fenceToken:r.fenceToken,
  drawingId:'drawing-12345678',workspaceVersion:41})).ok,false);
});
test('NEGATIVE EVIDENCE crash/restart loses UNKNOWN quarantine: not a durable journal',async()=>{
 const env=state(),before=env.model(),r=await before.reserve(args(K));
 await before.markUnknown({key:K,fenceToken:r.fenceToken});
 const restarted=env.model();
 assert.equal(await restarted.peek(K),null); // In-memory state cannot survive restart
 assert.equal((await restarted.reserve(args(OTHER))).acquired,true);
});
test('NEGATIVE EVIDENCE separate worker instances accept same key and reuse fence token',async()=>{
 const env=state(),workerA=env.model(),workerB=env.model();
 const [a,b]=await Promise.all([workerA.reserve(args(K)),workerB.reserve(args(K))]);
 assert.equal(a.acquired,true);assert.equal(b.acquired,true);
 assert.equal(a.fenceToken,b.fenceToken);
 // No shared durable state; neither of these reservations is production safe.
});
test('NEGATIVE EVIDENCE expired PENDING may be aborted, unlocking workspace with no dispatch phase proof',async()=>{
 const env=state(),m=env.model(),r=await m.reserve(args(K));
 env.advance(600000);
 assert.equal((await m.markAborted({key:K,fenceToken:r.fenceToken})).ok,true);
 assert.equal((await m.reserve(args(OTHER))).acquired,true);
 // Missing immutable ADD_DISPATCHED phase means this must never act as a real adapter.
});
test('NEGATIVE EVIDENCE standalone model accepts a caller-provided drawing ID without provider receipt',async()=>{
 const env=state(),m=env.model(),r=await m.reserve(args(K));
 assert.equal((await m.markCommitted({key:K,fenceToken:r.fenceToken,
  drawingId:'unverified-fake-id',workspaceVersion:41})).ok,true);
 // The E8.9 Writer must independently read back first; this model alone cannot prove commit.
});

function incidentFixture(){
 const record={
  key:K,workspaceId:scope,status:'UNKNOWN',kind:'BOS_CHOCH_ADD_ONLY',chartIndex:0,type:'BOS',
  tool:'HorizontalLine',text:'FWIOS BOS 4H 4H:H:1796198400000:BREAK',
  anchors:[{time:1796198400000,price:60745.8}],agentId:'agent:fwios-chart-cloud',
  expectedWorkspaceVersion:40,leaseUntilMs:1796600000000
 };
 const mark={drawingId:'drawing-safe-1234',chartIndex:0,tool:'HorizontalLine',text:record.text,
  anchors:structuredClone(record.anchors),authorKind:'peer',authorId:record.agentId};
 const workspace={workspaceId:scope,version:41,drawings:[{
  drawingId:mark.drawingId,chartIndex:0,tool:mark.tool
 }]};
 const membership={workspaceId:scope,marks:[mark]};
 const calls={show:0,list:0,add:0,remove:0,update:0,commit:0};
 const journal={kind:'PRODUCTION_DURABLE_DRAWING_JOURNAL_READER',durable:true,
  async readUnknown(){return structuredClone(record)},
  async markCommitted(){calls.commit++;}};
 const chart={workspaceId:scope,async show(){calls.show++;return structuredClone(workspace)},
  async list(){calls.list++;return structuredClone(membership)},
  async add(){calls.add++;},async remove(){calls.remove++;},async update(){calls.update++;}};
 return {record,mark,workspace,membership,calls,journal,chart};
}
test('POSITIVE exact UNKNOWN drawing remains REVIEW, never automatically commits/adds/removes',async()=>{
 const a=incidentFixture();
 const r=await inspectUnknownDrawing({key:K,journal:a.journal,chart:a.chart});
 assert.equal(r.status,'MATCH_FOUND_REVIEW_REQUIRED');
 assert.equal(r.can_dispatch_add,false);
 assert.equal(r.automatic_retry,false);
 assert.equal(r.journal_mutation,false);
 assert.deepEqual([a.calls.add,a.calls.remove,a.calls.update,a.calls.commit],[0,0,0,0]);
});
test('POSITIVE UNKNOWN with no observed mark stays quarantined (absence != proof of no commit)',async()=>{
 const a=incidentFixture();a.workspace.drawings=[];a.membership.marks=[];
 const r=await inspectUnknownDrawing({key:K,journal:a.journal,chart:a.chart});
 assert.equal(r.status,'QUARANTINED_UNRESOLVED');assert.equal(r.automatic_retry,false);
 assert.equal(a.calls.add,0);
});
test('POSITIVE recovery rejects mismatched author and refuses to clean up a human drawing',async()=>{
 const a=incidentFixture();a.mark.authorKind='human';a.mark.authorId='other-human';
 const r=await inspectUnknownDrawing({key:K,journal:a.journal,chart:a.chart});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'LABEL_MATCH_BUT_ANCHOR_OR_AUTHOR_CONFLICT');
 assert.deepEqual([a.calls.add,a.calls.remove,a.calls.update],[0,0,0]);
});
test('POSITIVE inconsistent workspace membership is STOP_FOR_REVIEW, never retry',async()=>{
 const a=incidentFixture();a.workspace.drawings=[];
 const r=await inspectUnknownDrawing({key:K,journal:a.journal,chart:a.chart});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'INCONSISTENT_WORKSPACE_OR_DRAWING_MEMBERSHIP');
 assert.equal(a.calls.add,0);
});
test('POSITIVE no production durable reader cannot be substituted with in-memory model',async()=>{
 const a=incidentFixture();const env=state();
 const r=await inspectUnknownDrawing({key:K,journal:env.model(),chart:a.chart});
 assert.equal(r.status,'BLOCKED');assert.equal(r.reason,'DURABLE_JOURNAL_READER_NOT_VERIFIED');
 assert.equal(a.calls.show,0);
});
