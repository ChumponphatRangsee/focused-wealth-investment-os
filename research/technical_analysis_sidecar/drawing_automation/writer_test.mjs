import test from 'node:test';
import assert from 'node:assert/strict';
import {executeBoundedOnce,WRITER_VERSION,releaseVerificationAllowed} from './writer.mjs';
import {fixtures,NOW} from './plan_test.mjs';
const clock=()=>NOW;
const release=()=>({writer_enabled:true,user_chart_write_approval:true,release_gate_passed:true,
  scope:'FWIOS_BTC_BOS_CHOCH_ADD_ONLY',workspace_id:'Bff6ymmQ',
  concurrency_verified:true,recovery_verified:true,
  provider_scope_binding_verified:true,cloud_agent_identity_verified:true,
  trade_scope_excluded_verified:true,durable_dispatch_barrier_verified:true,
  single_writer_release_approved:true});
function env(){
 const x=fixtures();let calls={show:0,list:0,add:0,reserve:0,hold:0,dispatch:0,unknown:0,commit:0,aborted:0};
 const agentId='agent:cloud-writer-test',claimed=new Set();
 const client={kind:'APPROVED_SERVER_OPENMARKET_MCP_CHART',authVerified:true,
  workspaceId:'Bff6ymmQ',scopes:['mcp:chart','mcp:read'],agentId,
  async show(){calls.show++;return structuredClone(x.workspace);},
  async list(){calls.list++;return structuredClone(x.drawingList);},
  async add(a){calls.add++;
   const drawingId='written_'+calls.add+'_secure';
   x.workspace.version++;
   x.workspace.drawings.push({drawingId,chartIndex:a.chartIndex,tool:a.tool});
   x.drawingList.marks.push({drawingId,chartIndex:a.chartIndex,tool:a.tool,
    text:a.text,anchors:a.anchors.map(z=>({time:z.time,price:z.price})),
    authorKind:'self',authorId:agentId});
   return {ok:true,drawingId,version:x.workspace.version};
  }
 };
 const journal={kind:'PRODUCTION_ATOMIC_FENCED_DRAWING_JOURNAL',durable:true,
  atomicUniqueClaim:true,fenceEnforcedByWriter:true,
  async reserve({key}){calls.reserve++;if(claimed.has(key))return {acquired:false,status:'COMMITTED'};
   claimed.add(key);return {acquired:true,fenceToken:'fence:abcdefghijklmnop',leaseUntilMs:NOW+120000};},
  async holdPending(){calls.hold++;return {ok:true,status:'PENDING'};},
  async readStatus(){return {workspace_id:'Bff6ymmQ',status:'CLEAR',unresolved_count:0,lease_state:'IDLE',active_event_key:null};},
  async markDispatched({fenceToken}){calls.dispatch++;return {ok:true,status:'DISPATCHED',fenceToken};},
  async markUnknown(){calls.unknown++;return {ok:true};},
  async markCommitted(){calls.commit++;return {ok:true};},
  async markAborted(){calls.aborted++;return {ok:true};}
 };
 return {x,calls,client,journal,release:release()};
}
test('writer fails closed by default; no client or ledger calls',async()=>{
 const e=env(),r=await executeBoundedOnce({preview:e.x.preview,client:e.client,journal:e.journal,clock});
 assert.equal(r.status,'BLOCKED');assert.equal(r.reason,'CLOUD_CHART_WRITER_DISABLED');
 assert.equal(e.calls.show,0);assert.equal(e.calls.add,0);assert.equal(e.calls.reserve,0);
});
test('write release requires complete approval, no trading scope and verified cloud identity',async()=>{
 for(const mutate of [e=>e.release.release_gate_passed=false,
  e=>e.release.recovery_verified=false,e=>e.release.concurrency_verified=false,
  e=>e.client.scopes.push('mcp:trade'),e=>e.client.authVerified=false,
  e=>e.release.provider_scope_binding_verified=false,
  e=>e.release.cloud_agent_identity_verified=false,
  e=>e.release.trade_scope_excluded_verified=false,
  e=>e.release.durable_dispatch_barrier_verified=false,
  e=>e.release.single_writer_release_approved=false,
  e=>e.journal.durable=false,e=>e.journal.fenceEnforcedByWriter=false]){
   const e=env();mutate(e);
   const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
   assert.equal(r.status,'BLOCKED');assert.equal(e.calls.add,0);
  }
});
test('explicitly released, good server identity and durable lease permit one ADD with readback',async()=>{
 const e=env(),r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.version,WRITER_VERSION);assert.equal(r.status,'RECORDED_AND_VERIFIED',r.reason);
 assert.equal(e.calls.add,1);assert.equal(e.calls.reserve,1);
 assert.equal(e.calls.dispatch,1);assert.equal(e.calls.commit,1);
 assert.equal(e.calls.unknown,0);assert.equal(r.auto_trade,false);
 assert.equal(r.scope,'ONE_VERIFIED_ADD_ONLY');assert.equal(r.chart_annotations_allowed,true);
 assert.equal(e.x.workspace.drawings.length,3);
});
test('replayed committed identity returns DUPLICATE_NOOP without another write',async()=>{
 const e=env(),orig=e.journal.reserve;
 e.journal.reserve=async args=>{const v=await orig(args);return {...v,acquired:false,status:'COMMITTED'};};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'DUPLICATE_NOOP');assert.equal(e.calls.add,0);
});
test('unknown or pending duplicate claim blocks without retry',async()=>{
 const e=env();e.journal.reserve=async()=>({acquired:false,status:'UNKNOWN'});
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');assert.equal(e.calls.add,0);
});
test('pre-add chart version change aborts claim and never writes',async()=>{
 const e=env(),orig=e.client.show;
 e.client.show=async()=>{const w=await orig();if(e.calls.show===2)w.version++;return w;};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');assert.equal(e.calls.add,0);assert.equal(e.calls.aborted,1);
});
test('OpenMarket add timeout is quarantined, no blind retry',async()=>{
 const e=env();e.client.add=async()=>{e.calls.add++;throw Error('timeout UNKNOWN outcome');};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');
 assert.equal(e.calls.add,1);assert.equal(e.calls.unknown,1);
});
test('post-write author mismatch is quarantined, not incorrectly verified',async()=>{
 const e=env(),prior=e.client.add;
 e.client.add=async a=>{const ans=await prior(a);e.x.drawingList.marks.at(-1).authorId='human:other';return ans;};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');assert.equal(e.calls.commit,0);
 assert.equal(e.calls.unknown,1);assert.equal(e.calls.add,1);
});
test('durable commit failure creates unknown state rather than success',async()=>{
 const e=env();e.journal.markCommitted=async()=>{e.calls.commit++;throw Error('DB unavailable');};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');assert.equal(e.calls.add,1);
 assert.equal(e.calls.unknown,1);
});
test('invalid/short atomic fencing lease prohibits drawing',async()=>{
 const e=env();e.journal.reserve=async()=>({acquired:true,fenceToken:'bad',leaseUntilMs:NOW+1000});
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');assert.equal(r.outcome_phase,'PRE_DISPATCH');
 assert.equal(e.calls.hold,1);assert.equal(e.calls.unknown,0);assert.equal(e.calls.add,0);
});
test('stale source and wrong workspace identity block before lease',async()=>{
 const e=env();e.x.preview.provider='okx';
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');assert.equal(e.calls.reserve,0);
});

