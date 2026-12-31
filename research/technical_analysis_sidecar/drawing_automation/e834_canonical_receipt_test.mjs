import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {encodeAction,parseCanonicalAction,validateLabReceipt,LAB_AGENT} from './e834_canonical_receipt_lab.mjs';
const vectors=JSON.parse(readFileSync(new URL('./e834_golden_vectors.json',import.meta.url),'utf8'));
const action=()=>structuredClone(vectors[0].action);
function fixture(i=0){
 const a=structuredClone(vectors[i].action),e=encodeAction(a),t=a.closed_at_ms+1000;
 const dispatch={kind:'SYNTHETIC_DURABLE_ACK',status:'ADD_DISPATCHED',workspace_id:'Bff6ymmQ',
  event_key:a.event_key,action_hash:e.sha256,fence:'1',expected_version:40,dispatched_at_ms:t,lease_until_ms:t+120000};
 const receipt={kind:'SYNTHETIC_LAB_ONLY',credential_id:'lab_only_credential_e834',agent_id:LAB_AGENT,
  workspace_id:'Bff6ymmQ',event_key:a.event_key,action_hash:e.sha256,fence:'1',expected_version:40,
  version:41,drawing_id:'lab_only_abcdefgh',receipt_id:'lab_only_12345678',issued_at_ms:t+100};
 const readback={kind:'SYNTHETIC_INDEPENDENT_READBACK',workspace_id:'Bff6ymmQ',version:41,observed_at_ms:t+200,
  marks:[{drawing_id:receipt.drawing_id,agent_id:LAB_AGENT,chartIndex:a.chartIndex,tool:a.tool,text:a.text,anchors:a.anchors,style:a.style}]};
 return {rawAction:e.bytes,dispatch,receipt,readback,nowMs:t+300};
}
const reject=x=>assert.equal(validateLabReceipt(x).status,'STOP_FOR_REVIEW');
test('4H and 1D independently pinned hashes',()=>{
 for(const v of vectors){const e=encodeAction(v.action);assert.equal(e.sha256,v.sha256);assert.deepEqual(parseCanonicalAction(e.bytes),e);}
});
test('canonical key order independent of object insertion',()=>{
 const a=action(),b=Object.fromEntries(Object.entries(a).reverse());assert.deepEqual(encodeAction(a),encodeAction(b));
});
test('strict wire rejects duplicate keys, including escaped/nested, noncanonical representations',()=>{
 const s=encodeAction(action()).bytes;
 for(const bad of [s.replace('"chartIndex":0','"chartIndex":0,"chartIndex":0'),
 s.replace('"chartIndex":0','"chartIndex":0,"chart\\u0049ndex":0'),
 s.replace('"price":60001.125','"price":60001.125,"price":60001.125'),
 s.replace('60001.125','60001.1250'),s.replace('60001.125','6.0001125e4'),
 s.replace('60001.125','60001.12500000000001'),s.replace('"chartIndex":0','"chartIndex":-0'),
 ' '+s,JSON.stringify(action()),s.replace('HorizontalLine','Horizontal\\u004cine')])
 assert.throws(()=>parseCanonicalAction(bad),undefined,bad);
});
test('strict action rejects invalid numeric domain',()=>{
 for(const n of [NaN,Infinity,-Infinity,0,-1,1e8,1e-9,0.123456789]){const a=action();a.anchors[0].price=n;assert.throws(()=>encodeAction(a));}
 for(const n of [0,Number.MAX_SAFE_INTEGER+1,1796212800001]){const a=action();a.closed_at_ms=n;a.anchors[0].time=n;assert.throws(()=>encodeAction(a));}
});
test('action identity, exact fields, provenance and styles fail closed',()=>{
 for(const mut of [
 a=>a.engine_sha='a'.repeat(40),a=>a.analysis_id='unknown',a=>a.agent_id='agent:other',
 a=>a.chartIndex=1,a=>a.event_key=a.event_key.replace('BYBIT_SPOT','BYBIT'),
 a=>a.text='FWIOS fake',a=>a.tool='TrendLine',a=>a.anchors[0].role='start',
 a=>a.anchors[0].time--,a=>a.style.lineWidth=3,a=>a.style.color='#ffffff',
 a=>a.style.lineStyle='dotted',a=>a.style.extra=true,a=>a.extra=1,
 a=>a.event_key=a.event_key.replace('1796198400000','1796212800000')
 ]){const a=action();mut(a);assert.throws(()=>encodeAction(a));}
});
test('synthetic positive for both panes never authorizes actual COMMIT',()=>{
 for(let i=0;i<2;i++){const r=validateLabReceipt(fixture(i));assert.equal(r.status,'LAB_RECEIPT_VALIDATED');
 assert.equal(r.provider_verified,false);assert.equal(r.production_commit_allowed,false);assert.equal(r.automatic_drawing,false);}
});
test('missing, non-durable, stale or mismatched dispatch and replay stop',()=>{
 for(const m of [x=>delete x.dispatch,x=>x.dispatch.kind='REAL',x=>x.dispatch.status='COMMITTED',
 x=>x.dispatch.status='UNKNOWN',x=>x.dispatch.status='PENDING',x=>x.dispatch.fence='0',x=>x.dispatch.fence='9223372036854775807',
 x=>x.dispatch.action_hash='a'.repeat(64),x=>x.dispatch.event_key='wrong',x=>x.dispatch.workspace_id='other',
 x=>x.dispatch.lease_until_ms=x.nowMs,x=>x.dispatch.dispatched_at_ms=x.nowMs+1]){
 const x=fixture();m(x);reject(x);}
});
test('receipt identity, hash, fence, version, timestamp and real-provider claim fail closed',()=>{
 for(const m of [x=>delete x.receipt,x=>x.receipt.kind='PROVIDER_ATTESTED',x=>x.receipt.credential_id='other',
 x=>x.receipt.agent_id='human:other',x=>x.receipt.workspace_id='other',x=>x.receipt.event_key='other',
 x=>x.receipt.action_hash='a'.repeat(64),x=>x.receipt.fence='2',x=>x.receipt.expected_version=39,
 x=>x.receipt.version=40,x=>x.receipt.version=42,x=>x.receipt.drawing_id='real_id123',
 x=>x.receipt.receipt_id='',x=>x.receipt.issued_at_ms=x.nowMs+1,x=>x.receipt.issued_at_ms=x.dispatch.dispatched_at_ms-1,
 x=>x.receipt.provider_verified=true]){
 const x=fixture();m(x);reject(x);}
});
test('independent membership, version, author, pane, anchor and style mismatch stop',()=>{
 for(const m of [x=>delete x.readback,x=>x.readback.kind='REAL',x=>x.readback.workspace_id='other',
 x=>x.readback.version=42,x=>x.readback.observed_at_ms=x.receipt.issued_at_ms-1,x=>x.readback.marks=[],
 x=>x.readback.marks.push(structuredClone(x.readback.marks[0])),
 x=>x.readback.marks.push({...x.readback.marks[0],drawing_id:'lab_only_zzzzzzzz'}),
 x=>x.readback.marks[0].agent_id='human:other',x=>x.readback.marks[0].chartIndex=1,
 x=>x.readback.marks[0].anchors[0].price++,x=>x.readback.marks[0].anchors[0].time--,
 x=>x.readback.marks[0].anchors[0].role='start',x=>x.readback.marks[0].style.lineWidth=3,
 x=>x.readback.marks[0].text='wrong']){
 const x=fixture();m(x);reject(x);}
});
