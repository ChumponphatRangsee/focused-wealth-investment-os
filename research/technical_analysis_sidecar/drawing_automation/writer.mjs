import {MCP_V2_PROFILE,isMcpV2,authReleaseAllowed,validMcpV2Evidence} from './mcp_v2_evidence.mjs';
// FWIOS E8.9 — guarded, dependency-injected single-operation writer PROTOTYPE.
// No actual OpenMarket adapter, credentials, Supabase function, cron or writes.
// Required port methods cannot be satisfied by a user-facing ChatGPT connection.
// No implicit retry or rollback, no update/remove, no broker calls.
import {planConfirmedStructureDrawings,WORKSPACE} from './plan.mjs';
export const WRITER_VERSION='fwios-e89-guarded-openmarket-writer-candidate-v1';
const result=(status,reason,extra={})=>Object.freeze({
 version:WRITER_VERSION,status,reason,workspace_id:WORKSPACE,
 automatic_retry:false,automatic_rollback:false,auto_trade:false,
 portfolio_mutation:false,capital_lineage_production_activation:'BLOCKED',...extra
});
const fail=reason=>result('BLOCKED',reason);
// E8.32: read-only workspace-wide journal preflight. Never infer clearance
// from a chart match, an expired lease, or missing/ambiguous journal evidence.
async function journalPreflight(journal){
 let state;
 try{state=await journal.readStatus({scope:WORKSPACE});}
 catch{return result('STOP_FOR_REVIEW','JOURNAL_STATUS_UNAVAILABLE_NO_ADD',{
   journal_review_required:true});}
 if(state?.workspace_id!==WORKSPACE||state?.status!=='CLEAR'||
    state.unresolved_count!==0||state.lease_state!=='IDLE'||state.active_event_key!==null)
   return result('STOP_FOR_REVIEW','JOURNAL_UNRESOLVED_OR_UNVERIFIED_NO_ADD',{
     journal_review_required:true});
 return null;
}
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const reserveValid=x=>x?.acquired===true&&typeof x?.fenceToken==='string'&&
 /^fence:[0-9a-zA-Z_-]{16,80}$/.test(x.fenceToken)&&Number.isSafeInteger(x.leaseUntilMs);
const sameAction=(a,b)=>a?.kind==='ADD_ONLY'&&b?.kind==='ADD_ONLY'&&
 a.idempotency_key===b.idempotency_key&&a.chartIndex===b.chartIndex&&
 a.expected_workspace_version===b.expected_workspace_version&&
 a.text===b.text&&a.anchors?.[0]?.price===b.anchors?.[0]?.price&&
 a.anchors?.[0]?.time===b.anchors?.[0]?.time;
// E8.25: E8.17 CHECK forbids UNKNOWN unless dispatched_at is present.
 // A pre-dispatch failure is NOT evidence that OpenMarket received a call.
async function holdPendingBeforeDispatch(journal,key,fence,reason){
 let held=false;
 try{
   const ack=await journal.holdPending({key,fenceToken:fence,reason});
   held=ack?.ok===true&&ack?.status==='PENDING';
 }catch{}
 return result('STOP_FOR_REVIEW',
   held?reason:'PRE_DISPATCH_PENDING_HOLD_NOT_VERIFIED_NO_ADD',
   {idempotency_key:key,outcome_phase:'PRE_DISPATCH',pending_hold_verified:held,journal_review_required:true});
}
// This path is invoked ONLY after a durable DISPATCH ack and an attempted
// OpenMarket ADD. UNKNOWN is now a valid E8.17 journal transition.
async function quarantineAfterProviderCall(journal,key,fence,reason){
 let ackVerified=false;
 try{
   const ack=await journal.markUnknown({key,fenceToken:fence,reason});
   ackVerified=ack?.ok===true;
 }catch{}
 return result('UNKNOWN_OUTCOME_REVIEW_REQUIRED',reason,
   {idempotency_key:key,outcome_phase:'AFTER_PROVIDER_CALL',
    unknown_journal_verified:ackVerified,journal_review_required:true});
}
const ambiguousDispatch=(key,reason)=>result('STOP_FOR_REVIEW',reason,{
 idempotency_key:key,outcome_phase:'DISPATCH_ACK_AMBIGUOUS_PROVIDER_NOT_CALLED',journal_review_required:true,
 automatic_retry:false
});
/**
 * PRODUCTION-UNRELEASED. When independently released, the caller must supply:
 * - OpenMarket service-owned, approved OAuth MCP client with chart-only scopes;
 * - atomic durable unique-key lease, fencing and UNKNOWN outcome journal;
 * - explicit per-release authorization, and isolated cloud execution identity.
 * This module itself does not request/hold/manage tokens.
 */
// Legacy release remains supported; MVP deferral is explicit, never a fake PASS.
// Adoption is a trusted server-side release decision, not a request flag.
export function releaseVerificationAllowed(release){
 if(['SIMPLIFIED_MVP_V1',MCP_V2_PROFILE].includes(release?.release_profile))
  return release.mvp_release_adopted===true &&
   release.concurrency_status==='DEFERRED_NOT_VERIFIED' &&
   release.recovery_status==='DEFERRED_NOT_VERIFIED' &&
   release.extended_testing_status==='DEFERRED_NOT_VERIFIED';
 return release?.concurrency_verified===true&&release?.recovery_verified===true;
}

