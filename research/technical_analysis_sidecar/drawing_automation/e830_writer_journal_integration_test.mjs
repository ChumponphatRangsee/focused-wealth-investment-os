// E8.30 test harness only: actual Writer candidate + isolated PG + in-memory provider.
// Not an exported runtime adapter. No provider HTTP, no credentials, no production release.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {executeBoundedOnce} from './writer.mjs';
import {fixtures,NOW} from './plan_test.mjs';
const BRIDGE=fileURLToPath(new URL('./e830_lab_bridge.py',import.meta.url));
const DSN='postgresql://postgres:e829_ci_only@127.0.0.1:5432/e829_lab_ci';
const W='Bff6ymmQ', AGENT='agent:e829-copy-test';
const ENGINE='c9389300541f66e973b6ecd1d9be986c768162a7';
function db(req){
 assert.equal(process.env.E829_TEST_DATABASE_URL,DSN);
 const p=spawnSync('python',[BRIDGE],{input:JSON.stringify(req),encoding:'utf8',
  timeout:10000,maxBuffer:1024*1024,env:process.env});
 if(p.status!==0)throw Error('LAB_BRIDGE_FAILED');
 return JSON.parse(p.stdout);
}
const hash=raw=>createHash('sha256').update(raw,'utf8').digest('hex');
function environment(mode='normal'){
 db({op:'RESET'});
 const x=fixtures();
 // Single genuine-shaped fixture event only; other pane has no new break.
 x.preview.frames[1].latest_confirmed_breaks=[];
 const before=structuredClone(x);
 let n=0,reads=0,ctx;
 const client={
  // These are deliberately synthetic capabilities inside this test, NOT G1 evidence.
  kind:'APPROVED_SERVER_OPENMARKET_MCP_CHART',authVerified:true,
  workspaceId:W,scopes:['mcp:read','mcp:chart'],agentId:AGENT,
  async show(){reads++;
   if(mode==='hold'&&reads===2)throw Error('simulated read failure');
   const w=structuredClone(x.workspace);
   if(mode==='abort'&&reads===2)w.version++;
   return w;
  },
  async list(){return structuredClone(x.drawingList);},
  async add(a){
   n++;
   assert.equal(n,1,'no second simulated ADD');
   const row=db({op:'STATE'}).rows[0];
   assert.equal(row.status,'ADD_DISPATCHED','dispatch must already be committed on another connection');
   assert.equal(row.hash,ctx.hash);
   assert.deepEqual(JSON.parse(row.raw).anchors,a.anchors);
   assert.equal(JSON.parse(row.raw).text,a.text);
   assert.deepEqual(JSON.parse(row.raw).style,a.style);
   const drawingId='lab_only_abcdefgh';
   x.workspace.version++;
   x.workspace.drawings.push({drawingId,chartIndex:a.chartIndex,tool:a.tool});
   x.drawingList.marks.push({drawingId,chartIndex:a.chartIndex,tool:a.tool,
    text:a.text,anchors:a.anchors.map(({time,price})=>({time,price})),
    authorKind:'self',authorId:mode==='bad_author'?'human:other':AGENT});
   if(mode==='timeout')throw Error('simulated timeout after applied ADD');
   return {ok:true,drawingId};
  }
 };
 function ack(r,status){return r?.lab_only===true&&r.status===status&&r.event_key===ctx.key&&
  r.hash===ctx.hash&&r.fence===ctx.fence;}
 function transition(op,receipt){
  return db({op,key:ctx.key,raw:ctx.raw,expected:ctx.expected,fence:ctx.fence,receipt});
 }
 function fenceToken(s){return 'fence:'+s.padStart(16,'0');}
 function matching(key,token){return ctx&&key===ctx.key&&token===fenceToken(ctx.fence);}
 // The production-shaped port exists ONLY in the test closure to exercise the
 // real writer code without weakening its production gate.
 const journal={kind:'PRODUCTION_ATOMIC_FENCED_DRAWING_JOURNAL',durable:true,
  atomicUniqueClaim:true,fenceEnforcedByWriter:true,
  async reserve({key,scope,expectedWorkspaceVersion,action}){
   assert.equal(scope,W);
   const tf=key.split('|')[3];
   const frame=x.preview.frames.find(f=>f.tf===tf);
   const raw=JSON.stringify({event_key:key,agent_id:AGENT,...action,
    engine_sha:ENGINE,analysis_id:x.preview.analysis_id,closed_at_ms:Date.parse(frame.last_close)});
   const h=hash(raw);
   const r=db({op:'RESERVE',key,raw,expected:expectedWorkspaceVersion});
   if(r.status==='DUPLICATE_NOOP'&&r.event_key===key&&r.hash===h)
    return {acquired:false,status:'COMMITTED'};
   if(r.status!=='PENDING'||r.lab_only!==true||r.event_key!==key||r.hash!==h||
      !/^[1-9]\d*$/.test(r.fence)||!Number.isSafeInteger(r.remaining_ms))
    return {acquired:false,status:'STOP_FOR_REVIEW'};
   ctx={key,raw,hash:h,expected:expectedWorkspaceVersion,fence:r.fence};
   return {acquired:true,fenceToken:fenceToken(r.fence),leaseUntilMs:NOW+r.remaining_ms};
  },
  async markDispatched({key,fenceToken:token,expectedWorkspaceVersion,action}){
   if(!matching(key,token)||expectedWorkspaceVersion!==ctx.expected)return {ok:false};
   const stored=JSON.parse(ctx.raw);
   for(const k of ['chartIndex','tool','text','anchors','style'])assert.deepEqual(action[k],stored[k]);
   const r=transition('DISPATCH');
   if(mode==='dispatch_ack_lost')throw Error('simulated lost committed ACK');
   return {ok:ack(r,'ADD_DISPATCHED'),status:'DISPATCHED',fenceToken:token};
  },
  async holdPending({key,fenceToken:token}){
   return {ok:!!matching(key,token)&&ack(transition('HOLD'),'PENDING'),status:'PENDING'};
  },
  async markAborted({key,fenceToken:token}){
   return {ok:!!matching(key,token)&&ack(transition('ABORT'),'ABORTED')};
  },
  async markUnknown({key,fenceToken:token}){
   return {ok:!!matching(key,token)&&ack(transition('UNKNOWN'),'UNKNOWN')};
  },
  async markCommitted({key,fenceToken:token,drawingId,workspaceVersion}){
   if(!matching(key,token))return {ok:false};
   const r=transition('COMMIT',{kind:'SYNTHETIC_LAB_ONLY',event_key:key,
    hash:ctx.hash,agent_id:AGENT,drawing_id:drawingId,version:workspaceVersion});
   if(mode==='commit_ack_lost')throw Error('simulated lost committed ACK');
   return {ok:ack(r,'COMMITTED_TEST_ONLY')};
  }
 };
 const release={writer_enabled:true,user_chart_write_approval:true,release_gate_passed:true,
  scope:'FWIOS_BTC_BOS_CHOCH_ADD_ONLY',workspace_id:W,concurrency_verified:true,
  recovery_verified:true,provider_scope_binding_verified:true,cloud_agent_identity_verified:true,
  trade_scope_excluded_verified:true,durable_dispatch_barrier_verified:true,single_writer_release_approved:true};
 const run=()=>executeBoundedOnce({preview:x.preview,client,journal,release,clock:()=>NOW});
 return {x,before,client,journal,release,run,count:()=>n,state:()=>db({op:'STATE'}).rows};
}
test('E830 actual Writer + PG: committed synthetic receipt, immutable full action and no chart replay',async()=>{
 const e=environment(),r=await e.run();
 assert.equal(r.status,'RECORDED_AND_VERIFIED',r.reason);assert.equal(e.count(),1);
 const [row]=e.state();assert.equal(row.status,'COMMITTED');
 assert.equal(row.receipt.kind,'SYNTHETIC_LAB_ONLY');assert.equal(row.hash,hash(row.raw));
 const action=JSON.parse(row.raw);
 assert.equal(action.anchors[0].role,'point');
 assert.equal(action.anchors[0].time,action.closed_at_ms);
 assert.notEqual(Number(row.key.split(':')[2]),action.closed_at_ms);
 assert.equal((await e.run()).status,'NOOP');assert.equal(e.count(),1);
 // Simulate provider snapshot reverting to pre-ADD version; DB still blocks duplicate.
 e.x.workspace=structuredClone(e.before.workspace);e.x.drawingList=structuredClone(e.before.drawingList);
 assert.equal((await e.run()).status,'DUPLICATE_NOOP');assert.equal(e.count(),1);
});
test('E830 lost dispatch ACK: durable ADD_DISPATCHED, zero provider calls and no replay',async()=>{
 const e=environment('dispatch_ack_lost');assert.equal((await e.run()).status,'STOP_FOR_REVIEW');
 assert.equal(e.count(),0);assert.equal(e.state()[0].status,'ADD_DISPATCHED');
 assert.equal((await e.run()).status,'STOP_FOR_REVIEW');assert.equal(e.count(),0);
});
test('E830 simulated provider timeout after applied ADD: UNKNOWN and no retry',async()=>{
 const e=environment('timeout');const r=await e.run();
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');assert.equal(r.unknown_journal_verified,true);
 assert.equal(e.count(),1);assert.equal(e.state()[0].status,'UNKNOWN');
 e.x.workspace=structuredClone(e.before.workspace);e.x.drawingList=structuredClone(e.before.drawingList);
 assert.equal((await e.run()).status,'STOP_FOR_REVIEW');assert.equal(e.count(),1);
});
test('E830 post-readback author mismatch: UNKNOWN and no commit',async()=>{
 const e=environment('bad_author');assert.equal((await e.run()).status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');
 assert.equal(e.state()[0].status,'UNKNOWN');assert.equal(e.state()[0].receipt,null);assert.equal(e.count(),1);
});
test('E830 lost COMMIT ACK: durable committed but no claimed success',async()=>{
 const e=environment('commit_ack_lost');const r=await e.run();
 assert.equal(r.status,'UNKNOWN_OUTCOME_REVIEW_REQUIRED');assert.equal(r.unknown_journal_verified,false);
 assert.equal(e.state()[0].status,'COMMITTED');assert.equal(e.count(),1);
});
test('E830 pre-dispatch read failure: durable PENDING hold, no ADD or UNKNOWN',async()=>{
 const e=environment('hold');const r=await e.run();
 assert.equal(r.status,'STOP_FOR_REVIEW');assert.equal(r.pending_hold_verified,true);
 assert.equal(e.state()[0].status,'PENDING');assert.equal(e.state()[0].dispatched,false);assert.equal(e.count(),0);
});
test('E830 changed chart version: durable ABORTED without dispatch',async()=>{
 const e=environment('abort');assert.equal((await e.run()).status,'STOP_FOR_REVIEW');
 assert.equal(e.state()[0].status,'ABORTED');assert.equal(e.state()[0].dispatched,false);assert.equal(e.count(),0);
});
test('E830 no new event: no journal and no provider ADD',async()=>{
 const e=environment();e.x.preview.frames[0].latest_confirmed_breaks=[];
 assert.equal((await e.run()).status,'NOOP');assert.deepEqual(e.state(),[]);assert.equal(e.count(),0);
});
test('E830 G1 absent: actual writer rejects before journal or provider ADD',async()=>{
 const e=environment();e.release.provider_scope_binding_verified=false;
 const r=await e.run();assert.equal(r.reason,'E823_PROVIDER_CHART_ONLY_IDENTITY_NOT_ATTESTED');
 assert.deepEqual(e.state(),[]);assert.equal(e.count(),0);
});