test('E8.23 rejects unverified provider-agent binding despite advertised chart tool',async()=>{
 const e=env();
 delete e.release.provider_scope_binding_verified;
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'E823_PROVIDER_CHART_ONLY_IDENTITY_NOT_ATTESTED');
 assert.equal(e.calls.show,0);
 assert.equal(e.calls.reserve,0);
 assert.equal(e.calls.dispatch,0);
 assert.equal(e.calls.add,0);
});
test('E8.23 fails closed if durable DISPATCH port is absent',async()=>{
 const e=env();
 delete e.journal.markDispatched;
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'DURABLE_ATOMIC_IDEMPOTENCY_OR_FENCING_NOT_AVAILABLE');
 assert.equal(e.calls.reserve,0);assert.equal(e.calls.add,0);
});
test('E8.23 persists exact action intent in reserve and dispatch',async()=>{
 const e=env(),baseReserve=e.journal.reserve,baseDispatch=e.journal.markDispatched;
 let first;
 e.journal.reserve=async args=>{first=args;return baseReserve(args)};
 e.journal.markDispatched=async args=>{
   assert.equal(args.key,first.key);
   assert.deepEqual(args.action,first.action);
   assert.equal(args.expectedWorkspaceVersion,first.expectedWorkspaceVersion);
   assert.equal(args.action.tool,'HorizontalLine');
   assert.equal(args.action.anchors.length,1);
   return baseDispatch(args);
 };
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'RECORDED_AND_VERIFIED',r.reason);
 assert.equal(e.calls.dispatch,1);assert.equal(e.calls.add,1);
});
test('E8.23 dispatch false ack quarantines without any chart ADD',async()=>{
 const e=env();
 e.journal.markDispatched=async()=>{e.calls.dispatch++;return {ok:false,status:'PENDING'};};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'DURABLE_DISPATCH_ACK_INVALID_NO_ADD');
 assert.equal(r.outcome_phase,'DISPATCH_ACK_AMBIGUOUS_PROVIDER_NOT_CALLED');
 assert.equal(e.calls.dispatch,1);assert.equal(e.calls.unknown,0);
 assert.equal(e.calls.add,0);assert.equal(e.calls.commit,0);
});
test('E8.23 dispatch transport error quarantines and never tries ADD',async()=>{
 const e=env();
 e.journal.markDispatched=async()=>{e.calls.dispatch++;throw Error('DB timeout')};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'DURABLE_DISPATCH_ACK_UNKNOWN_NO_ADD');
 assert.equal(e.calls.unknown,0);assert.equal(e.calls.add,0);
});
test('E8.23 stale fenced dispatch ack never permits ADD',async()=>{
 const e=env();
 e.journal.markDispatched=async()=>({ok:true,status:'DISPATCHED',fenceToken:'fence:WRONGTOKEN00000'});
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'DURABLE_DISPATCH_ACK_INVALID_NO_ADD');
 assert.equal(e.calls.unknown,0);
 assert.equal(e.calls.add,0);
});
test('E8.23 verified identity is still insufficient without single-writer release',async()=>{
 const e=env();
 e.release.single_writer_release_approved=false;
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'E823_PROVIDER_DISPATCH_AND_SINGLE_WRITER_NOT_RELEASED');
 assert.equal(e.calls.add,0);
});

