import test from 'node:test';
import assert from 'node:assert/strict';
import {createE825CopyOnlyJournalPort,E825_TARGET,E825_AGENT} from './e825_journal_port_candidate.mjs';
import {executeBoundedOnce} from './writer.mjs';
const key='Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|4H:H:1796198400000:BREAK';
const action=()=>({chartIndex:0,tool:'HorizontalLine',
 text:'FWIOS BOS 4H 4H:H:1796198400000:BREAK',
 anchors:[{time:1796198400000,price:60001}],style:{color:'#4089cd'}});
function lab(transition=async args=>({status:'RESERVED',fence:1,lease_expires_at:'2027-01-01T00:00:00Z'})){
 const calls=[];
 const port=createE825CopyOnlyJournalPort({
  database:E825_TARGET,agentId:E825_AGENT,
  transition:async args=>{calls.push(args);return transition(args);}
 });
 return {port,calls};
}
test('E8.25 cannot instantiate a production DB port or untrusted agent',()=>{
 for(const args of [{database:'postgres',agentId:E825_AGENT},
    {database:'e824_lab_ci',agentId:'agent:any-other'},
    {database:'e824_lab_ci',agentId:E825_AGENT}]){
  const r=createE825CopyOnlyJournalPort(args);
  assert.equal(r.status,'BLOCKED');
  assert.equal(r.writer_ready,false);
  assert.equal(r.durable,false);
  assert.equal(r.kind,undefined);
 }
});
test('E8.25 independent lab port cannot satisfy the writer even with forged release',async()=>{
 const {port}=lab();
 assert.equal(port.kind,'E825_COPY_ONLY_UNRELEASED_JOURNAL_PORT');
 assert.equal(port.durable,false);
 assert.equal(port.atomicUniqueClaim,false);
 assert.equal(port.fenceEnforcedByWriter,false);
 const release={
  writer_enabled:true,user_chart_write_approval:true,release_gate_passed:true,
  scope:'FWIOS_BTC_BOS_CHOCH_ADD_ONLY',workspace_id:'Bff6ymmQ',
  concurrency_verified:true,recovery_verified:true,provider_scope_binding_verified:true,
  cloud_agent_identity_verified:true,trade_scope_excluded_verified:true,
  durable_dispatch_barrier_verified:true,single_writer_release_approved:true
 };
 let calls=0;
 const client={
  kind:'APPROVED_SERVER_OPENMARKET_MCP_CHART',authVerified:true,
  workspaceId:'Bff6ymmQ',scopes:['mcp:read','mcp:chart'],
  agentId:'agent:offline-only',async show(){calls++;},
  async list(){calls++;},async add(){calls++;}
 };
 const result=await executeBoundedOnce({release,client,journal:port});
 assert.equal(result.status,'BLOCKED');
 assert.equal(result.reason,'DURABLE_ATOMIC_IDEMPOTENCY_OR_FENCING_NOT_AVAILABLE');
 assert.equal(calls,0);
});
test('E8.25 maps valid lab reservation into bounded fence and expiration',async()=>{
 const {port,calls}=lab();
 const r=await port.reserve({key,scope:'Bff6ymmQ',expectedWorkspaceVersion:40,action:action()});
 assert.equal(r.acquired,true);
 assert.equal(r.status,'PENDING');
 assert.equal(r.fenceToken,'fence:0000000000000001');
 assert.equal(r.leaseUntilMs,Date.parse('2027-01-01T00:00:00Z'));
 assert.equal(calls.length,1);
 assert.equal(calls[0].p_action,'RESERVE');
 assert.equal(calls[0].p_event_key,key);
 assert.equal(calls[0].p_expected_version,40);
 assert.deepEqual(calls[0].p_payload,action());
});
test('E8.25 invalid event/anchor/workspace/tampered style blocked before transport',async()=>{
 const e=lab();
 for(const mutation of [
  x=>x.anchors[0].price=-1,
  x=>x.anchors[0].time=1796198400001,
  x=>x.tool='LongPosition',
  x=>x.chartIndex=1,
  x=>x.text='WRONG',
  x=>x.style.secret='not a color'
 ]){
  const bad=action();mutation(bad);
  const r=await e.port.reserve({key,scope:'Bff6ymmQ',expectedWorkspaceVersion:40,action:bad});
  assert.equal(r.acquired,false);assert.equal(r.reason,'INVALID_ACTION');
 }
 const other=await e.port.reserve({key,scope:'other',expectedWorkspaceVersion:40,action:action()});
 assert.equal(other.reason,'INVALID_ACTION');
 assert.equal(e.calls.length,0);
});
test('E8.25 duplicate lab reserve is a NOOP but pending/unknown cannot replay',async()=>{
 for(const [status,expected] of [['DUPLICATE_NOOP','COMMITTED'],['STOP_FOR_REVIEW','STOP_FOR_REVIEW'],
 ['UNKNOWN','STOP_FOR_REVIEW']]){
  const {port}=lab(async()=>({status}));
  const x=await port.reserve({key,scope:'Bff6ymmQ',expectedWorkspaceVersion:40,action:action()});
  assert.equal(x.acquired,false);assert.equal(x.status,expected);
 }
});
test('E8.25 missing/malformed DB ack cannot be silently accepted or retried',async()=>{
 for(const response of [()=>{throw Error('uncertain DB timeout');},
   ()=>({status:'RESERVED',fence:'not-fence',lease_expires_at:'2027-01-01T00:00:00Z'}),
   ()=>({status:'RESERVED',fence:2,lease_expires_at:'not-date'})]){
  const e=lab(response);
  const x=await e.port.reserve({key,scope:'Bff6ymmQ',expectedWorkspaceVersion:40,action:action()});
  assert.equal(x.acquired,false);assert.equal(x.status,'STOP_FOR_REVIEW');
  assert.equal(e.calls.length,1);
 }
});
test('E8.25 one validated lab dispatch maps strict fence ack',async()=>{
 const e=lab(async args=>({status:'DISPATCHED',fence:1}));
 const r=await e.port.markDispatched({key,
  fenceToken:'fence:0000000000000001',
  expectedWorkspaceVersion:40,action:action()});
 assert.deepEqual(r,{ok:true,status:'DISPATCHED',fenceToken:'fence:0000000000000001'});
 assert.equal(e.calls.length,1);
 assert.equal(e.calls[0].p_action,'DISPATCH');
 assert.equal(e.calls[0].p_fence,'1');
});
test('E8.25 stale/wrong fence, bad action or receipt stop before provider call',async()=>{
 const e=lab(async()=>({status:'DISPATCHED',fence:2}));
 const first=await e.port.markDispatched({key,fenceToken:'fence:0000000000000001',
  expectedWorkspaceVersion:40,action:action()});
 assert.equal(first.ok,false);
 assert.equal(first.reason,'DISPATCH_ACK_UNCERTAIN_NO_PROVIDER_CALL');
 assert.equal(e.calls.length,1);
 const invalid=await e.port.markDispatched({key,fenceToken:'bad-token',
  expectedWorkspaceVersion:40,action:action()});
 assert.equal(invalid.reason,'INVALID_DISPATCH');
 assert.equal(e.calls.length,1);
});
test('E8.25 safe lab ABORT only accepts an explicit before-provider receipt',async()=>{
 const good=lab(async()=>({status:'ABORTED_BEFORE_ADD'}));
 const r=await good.port.markAborted({key,fenceToken:'fence:0000000000000001'});
 assert.equal(r.ok,true);
 assert.equal(good.calls[0].p_action,'ABORT');
 const bad=lab(async()=>({status:'BLOCKED',reason:'ABORT_DISPATCHED_OR_NOT_PENDING'}));
 const nope=await bad.port.markAborted({key,fenceToken:'fence:0000000000000001'});
 assert.equal(nope.ok,false);
 assert.equal(nope.reason,'ABORT_ACK_UNVERIFIED');
});
test('E8.25 never fabricates provider UNKNOWN/COMMIT or pre-dispatch pending hold',async()=>{
 const e=lab();
 const results=await Promise.all([
  e.port.holdPending({key}),
  e.port.markUnknown({key}),
  e.port.markCommitted({key})
 ]);
 assert.deepEqual(results.map(x=>x.ok),[false,false,false]);
 assert.equal(e.calls.length,0);
});
