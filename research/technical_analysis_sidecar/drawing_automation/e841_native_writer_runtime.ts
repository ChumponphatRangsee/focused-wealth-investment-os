// E8.41 server-only native Writer/Verifier integration candidate.
// No HTTP entrypoint, cron registration, fake provider binding, or implicit release.
// A deployment must supply independently authenticated provider binding.
// The MVP composes both restricted DB roles in one server runtime; no receipt HTTP API.
// Never construct release, binding or verifier ports from a request body.
import {createCloudChartAddTransport} from './e836_cloud_chart_add_transport.mjs';
import {openNativeJournal} from './e840_native_writer_connection.ts';
import {createPinnedSidecarSource} from './live_source_reader.mjs';
import {runFullLoopCandidate} from './full_loop.mjs';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
import {releaseVerificationAllowed} from './writer.mjs';
import {MCP_V2_PROFILE,isMcpV2,authReleaseAllowed,validBindingForRelease} from './mcp_v2_evidence.mjs';
import {preflightNativeVerifier,commitObservedReceipt} from './e841_native_verifier_connection.mjs';

type Binding={agentId:string;credentialId:string;scopes?:string[];expiresAtMs?:number;kind?:string;workspaceId?:string;observedAtMs?:number;tools?:readonly string[];provider_credential_id_status?:string;provider_scope_status?:string;provider_expiry_status?:string};
export type VerifyBinding=(token:string)=>Promise<Binding>;
type Provenance={engineSha:string;analysisId:string};
type Release=Record<string,unknown>;
// Deployment-owned verifier port, NOT a caller-provided receipt API.
// The verifier independently checks its native role and provider readback before
// invoking its separate E841 COMMIT connection. A local function that merely
// echoes supplied claims is not an acceptable transport implementation.
type IsolatedVerifier={
 preflight:()=>Promise<{status:string,role:string,workspace_id:string,agent_id:string,credential_id:string}>;
 commit:(observed:unknown)=>Promise<{ok:boolean,status:string,event_key:string,drawing_id:string,
  confirmed_workspace_version:number,receipt_sha256:string}>;
};
const WORKSPACE='Bff6ymmQ';
const blocked=(reason:string,extra:Record<string,unknown>={})=>Object.freeze({
 status:'BLOCKED',reason,workspace_id:WORKSPACE,...extra,
 chart_mutation:false,writer_enabled:false,automatic_drawing:false,
 auto_trade:false,portfolio_mutation:false,automatic_retry:false,
 shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'
});
const uncertain=(reason:string)=>Object.freeze({ok:false,status:'STOP_FOR_REVIEW',reason});
function fullRelease(r:Release|undefined){
 return r?.writer_enabled===true&&r.user_chart_write_approval===true&&
   r.release_gate_passed===true&&r.scope==='FWIOS_BTC_BOS_CHOCH_ADD_ONLY'&&
   r.workspace_id===WORKSPACE&&releaseVerificationAllowed(r)&&
   authReleaseAllowed(r)&&r.durable_dispatch_barrier_verified===true&&
   r.single_writer_release_approved===true;
}
const sha256=async(raw:string)=>Array.from(new Uint8Array(await crypto.subtle.digest(
 'SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
// All labels consumed by the original guarded Writer are assigned only after
// the existing release gate, authoritative provider resolver, native Writer
// preflight and independently controlled Verifier preflight have succeeded.
// This composition is not itself evidence that those dependencies exist.
async function connectReleasedPorts({token,verifyBinding,verifier,provenance,release}:{
 token:string;verifyBinding:VerifyBinding;verifier:IsolatedVerifier;
 provenance:Provenance;release:Release
}){
 if(!fullRelease(release))throw Error('EXISTING_RELEASE_CONTRACT_NOT_SATISFIED');
 const binding=await verifyBinding(token);
 if(!validBindingForRelease(binding,release))throw Error('PROVIDER_BINDING_UNVERIFIED');
 const v=await verifier.preflight();
 if(v?.status!=='NATIVE_VERIFIER_READY'||v.role!=='fwios_chart_receipt_verifier'||
    v.workspace_id!==WORKSPACE||v.agent_id!==binding.agentId||
    v.credential_id!==binding.credentialId)throw Error('ISOLATED_VERIFIER_PREFLIGHT_UNVERIFIED');
 const native=await openNativeJournal({...provenance,agentId:binding.agentId});
 try{
   let observed:any=null,permit:any=null,commitAttempted=false;
   const transport=createCloudChartAddTransport({
     token,release,
     verifyBinding:async(presented:string)=>{
       if(presented!==token)throw Error('TOKEN_BINDING_MISMATCH');
       const current=await verifyBinding(presented);
       if(!validBindingForRelease(current,release)||current.agentId!==binding.agentId||
          current.credentialId!==binding.credentialId)
         throw Error('PROVIDER_BINDING_CHANGED');
       return current;
     },
     authorizeDispatch:(input:any)=>{
       if(permit)throw Error('DISPATCH_ALREADY_CONSUMED');
       permit=native.journal.consumeDispatch(input);
       return permit;
     }
   });
   const chart=Object.freeze({
     kind:'APPROVED_SERVER_OPENMARKET_MCP_CHART',
     authVerified:true,workspaceId:WORKSPACE,agentId:binding.agentId,
     ...(isMcpV2(release)?{mcpEvidence:binding}:{scopes:Object.freeze([...(binding.scopes??[])])}),
     show:transport.show,list:transport.list,
     async add(action:any){
       if(observed)throw Error('ADD_ALREADY_OBSERVED_NO_RETRY');
       const out=await transport.add(action);
       const r=out?.receipt;
       if(!permit||out?.status!=='PROVIDER_ACK_AND_READBACK_OBSERVED'||
          out.provider_readback_verified!==true||out.production_commit_allowed!==false||
          !r||r.workspace_id!==WORKSPACE||r.event_key!==permit.eventKey||
          r.action_sha256!==permit.hash||r.fence!==permit.fence||
          r.expected_version!==permit.expectedWorkspaceVersion||r.agent_id!==binding.agentId||
          r.credential_id!==binding.credentialId||r.drawing_id!==out.drawingId||
          r.acknowledged_version!==out.version||r.observed_version!==out.version)
         throw Error('OBSERVED_ACK_NOT_BOUND_TO_DISPATCH');
       // Snapshot exact bytes; never accept an external receipt in this port.
       observed=JSON.parse(JSON.stringify(out));
       return Object.freeze({ok:true,drawingId:out.drawingId,version:out.version});
     }
   });
   const j=native.journal;
   const journal=Object.freeze({
     kind:'PRODUCTION_ATOMIC_FENCED_DRAWING_JOURNAL',
     durable:true,atomicUniqueClaim:true,fenceEnforcedByWriter:true,
     readStatus:j.readStatus,reserve:j.reserve,holdPending:j.holdPending,
     markDispatched:j.markDispatched,markUnknown:j.markUnknown,markAborted:j.markAborted,
     async markCommitted({key,fenceToken,drawingId,workspaceVersion}:any){
       if(commitAttempted||!observed||!permit)return uncertain('VERIFIER_RECEIPT_MISSING_OR_USED');
       commitAttempted=true;
       const r=observed.receipt;
       if(key!==r.event_key||key!==permit.eventKey||fenceToken!=='fence:'+permit.fence.padStart(16,'0')||
          drawingId!==r.drawing_id||workspaceVersion!==r.observed_version||
          Date.now()-r.observed_at_ms>30000||r.observed_at_ms>Date.now())
         return uncertain('VERIFIER_COMMIT_INTENT_MISMATCH_OR_STALE');
       try{
         const hash=await sha256(JSON.stringify(r));
         const ack=await verifier.commit(observed);
         if(ack?.ok!==true||ack.status!=='COMMITTED'||ack.event_key!==key||
            ack.drawing_id!==drawingId||ack.confirmed_workspace_version!==workspaceVersion||
            ack.receipt_sha256!==hash)return uncertain('DURABLE_COMMIT_ACK_UNVERIFIED');
         const state=await j.readStatus({scope:WORKSPACE});
         if(state.status!=='CLEAR'||state.lease_state!=='IDLE'||state.unresolved_count!==0||
            state.active_event_key!==null)return uncertain('POST_COMMIT_JOURNAL_UNVERIFIED');
         return Object.freeze({ok:true,status:'COMMITTED'});
       }catch{return uncertain('DURABLE_COMMIT_UNCERTAIN_NO_RETRY')}
     }
   });
   return {chart,journal,close:native.close};
 }catch{
   await native.close().catch(()=>{});
   throw Error('NATIVE_PORT_CONNECTION_FAILED');
 }
}
// Called by trusted deployment code only. Production has no authoritative
// binding resolver registered. Legacy injection remains available.
// Preserve the effective release contract until a valid revision is adopted.
export async function runE841NativeWriterCandidate({
 sourceJwt,probeToken,chartToken,release,verifyBinding,verifier,engineSha
}:{
 sourceJwt:string;probeToken:string;chartToken:string;release?:Release;
 verifyBinding?:VerifyBinding;verifier?:IsolatedVerifier;engineSha?:string
}){
 let ports:Awaited<ReturnType<typeof connectReleasedPorts>>|undefined;
 try{
   if(isMcpV2(release)){
     if(!fullRelease(release)||typeof verifyBinding!=='function'||!validBindingForRelease(await verifyBinding(chartToken),release))return blocked('MCP_V2_AUTHENTICATED_EVIDENCE_UNAVAILABLE');
   }
   const pinned=createPinnedSidecarSource({sourceJwt,probeToken});
   const chart=createCloudChartReadOnly({token:chartToken,mcpV2:isMcpV2(release)});
   if(isMcpV2(release))await chart.observeIdentity();
   // Pin one actual source response within this invocation so that the
   // immutable journal analysis ID cannot silently change between preflight
   // and the existing guarded writer's independent chart recheck.
   let sourceReply:ReturnType<typeof pinned.call>|undefined;
   const source=Object.freeze({...pinned,call:(q:any)=>{
     if(q?.manual_context!=='volume_atr_structure'||q?.assets?.length!==1||
        q.assets[0]!=='BTC'||Object.keys(q).length!==2)throw Error('SOURCE_SCOPE_INVALID');
     return sourceReply??(sourceReply=pinned.call(q));
   }});
   const plan=await runFullLoopCandidate({source,chart}) as {status:string;source_analysis_id?:unknown;workspace_version?:unknown;[key:string]:unknown};
   if(plan.status==='NOOP')return Object.freeze({...plan,
     writer_enabled:false,automatic_drawing:false,chart_mutation:false});
   if(plan.status!=='READY_BUT_WRITER_DISABLED')return blocked('LIVE_PLAN_NOT_ELIGIBLE');
   const evidence={source_analysis_id:plan.source_analysis_id,workspace_version:plan.workspace_version};
   if(!fullRelease(release))return blocked('EXISTING_RELEASE_CONTRACT_NOT_SATISFIED',evidence);
   if(typeof verifyBinding!=='function'||typeof verifier?.preflight!=='function'||
      typeof verifier?.commit!=='function')return blocked('INDEPENDENT_PROVIDER_OR_VERIFIER_TRANSPORT_UNAVAILABLE',evidence);
   // Engine pin must come from the independently reviewed trusted deployment,
   // not from HTTP input, the current GitHub head or an invented SHA.
   if(typeof engineSha!=='string'||!/^[0-9a-f]{40}$/.test(engineSha)||
      typeof plan.source_analysis_id!=='string'||
      !/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(plan.source_analysis_id))
     return blocked('PINNED_ENGINE_OR_ANALYSIS_PROVENANCE_UNAVAILABLE',evidence);
   ports=await connectReleasedPorts({token:chartToken,verifyBinding,verifier,
     provenance:{engineSha,analysisId:plan.source_analysis_id},release:release!});
   // Existing writer still owns release, current chart recheck, one ADD,
   // fenced dispatch and ambiguity quarantine; only the real receipt bridge
   // replaces the former hard-coded COMMIT-unavailable path.
   return await runFullLoopCandidate({source,chart:ports.chart,journal:ports.journal,release});
 }catch{
   // Once a port is constructed, an unexpected failure cannot prove that
   // there was no side effect. Do not advertise a clean NOOP or retry.
   if(ports)return Object.freeze({...blocked('NATIVE_LOOP_OUTCOME_UNCERTAIN_NO_RETRY'),
     status:'STOP_FOR_REVIEW',chart_mutation:null,journal_review_required:true});
   return blocked('RUNTIME_PREFLIGHT_FAILED_NO_RETRY');
 }finally{if(ports)await ports.close().catch(()=>{})}
}

// Simplified MVP composition: one invocation, two distinct native DB roles.
// The verifier opens its own authenticated provider readback and COMMIT session.
// Binding must still come from actual provider-authoritative server code.
// No new Edge entrypoint, cron, credential creation, or automatic activation.
export async function runE841SingleRuntime({
 sourceJwt,probeToken,chartToken,release,verifyBinding,engineSha
}:{
 sourceJwt:string;probeToken:string;chartToken:string;release:Release;
 verifyBinding:VerifyBinding;engineSha:string
}){
 if(!['SIMPLIFIED_MVP_V1',MCP_V2_PROFILE].includes(String(release?.release_profile))||!fullRelease(release))
  return blocked('MVP_RELEASE_NOT_ADOPTED_OR_VERIFIED');
 if(typeof verifyBinding!=='function'||chartToken!==Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN'))
  return blocked('MVP_PROVIDER_BINDING_OR_TOKEN_UNAVAILABLE');
 const verifier:IsolatedVerifier={
  preflight:()=>preflightNativeVerifier({verifyBinding,release}) as ReturnType<IsolatedVerifier['preflight']>,
  commit:(observed:unknown)=>commitObservedReceipt({observed,verifyBinding,release}) as ReturnType<IsolatedVerifier['commit']>
 };
 return runE841NativeWriterCandidate({sourceJwt,probeToken,chartToken,release,verifyBinding,verifier,engineSha});
}