test('E8.25 second chart read failure holds PENDING, never emits UNKNOWN before ADD',async()=>{
 const e=env(),original=e.client.show;
 e.client.show=async()=>{const res=await original();if(e.calls.show===2)throw Error('disconnected');return res;};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'PRE_WRITE_RECHECK_UNAVAILABLE');
 assert.equal(r.outcome_phase,'PRE_DISPATCH');
 assert.equal(r.pending_hold_verified,true);
 assert.equal(e.calls.hold,1);
 assert.equal(e.calls.dispatch,0);assert.equal(e.calls.add,0);assert.equal(e.calls.unknown,0);
});
test('E8.25 failed abort verification keeps PENDING under review',async()=>{
 const e=env(),original=e.client.show;
 e.client.show=async()=>{const x=await original();if(e.calls.show===2)x.version++;return x;};
 e.journal.markAborted=async()=>{e.calls.aborted++;return {ok:false}};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'JOURNAL_ABORT_NOT_CONFIRMED');
 assert.equal(e.calls.aborted,1);assert.equal(e.calls.hold,1);
 assert.equal(e.calls.unknown,0);assert.equal(e.calls.dispatch,0);assert.equal(e.calls.add,0);
});
test('E8.25 missing holdPending port blocks before any claim',async()=>{
 const e=env();delete e.journal.holdPending;
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');
 assert.equal(r.reason,'DURABLE_ATOMIC_IDEMPOTENCY_OR_FENCING_NOT_AVAILABLE');
 assert.equal(e.calls.reserve,0);assert.equal(e.calls.add,0);
});
test('E8.25 PENDING hold unverifiable returns STOP without claiming persistence',async()=>{
 const e=env();e.journal.reserve=async()=>({acquired:true,
  fenceToken:'fence:abcdefghijklmnop',leaseUntilMs:NOW+1000});
 e.journal.holdPending=async()=>{e.calls.hold++;throw Error('db unavailable')};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(r.reason,'PRE_DISPATCH_PENDING_HOLD_NOT_VERIFIED_NO_ADD');
 assert.equal(r.pending_hold_verified,false);
 assert.equal(e.calls.hold,1);assert.equal(e.calls.unknown,0);assert.equal(e.calls.add,0);
});
test('E8.25 unknown post-provider journal is not falsely confirmed if write fails',async()=>{
 const e=env();e.client.add=async()=>{e.calls.add++;throw Error('lost OpenMarket response')};
 e.journal.markUnknown=async()=>{e.calls.unknown++;throw Error('DB timeout')};
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');
 assert.equal(r.outcome_phase,'AFTER_PROVIDER_CALL');
 assert.equal(r.unknown_journal_verified,false);
 assert.equal(e.calls.add,1);assert.equal(e.calls.unknown,1);
});

test('MVP explicit deferred signoffs do not fabricate legacy PASS',()=>{
 const legacy={concurrency_verified:true,recovery_verified:true};
 assert.equal(releaseVerificationAllowed(legacy),true);
 const mvp={release_profile:'SIMPLIFIED_MVP_V1',mvp_release_adopted:true,
  concurrency_status:'DEFERRED_NOT_VERIFIED',recovery_status:'DEFERRED_NOT_VERIFIED',
  extended_testing_status:'DEFERRED_NOT_VERIFIED'};
 assert.equal(releaseVerificationAllowed(mvp),true);
 assert.equal(releaseVerificationAllowed({...mvp,mvp_release_adopted:false}),false);
 assert.equal(releaseVerificationAllowed({...mvp,recovery_status:undefined}),false);
 assert.equal(releaseVerificationAllowed({...legacy,...mvp,mvp_release_adopted:false}),false);
});
test('MVP deferral never bypasses provider chart-only authorization',async()=>{
 const e=env();
 delete e.release.concurrency_verified;delete e.release.recovery_verified;
 Object.assign(e.release,{release_profile:'SIMPLIFIED_MVP_V1',mvp_release_adopted:true,
  concurrency_status:'DEFERRED_NOT_VERIFIED',recovery_status:'DEFERRED_NOT_VERIFIED',
  extended_testing_status:'DEFERRED_NOT_VERIFIED',trade_scope_excluded_verified:false});
 const r=await executeBoundedOnce({...e,preview:e.x.preview,clock});
 assert.equal(r.status,'BLOCKED');
 assert.equal(e.calls.reserve,0);assert.equal(e.calls.add,0);
});
