// E8.41 server-only composition of the actual E836 transport and E840
// native connection. UNRELEASED: no HTTP entrypoint or scheduler registration.
// Do not create a native session or reserve an event until the independent
// release contract is satisfied and a real receipt/COMMIT port is available.
import {createCloudChartAddTransport} from './e836_cloud_chart_add_transport.mjs';
import {openNativeJournal} from './e840_native_writer_connection.ts';
import {createPinnedSidecarSource} from './live_source_reader.mjs';
import {runFullLoopCandidate} from './full_loop.mjs';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';

type Binding={agentId:string;credentialId:string;scopes:string[];expiresAtMs:number};
type Provenance={engineSha:string;analysisId:string};
type Release=Record<string,unknown>;
type VerifyBinding=(token:string)=>Promise<Binding>;
const WORKSPACE='Bff6ymmQ';
const blocked=(reason:string,extra:Record<string,unknown>={})=>Object.freeze({
 status:'BLOCKED',reason,workspace_id:WORKSPACE,...extra,
 chart_mutation:false,writer_enabled:false,automatic_drawing:false,
 auto_trade:false,portfolio_mutation:false,automatic_retry:false,
 shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'
});
function fullRelease(r:Release|undefined){
 return r?.writer_enabled===true&&r.user_chart_write_approval===true&&
   r.release_gate_passed===true&&r.scope==='FWIOS_BTC_BOS_CHOCH_ADD_ONLY'&&
   r.workspace_id===WORKSPACE&&r.concurrency_verified===true&&r.recovery_verified===true&&
   r.provider_scope_binding_verified===true&&r.cloud_agent_identity_verified===true&&
   r.trade_scope_excluded_verified===true&&r.durable_dispatch_barrier_verified===true&&
   r.single_writer_release_approved===true;
}
function validBinding(b:Binding){
 return typeof b?.agentId==='string'&&/^[A-Za-z0-9_.:@-]{8,128}$/.test(b.agentId)&&
   typeof b.credentialId==='string'&&b.credentialId.length>=8&&
   Array.isArray(b.scopes)&&b.scopes.includes('mcp:read')&&b.scopes.includes('mcp:chart')&&
   !b.scopes.includes('mcp:trade')&&Number.isSafeInteger(b.expiresAtMs)&&
   b.expiresAtMs>Date.now()+30000;
}
// Internal wiring only. This does not grant released port identities.
// The callback must originate from provider-authoritative verification
// in trusted deployment code, never a caller-supplied object or tools/list.
// This helper is not exported; it cannot be used as a public writer API.
async function connectPartialPorts({token,verifyBinding,provenance}:{
 token:string;verifyBinding:VerifyBinding;provenance:Provenance
}){
 const binding=await verifyBinding(token);
 if(!validBinding(binding))throw Error('PROVIDER_BINDING_UNVERIFIED');
 const native=await openNativeJournal({...provenance,agentId:binding.agentId});
 try{
   const chart=createCloudChartAddTransport({
     token,
     verifyBinding:async(presented:string)=>{
       if(presented!==token)throw Error('TOKEN_BINDING_MISMATCH');
       const current=await verifyBinding(presented);
       if(!validBinding(current)||current.agentId!==binding.agentId||
          current.credentialId!==binding.credentialId)
         throw Error('PROVIDER_BINDING_CHANGED');
       return current;
     },
     authorizeDispatch:native.journal.consumeDispatch
   });
   return {chart,journal:native.journal,close:native.close};
 }catch{
   await native.close().catch(()=>{});
   throw Error('PARTIAL_PORT_CONNECTION_FAILED');
 }
}
// The currently deployed E839 SQL API has no COMMIT handler, E840 is
// intentionally PARTIAL_UNRELEASED and E836 can return observed ACK/readback evidence, not COMMIT authorization.
// This module must never pretend these are approved writer ports. A future
// release has to implement a real provider-authenticated receipt verifier,
// durable COMMIT adapter and trusted release record before invoking the
// existing guarded writer. No configuration flag can bypass that fact.
export async function runE841NativeWriterCandidate({
 sourceJwt,probeToken,chartToken,release
}:{
 sourceJwt:string;probeToken:string;chartToken:string;release?:Release
}){
 try{
   const source=createPinnedSidecarSource({sourceJwt,probeToken});
   const chart=createCloudChartReadOnly({token:chartToken});
   // The existing validator fetches the actual closed-candle source and
   // independently reads the workspace. Never accept supplied proposals.
   const plan=await runFullLoopCandidate({source,chart});
   if(plan.status==='NOOP')return Object.freeze({...plan,
     writer_enabled:false,automatic_drawing:false,chart_mutation:false});
   if(plan.status!=='READY_BUT_WRITER_DISABLED')return blocked('LIVE_PLAN_NOT_ELIGIBLE');
   if(!fullRelease(release))return blocked('EXISTING_RELEASE_CONTRACT_NOT_SATISFIED',{
     source_analysis_id:plan.source_analysis_id,workspace_version:plan.workspace_version
   });
   // Intentional hard block. connectPartialPorts is defined above to make the
   // adapter wiring concrete, but is NOT called while COMMIT is absent.
   // Do not open DSN, claim a lease, call ADD, or pass false release proofs.
   return blocked('DURABLE_COMMIT_AND_PROVIDER_BINDING_NOT_RELEASED',{
     source_analysis_id:plan.source_analysis_id,workspace_version:plan.workspace_version
   });
 }catch{return blocked('RUNTIME_PREFLIGHT_FAILED_NO_RETRY');}
}