export async function executeBoundedOnce({preview,client,journal,release,clock=Date.now}={}){
 if(typeof clock!=='function')return fail('NO_CLOCK');
 if(release?.writer_enabled!==true)return fail('CLOUD_CHART_WRITER_DISABLED');
 if(release?.user_chart_write_approval!==true||release?.release_gate_passed!==true||
   release?.scope!=='FWIOS_BTC_BOS_CHOCH_ADD_ONLY'||
   release?.workspace_id!==WORKSPACE||!releaseVerificationAllowed(release))return fail('PRODUCTION_WRITE_AUTHORIZATION_INCOMPLETE');
 // E8.23: these must originate from *independent provider* scope/agent
 // attestation and an operator-reviewed deployment record, NEVER from
 // tools/list, chart_show, an HTTP body, or the adapter's own booleans.
 if(!authReleaseAllowed(release))
   return fail('E823_PROVIDER_CHART_ONLY_IDENTITY_NOT_ATTESTED');
 if(release?.durable_dispatch_barrier_verified!==true||
   release?.single_writer_release_approved!==true)
   return fail('E823_PROVIDER_DISPATCH_AND_SINGLE_WRITER_NOT_RELEASED');
 if(client?.kind!=='APPROVED_SERVER_OPENMARKET_MCP_CHART'||
   client?.authVerified!==true||client?.workspaceId!==WORKSPACE||
   (isMcpV2(release)?(!validMcpV2Evidence(client?.mcpEvidence,clock())||client.agentId!==client.mcpEvidence.agentId):
    (!Array.isArray(client?.scopes)||!client.scopes.includes('mcp:chart')||client.scopes.includes('mcp:trade')))||typeof client.agentId!=='string'||
   client.agentId.length<8||!['show','list','add'].every(k=>typeof client[k]==='function'))
   return fail('VERIFIED_CLOUD_CHART_OAUTH_NOT_AVAILABLE');
 if(journal?.kind!=='PRODUCTION_ATOMIC_FENCED_DRAWING_JOURNAL'||
    journal?.durable!==true||journal?.atomicUniqueClaim!==true||
    journal?.fenceEnforcedByWriter===true!==true||
    !['reserve','holdPending','markDispatched','markUnknown','markCommitted','markAborted']
      .every(k=>typeof journal[k]==='function'))
   return fail('DURABLE_ATOMIC_IDEMPOTENCY_OR_FENCING_NOT_AVAILABLE');
 const initialJournalStop=await journalPreflight(journal);
 if(initialJournalStop)return initialJournalStop;
 let w,m;
 try{[w,m]=await Promise.all([client.show(WORKSPACE),client.list(WORKSPACE)])}
 catch{return fail('CANNOT_READ_LIVE_WORKSPACE_AND_DRAWING_MEMBERSHIP');}
 const nowMs=clock();
 const plan=planConfirmedStructureDrawings({preview,workspace:w,drawingList:m,nowMs});
 if(plan.status==='BLOCKED'||plan.status==='REVIEW_REQUIRED')
   return fail('PRE_WRITE_'+(plan.reason||'REVIEW_REQUIRED'));
 if(plan.status==='NOOP'){
   const finalJournalStop=await journalPreflight(journal);
   return finalJournalStop??result('NOOP','NO_NEW_ELIGIBLE_STRUCTURE_EVENT');
 }
 if(plan.status!=='PROPOSALS_READY'||plan.actions.length<1||plan.actions.length>2)
   return fail('INVALID_PROPOSAL');
 // Limit to exactly ONE append per invocation. The subsequent scheduled run
 // can handle the remaining pane once it has independently reread new state.
 const op=plan.actions[0];
 let lease;
 // The durable adapter must persist this immutable expected action with its
 // unique event claim and compare on any replay. The DB-side implementation
 // owns canonical hashing/fence validation; never trust the client to hash.
 const action=Object.freeze({
   chartIndex:op.chartIndex,tool:'HorizontalLine',text:op.text,
   anchors:op.anchors.map(a=>Object.freeze({...a})),style:{...op.style}
 });
 try{lease=await journal.reserve({key:op.idempotency_key,scope:WORKSPACE,
    expectedWorkspaceVersion:w.version,action});}
 catch{return fail('JOURNAL_CLAIM_UNAVAILABLE_NO_WRITE');}
 if(lease?.acquired!==true){
   if(lease?.status==='COMMITTED'){
     const finalJournalStop=await journalPreflight(journal);
     return finalJournalStop??result('DUPLICATE_NOOP','ALREADY_COMMITTED',{
       idempotency_key:op.idempotency_key});
   }
   return result('STOP_FOR_REVIEW','DURABLE_CLAIM_PENDING_UNKNOWN_OR_CONFLICT',{
     idempotency_key:op.idempotency_key,journal_review_required:true});
 }
 if(!reserveValid(lease)||lease.leaseUntilMs<=clock()+15000)
  return holdPendingBeforeDispatch(journal,op.idempotency_key,lease?.fenceToken,
   'INVALID_OR_SHORT_ATOMIC_CLAIM_LEASE');
 let latestW,latestM;
 try{[latestW,latestM]=await Promise.all([client.show(WORKSPACE),client.list(WORKSPACE)])}
 catch{return holdPendingBeforeDispatch(journal,op.idempotency_key,lease.fenceToken,'PRE_WRITE_RECHECK_UNAVAILABLE');}
 const latestPlan=planConfirmedStructureDrawings({preview,workspace:latestW,drawingList:latestM,nowMs:clock()});
 if(latestW.version!==w.version||latestPlan.status!=='PROPOSALS_READY'||
    !latestPlan.actions.some(candidate=>sameAction(candidate,op))){
  let aborted;
  try{aborted=await journal.markAborted({
    key:op.idempotency_key,fenceToken:lease.fenceToken,
    reason:'PRE_WRITE_STATE_CHANGED'
  });}catch{return holdPendingBeforeDispatch(journal,op.idempotency_key,
     lease.fenceToken,'JOURNAL_ABORT_UNCERTAIN');}
  if(aborted?.ok!==true)return holdPendingBeforeDispatch(journal,
    op.idempotency_key,lease.fenceToken,'JOURNAL_ABORT_NOT_CONFIRMED');
  return result('STOP_FOR_REVIEW','PRE_WRITE_STATE_CHANGED_NO_MUTATION');
 }
 // E8.23 hardening: persist a fenced DISPATCHED state before invoking
 // OpenMarket. Without a positive durable ack, no HTTP mutation is sent.
 // An uncertain barrier result quarantines the event; never blind retry.
 if(lease.leaseUntilMs<=clock()+15000)
   return holdPendingBeforeDispatch(journal,op.idempotency_key,lease.fenceToken,
     'ATOMIC_CLAIM_LEASE_TOO_SHORT_BEFORE_DISPATCH');
 let dispatched;
 try{dispatched=await journal.markDispatched({
   key:op.idempotency_key,fenceToken:lease.fenceToken,
   expectedWorkspaceVersion:latestW.version,action
 });}catch{return ambiguousDispatch(op.idempotency_key,
    'DURABLE_DISPATCH_ACK_UNKNOWN_NO_ADD');}
 if(dispatched?.ok!==true||dispatched?.status!=='DISPATCHED'||
    dispatched?.fenceToken!==lease.fenceToken)
   return ambiguousDispatch(op.idempotency_key,
      'DURABLE_DISPATCH_ACK_INVALID_NO_ADD');
 // No delete/update operation is possible in this interface.
 let submit;
 try{submit=await client.add({
   workspaceId:WORKSPACE,chartIndex:op.chartIndex,tool:'HorizontalLine',
   anchors:op.anchors,text:op.text,style:op.style,
   narration:'FWIOS BTC closed-candle structure only; '+op.evidence.type+
     '; '+op.idempotency_key
 });}catch{return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'OPENMARKET_ADD_RESULT_UNKNOWN_NO_RETRY');}
 if(submit?.ok!==true||typeof submit.drawingId!=='string'||submit.drawingId.length<8)
   return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'OPENMARKET_ADD_NOT_CONFIRMED');
 let confirmedW,confirmedM;
 try{[confirmedW,confirmedM]=await Promise.all([client.show(WORKSPACE),client.list(WORKSPACE)])}
 catch{return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'POST_WRITE_READBACK_UNAVAILABLE');}
 const matches=confirmedM?.marks?.filter(d=>d.text===op.text)??[];
 const d=matches.length===1?matches[0]:null;
 if(confirmedW?.workspaceId!==WORKSPACE||
   !Number.isSafeInteger(confirmedW.version)||confirmedW.version<=w.version||
   d?.drawingId!==submit.drawingId||d.chartIndex!==op.chartIndex||
   d.tool!=='HorizontalLine'||d.anchors?.length!==1||
   d.anchors[0].time!==op.anchors[0].time||d.anchors[0].price!==op.anchors[0].price||
   d.authorId!==client.agentId||!['self','peer'].includes(d.authorKind)||
   !confirmedW.drawings?.some(x=>x.drawingId===submit.drawingId))
   return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'POST_WRITE_IDENTITY_OR_DRAWING_MISMATCH');
 try{const committed=await journal.markCommitted({
   key:op.idempotency_key,fenceToken:lease.fenceToken,drawingId:submit.drawingId,
   workspaceVersion:confirmedW.version});
   if(committed?.ok!==true)return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'DURABLE_COMMIT_UNCONFIRMED');
 }catch{return quarantineAfterProviderCall(journal,op.idempotency_key,lease.fenceToken,'DURABLE_COMMIT_UNKNOWN');}
 return result('RECORDED_AND_VERIFIED',null,{idempotency_key:op.idempotency_key,
   drawing_id:submit.drawingId,confirmed_workspace_version:confirmedW.version,
   chart_annotations_allowed:true,scope:'ONE_VERIFIED_ADD_ONLY'});
}
