import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectUnknownDrawing,RECOVERY_VERSION} from './recovery.mjs';
const key='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|4H:H:1796198400000:BREAK';
const id='drawing-very-unique-123';
function fixture(){
 const record={key,workspaceId:'Bff6ymmQ',status:'UNKNOWN',kind:'BOS_CHOCH_ADD_ONLY',
  chartIndex:0,type:'BOS',tool:'HorizontalLine',
  text:'FWIOS BOS 4H 4H:H:1796198400000:BREAK',
  anchors:[{time:1796198400000,price:60745.8}],
  agentId:'agent:fwios-chart-cloud',expectedWorkspaceVersion:40,
  leaseUntilMs:1796600000000};
 const mark={drawingId:id,chartIndex:0,tool:'HorizontalLine',text:record.text,
  anchors:structuredClone(record.anchors),authorKind:'peer',authorId:record.agentId};
 const w={workspaceId:'Bff6ymmQ',version:41,
  drawings:[{drawingId:id,chartIndex:0,tool:'HorizontalLine'}]};
 const inv={workspaceId:'Bff6ymmQ',marks:[mark]};
 const calls={journal:0,show:0,list:0,add:0,commit:0};
 const journal={kind:'PRODUCTION_DURABLE_DRAWING_JOURNAL_READER',durable:true,
  async readUnknown({key:k}){calls.journal++;assert.equal(k,key);return structuredClone(record)},
  async markCommitted(){calls.commit++}};
 const chart={workspaceId:'Bff6ymmQ',async show(){calls.show++;return structuredClone(w)},
  async list(){calls.list++;return structuredClone(inv)},
  async add(){calls.add++}};
 return {record,mark,w,inv,calls,journal,chart};
}
const run=e=>inspectUnknownDrawing({key,journal:e.journal,chart:e.chart});
test('E8.14 unknown exact author/anchor yields REVIEW, NOT COMMIT',async()=>{
 const e=fixture(),r=await run(e);
 assert.equal(r.version,RECOVERY_VERSION);assert.equal(r.status,'MATCH_FOUND_REVIEW_REQUIRED');
 assert.equal(r.drawing_id,id);assert.equal(r.chart_mutation,false);
 assert.equal(r.journal_mutation,false);assert.equal(r.can_dispatch_add,false);
 assert.equal(e.calls.add,0);assert.equal(e.calls.commit,0);
});
test('E8.14 unknown but chart empty remains QUARANTINED; no retry',async()=>{
 const e=fixture();e.w.drawings=[];e.inv.marks=[];
 const r=await run(e);assert.equal(r.status,'QUARANTINED_UNRESOLVED');
 assert.equal(r.automatic_retry,false);assert.equal(e.calls.add,0);
});
test('E8.14 duplicate exact labels are STOP_FOR_REVIEW',async()=>{
 const e=fixture(),copy=structuredClone(e.mark);
 copy.drawingId='another-drawing-333';e.inv.marks.push(copy);
 e.w.drawings.push({drawingId:copy.drawingId,chartIndex:0,tool:'HorizontalLine'});
 assert.equal((await run(e)).reason,'MULTIPLE_LABEL_MATCHES_POSSIBLE_DUPLICATE');
});
test('E8.14 authorship mismatch blocked and no destructive cleanup',async()=>{
 const e=fixture();e.mark.authorId='human-other';
 assert.equal((await run(e)).reason,'LABEL_MATCH_BUT_ANCHOR_OR_AUTHOR_CONFLICT');
 assert.equal(e.calls.add,0);
});
test('E8.14 price or anchor mismatch blocked',async()=>{
 const e=fixture();e.mark.anchors[0].price++;
 assert.equal((await run(e)).status,'STOP_FOR_REVIEW');
});
test('E8.14 no verified durable reader -> blocked before cloud reads',async()=>{
 const e=fixture();e.journal.durable=false;
 assert.equal((await run(e)).reason,'DURABLE_JOURNAL_READER_NOT_VERIFIED');
 assert.equal(e.calls.show,0);
});
test('E8.14 live chart read error stays quarantined',async()=>{
 const e=fixture();e.chart.list=async()=>{throw Error('network')};
 assert.equal((await run(e)).status,'QUARANTINED_UNRESOLVED');
 assert.equal(e.calls.commit,0);
});
test('E8.14 membership mismatch stops',async()=>{
 const e=fixture();e.inv.marks=[];
 assert.equal((await run(e)).reason,'INCONSISTENT_WORKSPACE_OR_DRAWING_MEMBERSHIP');
});
test('E8.14 stale chart version stops',async()=>{
 const e=fixture();e.w.version=39;
 assert.equal((await run(e)).status,'STOP_FOR_REVIEW');
});
test('E8.14 invalid journal row blocks without chart reads',async()=>{
 const e=fixture();e.record.status='COMMITTED';
 assert.equal((await run(e)).reason,'UNKNOWN_RECORD_INVALID_OR_NOT_QUARANTINED');
 assert.equal(e.calls.show,0);
});
test('E8.14 invalid event key blocks before journal and chart calls',async()=>{
 const e=fixture();const r=await inspectUnknownDrawing({key:'free-form-key',journal:e.journal,chart:e.chart});
 assert.equal(r.status,'BLOCKED');assert.equal(e.calls.journal,0);
});
test('E8.14 incident with missing cloud list adapter is blocked',async()=>{
 const e=fixture();delete e.chart.list;
 assert.equal((await run(e)).reason,'CHART_READ_ADAPTER_MISSING');
});
