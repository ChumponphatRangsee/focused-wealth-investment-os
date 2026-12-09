import test from 'node:test';
import assert from 'node:assert/strict';
import {runFullLoopCandidate,FULL_LOOP_VERSION} from './full_loop.mjs';
import {fixtures,NOW} from './plan_test.mjs';
const clock=()=>NOW;
const clone=x=>structuredClone(x);
function setup(){
 const f=fixtures(),counts={source:0,show:0,list:0,add:0,claim:0,hold:0,dispatch:0,commit:0,unknown:0};
 const body={
  version:'fwios-e81-sidecar-v6-bridge-v1',mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE',
  status:'READY_FOR_MANUAL_READ_ONLY_REVIEW',asset:'BTC',provider:'bybit',
  analysis_id:f.preview.analysis_id,
  structure_deployment:'MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE',
  structure_native_engine_status:'UNAVAILABLE_V6_NATIVE_ENGINE',
  auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
  write_authorized:false,production_activation:false,shadow_automation:'OFF',
  capital_lineage_production_activation:'BLOCKED',
  frames:f.preview.frames.map(x=>({tf:x.tf,last_close:x.last_close,closed_bars:x.closed_bars})),
  structure_preview:f.preview
 };
 const source={kind:'PINNED_V9_AUTHENTICATED_SUPABASE_READER',
  projectId:'ysjbmeukwbfnxnwqchuq',
  functionSlug:'technical-analysis-sidecar-v1',runtimeVersion:9,
  jwtVerified:true,probeVerified:true,
  async call(request){counts.source++;
   assert.deepEqual(request,{assets:['BTC'],manual_context:'volume_atr_structure'});
   return {statusCode:200,body:clone(body)};
  }};
 const chart={workspaceId:'Bff6ymmQ',kind:'APPROVED_SERVER_OPENMARKET_MCP_CHART',
  authVerified:true,agentId:'agent:fixed-chart-agent',
  scopes:['mcp:read','mcp:chart'],
  async show(){counts.show++;return clone(f.workspace);},
  async list(){counts.list++;return clone(f.drawingList);},
  async add(a){counts.add++;
   const drawingId='mcp_written_'+counts.add+'_agent';
   f.workspace.version++;
   f.workspace.drawings.push({drawingId,chartIndex:a.chartIndex,tool:a.tool});
   f.drawingList.marks.push({drawingId,chartIndex:a.chartIndex,tool:a.tool,
    anchors:a.anchors,text:a.text,authorId:chart.agentId,authorKind:'self'});
   return {ok:true,drawingId};
  }};
 const claimed=new Set();
 const journal={
  kind:'PRODUCTION_ATOMIC_FENCED_DRAWING_JOURNAL',durable:true,atomicUniqueClaim:true,
  fenceEnforcedByWriter:true,
  async reserve({key}){counts.claim++;if(claimed.has(key))return {acquired:false,status:'COMMITTED'};
   claimed.add(key);return {acquired:true,fenceToken:'fence:abcdefghijklmnop',
    leaseUntilMs:NOW+120000};},
  async holdPending(){counts.hold++;return {ok:true,status:'PENDING'};},
  async readStatus(){return {workspace_id:'Bff6ymmQ',status:'CLEAR',unresolved_count:0,lease_state:'IDLE',active_event_key:null};},
  async markDispatched({fenceToken}){counts.dispatch++;return {ok:true,status:'DISPATCHED',fenceToken};},
  async markUnknown(){counts.unknown++;return {ok:true};},
  async markAborted(){return {ok:true};},
  async markCommitted(){counts.commit++;return {ok:true};}
 };
 const release={
  writer_enabled:true,user_chart_write_approval:true,release_gate_passed:true,
  scope:'FWIOS_BTC_BOS_CHOCH_ADD_ONLY',workspace_id:'Bff6ymmQ',
  concurrency_verified:true,recovery_verified:true,
  provider_scope_binding_verified:true,cloud_agent_identity_verified:true,
  trade_scope_excluded_verified:true,durable_dispatch_barrier_verified:true,
  single_writer_release_approved:true
 };
 return {f,body,source,chart,journal,release,counts};
}
const run=e=>runFullLoopCandidate({...e,clock});
test('E8.13 no cloud auth adapter means STOP before source or chart',async()=>{
 const e=setup();delete e.source.jwtVerified;
 const r=await run(e);
 assert.equal(r.version,FULL_LOOP_VERSION);assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'INDEPENDENT_AUTHENTICATED_V9_SOURCE_ADAPTER_UNAVAILABLE');
 assert.equal(e.counts.source,0);assert.equal(e.counts.show,0);assert.equal(e.counts.add,0);
});
test('E8.13 default end-to-end only plans: cannot mutate chart',async()=>{
 const e=setup();delete e.release;
 const r=await run(e);
 assert.equal(r.status,'READY_BUT_WRITER_DISABLED');
 assert.equal(r.writer_enabled,false);assert.equal(r.chart_mutation,false);
 assert.equal(r.proposals.length,2);
 assert.deepEqual(r.proposals.map(a=>a.chartIndex),[0,1]);
 assert.equal(e.counts.source,1);assert.equal(e.counts.show,1);
 assert.equal(e.counts.list,1);assert.equal(e.counts.add,0);assert.equal(e.counts.claim,0);
 assert.equal(r.auto_trade,false);assert.equal(r.portfolio_mutation,false);
});
test('E8.13 NOOP if both timeframes have no fresh confirmed BOS/CHoCH',async()=>{
 const e=setup();e.f.preview.frames.forEach(f=>f.latest_confirmed_breaks=[]);
 const r=await run(e);
 assert.equal(r.status,'NOOP');assert.equal(r.proposals.length,0);
 assert.equal(e.counts.add,0);
});
test('E8.13 only one remaining proposal after exact chart label replay',async()=>{
 const e=setup(),p=e.f.preview.frames.find(x=>x.tf==='4H'),a=p.latest_confirmed_breaks[0];
 const prior={drawingId:'existing_exact_match',tool:'HorizontalLine',chartIndex:0,
  text:'FWIOS '+a.type+' 4H '+a.id,
  anchors:[{time:Date.parse(p.last_close),price:a.break_level}],authorKind:'unknown'};
 e.f.drawingList.marks.push(prior);
 e.f.workspace.drawings.push({drawingId:prior.drawingId,tool:prior.tool,chartIndex:0});
 delete e.release;
 const r=await run(e);assert.equal(r.status,'READY_BUT_WRITER_DISABLED');
 assert.equal(r.proposals.length,1);assert.equal(r.proposals[0].chartIndex,1);
 assert.ok(r.skipped.some(s=>s.reason==='ALREADY_EXISTS_NOOP'));
});
test('E8.13 malformed v9 root body or mismatched analysis fingerprint blocks before chart read',async()=>{
 const changes=[
  e=>e.body.analysis_id='ta-analysis-sha256-v1:'+'0'.repeat(64),
  e=>e.body.provider='okx',
  e=>e.body.status='BLOCKED',
  e=>e.body.mode='MANUAL_READ_ONLY_CONTEXT_CANDIDATE',
  e=>e.body.structure_deployment='BLOCKED_UNMERGED_ENGINE',
  e=>e.body.structure_native_engine_status='READY',
  e=>e.body.frames[0].last_close='2026-12-01T00:00:00.000Z',
  e=>e.body.auto_trade=true,
  e=>e.body.chart_annotations_allowed=true
 ];
 for(const change of changes){
  const e=setup();change(e);
  const r=await run(e);assert.equal(r.status,'BLOCKED');
  assert.equal(r.reason,'V9_AUTHENTICATED_RESPONSE_INTEGRITY_OR_SOURCE_BLOCKED');
  assert.equal(e.counts.show,0);assert.equal(e.counts.add,0);
 }
});
test('E8.13 HTTP error or auth challenge blocks with no fallback to legacy',async()=>{
 for(const http of [401,403,422,500]){
  const e=setup();
  e.source.call=async()=>{e.counts.source++;return {statusCode:http,body:clone(e.body)}};
  const r=await run(e);assert.equal(r.status,'BLOCKED');assert.equal(e.counts.show,0);
 }
});
test('E8.13 source outage returns blocked, no network retry',async()=>{
 const e=setup();e.source.call=async()=>{e.counts.source++;throw Error('HTTP timeout')};
 const r=await run(e);assert.equal(r.status,'BLOCKED');assert.equal(r.reason,'SOURCE_REQUEST_FAILED_NO_RETRY');
 assert.equal(e.counts.source,1);assert.equal(e.counts.show,0);assert.equal(e.counts.add,0);
});
test('E8.13 OpenMarket read outage blocks after source, never writes',async()=>{
 const e=setup();e.chart.show=async()=>{e.counts.show++;throw Error('not connected')};
 const r=await run(e);assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'OPENMARKET_READ_UNAVAILABLE_NO_RETRY');
 assert.equal(e.counts.add,0);assert.equal(e.counts.claim,0);
});
test('E8.13 wrong pane/venue or stale snapshot blocked by planner',async()=>{
 for(const mut of [
  e=>e.f.workspace.panes[0].exchange='BINANCE_SPOT',
  e=>e.f.workspace.version=0,
  e=>e.f.drawingList.marks.pop(),
  e=>e.f.preview.frames[0].last_close='2026-12-01T04:00:00.000Z',
  e=>e.f.workspace.drawings.push({drawingId:'unknown',chartIndex:0,tool:'HorizontalLine'})
 ]){
  const e=setup();mut(e);
  // One case modifies the preview last close; keep outer root coherent to reach the planner.
  e.body.frames=e.f.preview.frames.map(x=>({tf:x.tf,last_close:x.last_close,closed_bars:x.closed_bars}));
  const r=await run(e);assert.equal(r.status,'BLOCKED');assert.equal(e.counts.add,0);
 }
});
test('E8.13 human same-price level causes review, not a writer call',async()=>{
 const e=setup();
 const m={drawingId:'human_still_on_chart',tool:'HorizontalLine',chartIndex:0,
  text:'manual line',anchors:[{time:NOW,price:47500}],authorKind:'human'};
 e.f.workspace.drawings.push({drawingId:m.drawingId,chartIndex:0,tool:'HorizontalLine'});
 e.f.drawingList.marks.push(m);
 const r=await run(e);assert.equal(r.status,'BLOCKED');assert.equal(r.chart_mutation,false);
 assert.equal(e.counts.claim,0);assert.equal(e.counts.add,0);
});
test('E8.13 simulated fully certified ports produce one add with readback (OFFLINE ONLY)',async()=>{
 const e=setup();
 const r=await run(e);assert.equal(r.status,'RECORDED_AND_VERIFIED',r.reason);
 assert.equal(r.chart_mutation,true);assert.equal(e.counts.add,1);
 assert.equal(e.counts.commit,1);assert.equal(e.f.workspace.drawings.length,3);
 assert.ok(r.drawing_id.startsWith('mcp_written_'));
 assert.equal(r.auto_trade,false);
});
test('E8.13 missing durable lock means no chart mutation, even after source and plan pass',async()=>{
 const e=setup();e.journal.durable=false;
 const r=await run(e);assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'DURABLE_ATOMIC_IDEMPOTENCY_OR_FENCING_NOT_AVAILABLE');
 assert.equal(e.counts.add,0);
});
test('E8.13 simulated unknown add timeout quarantines without retry (OFFLINE ONLY)',async()=>{
 const e=setup();e.chart.add=async()=>{e.counts.add++;throw Error('timeout unknown')};
 const r=await run(e);assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');
 assert.equal(e.counts.add,1);assert.equal(e.counts.unknown,1);
 assert.equal(e.counts.commit,0);assert.equal(r.chart_mutation,false);
});
test('E8.13 cannot escalate to mcp:trade for chart writer even if caller asks',async()=>{
 const e=setup();e.chart.scopes.push('mcp:trade');
 const r=await run(e);assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'VERIFIED_CLOUD_CHART_OAUTH_NOT_AVAILABLE');
 assert.equal(e.counts.add,0);
});

test('E8.23 full loop must not claim writer enabled when provider scope is unverified',async()=>{
 const e=setup();
 e.release.provider_scope_binding_verified=false;
 const r=await run(e);
 assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'E823_PROVIDER_CHART_ONLY_IDENTITY_NOT_ATTESTED');
 assert.equal(r.writer_enabled,false);
 assert.equal(r.chart_mutation,false);
 assert.equal(e.counts.claim,0);assert.equal(e.counts.dispatch,0);
 assert.equal(e.counts.add,0);
});
test('E8.23 full loop quarantines missing durable dispatch ack before sending chart ADD',async()=>{
 const e=setup();
 e.journal.markDispatched=async()=>({ok:false,status:'PENDING'});
 const r=await run(e);
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.writer_enabled,false);
 assert.equal(r.chart_mutation,false);
 assert.equal(e.counts.add,0);
 assert.equal(e.counts.unknown,0);
});

test('E8.32 writer-enabled full loop cannot hide journal review behind NOOP',async()=>{
 const e=setup();e.f.preview.frames.forEach(f=>f.latest_confirmed_breaks=[]);
 e.journal.readStatus=async()=>({workspace_id:'Bff6ymmQ',status:'REVIEW_REQUIRED',
  unresolved_count:1,lease_state:'UNKNOWN',active_event_key:'test'});
 const r=await run(e);assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.journal_review_required,true);assert.equal(e.counts.add,0);
});
test('E8.32 read-only full loop remains independent of unreleased journal RPC',async()=>{
 const e=setup();delete e.release;e.f.preview.frames.forEach(f=>f.latest_confirmed_breaks=[]);
 e.journal.readStatus=async()=>{throw Error('not deployed')};
 assert.equal((await run(e)).status,'NOOP');assert.equal(e.counts.add,0);
});
