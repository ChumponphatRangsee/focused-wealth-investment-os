// FWIOS E8.13 — fail-closed full-loop ORCHESTRATION CANDIDATE.
// Default is read-only. Injection ports are NOT implementations of remote
// Supabase auth, OpenMarket OAuth, database journal or scheduler. Never auto-trade.
// No imports for fetch, storage, chart writes or broker orders.
import {planConfirmedStructureDrawings,WORKSPACE} from './plan.mjs';
import {executeBoundedOnce} from './writer.mjs';

export const FULL_LOOP_VERSION='fwios-e813-bos-choch-full-loop-candidate-v1';
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const safety=Object.freeze({
 auto_trade:false,portfolio_mutation:false,automatic_retry:false,
 automatic_rollback:false,capital_lineage_production_activation:'BLOCKED',
 shadow_automation:'OFF'
});
const stop=(reason,extra={})=>Object.freeze({
 version:FULL_LOOP_VERSION,status:'BLOCKED',reason,workspace_id:WORKSPACE,
 ...safety,chart_mutation:false,writer_enabled:false,proposals:[],...extra
});
const framesSame=(outer,inner)=>{
 if(!Array.isArray(outer)||outer.length!==2||!Array.isArray(inner)||inner.length!==2)return false;
 for(const tf of ['1D','4H']){
  const a=outer.filter(x=>x?.tf===tf),b=inner.filter(x=>x?.tf===tf);
  if(a.length!==1||b.length!==1||a[0].last_close!==b[0].last_close||
   a[0].closed_bars!==b[0].closed_bars)return false;
 }return true;
};
/**
 * Read-only proof of flow: privileged v9 source -> bounded structure preview ->
 * fresh OpenMarket workspace/drawings -> pure drawing decision.
 *
 * An external, independently audited Cloud adapter must implement source.call
 * with REAL Supabase user JWT and probe secret and chart.show/list via a
 * server-owned OpenMarket OAuth identity. Properties like authVerified or
 * runtimeVersion are ADAPTER CLAIMS, not cryptographic attestation: do not
 * accept objects constructed from HTTP body or user input as trusted ports.
 *
 * Only if an independently released writer is explicitly enabled will the
 * existing bounded writer be invoked; the original writer performs separate
 * OAuth, durable fencing, release and post-write checks.
 */
/** @param {{source?:any,chart?:any,journal?:any,release?:Record<string,unknown>,clock?:()=>number}} [options] */
export async function runFullLoopCandidate({
 source,chart,journal,release,clock=Date.now
}={}){
 if(typeof clock!=='function')return stop('NO_TRUSTED_CLOCK');
 const now=clock();
 if(!Number.isSafeInteger(now)||now<0)return stop('INVALID_CLOCK');
 if(source?.kind!=='PINNED_V9_AUTHENTICATED_SUPABASE_READER'||
    source?.projectId!=='ysjbmeukwbfnxnwqchuq'||
    source?.functionSlug!=='technical-analysis-sidecar-v1'||
    source?.runtimeVersion!==9||source?.jwtVerified!==true||
    source?.probeVerified!==true||typeof source.call!=='function')
   return stop('INDEPENDENT_AUTHENTICATED_V9_SOURCE_ADAPTER_UNAVAILABLE');
 if(chart?.workspaceId!==WORKSPACE||!['show','list'].every(k=>typeof chart[k]==='function'))
   return stop('OPENMARKET_WORKSPACE_READER_UNAVAILABLE');
 let reply;
 try{reply=await source.call({assets:['BTC'],manual_context:'volume_atr_structure'});}
 catch{return stop('SOURCE_REQUEST_FAILED_NO_RETRY');}
 const b=reply?.body;
 if(reply?.statusCode!==200||!isObj(b)||b.status!=='READY_FOR_MANUAL_READ_ONLY_REVIEW'||
   b.mode!=='MANUAL_READ_ONLY_STRUCTURE_CANDIDATE'||
   b.structure_deployment!=='MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE'||
   b.structure_native_engine_status!=='UNAVAILABLE_V6_NATIVE_ENGINE'||
   b.asset!=='BTC'||b.provider!=='bybit'||b.auto_trade!==false||
   b.portfolio_mutation!==false||b.chart_annotations_allowed!==false||
   b.write_authorized!==false||b.production_activation!==false||
   b.shadow_automation!=='OFF'||b.capital_lineage_production_activation!=='BLOCKED'||
   !/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(b.analysis_id??'')||
   !isObj(b.structure_preview)||b.structure_preview.status!=='PREVIEW_READY'||
   b.structure_preview.analysis_id!==b.analysis_id||
   b.structure_preview.provider!==b.provider||
   !framesSame(b.frames,b.structure_preview.frames))
   return stop('V9_AUTHENTICATED_RESPONSE_INTEGRITY_OR_SOURCE_BLOCKED');
 let w,d;
 try{[w,d]=await Promise.all([chart.show(WORKSPACE),chart.list(WORKSPACE)]);}
 catch{return stop('OPENMARKET_READ_UNAVAILABLE_NO_RETRY');}
 const preflight=planConfirmedStructureDrawings({
   preview:b.structure_preview,workspace:w,drawingList:d,nowMs:clock()
 });
 const summary={
   source_analysis_id:b.analysis_id,
   structure_status:b.structure_preview.status,
   preflight_status:preflight.status,
   preflight_reason:preflight.reason,
   workspace_version:w?.version??null,
   skipped:preflight.skipped??[],
   review:preflight.review??[]
 };
 if(preflight.status==='BLOCKED'||preflight.status==='REVIEW_REQUIRED')
   return stop('DRAWING_PREFLIGHT_'+(preflight.reason??'REVIEW_REQUIRED'),summary);
 if(preflight.status==='NOOP'&&release?.writer_enabled!==true)
   return Object.freeze({version:FULL_LOOP_VERSION,status:'NOOP',
      reason:'NO_NEW_CONFIRMED_BOS_CHOCH_AT_LAST_CLOSE',workspace_id:WORKSPACE,
      ...safety,chart_mutation:false,writer_enabled:false,proposals:[],...summary});
 if(preflight.status!=='NOOP'&&(preflight.status!=='PROPOSALS_READY'||preflight.actions.length<1||
    preflight.actions.length>2))return stop('INVALID_DRAWING_PLAN',summary);
 // No automatic write when the Cloud Writer release gate is absent.
 if(release?.writer_enabled!==true)
   return Object.freeze({version:FULL_LOOP_VERSION,status:'READY_BUT_WRITER_DISABLED',
     reason:'CLOUD_OAUTH_JOURNAL_AND_RECOVERY_NOT_RELEASED',workspace_id:WORKSPACE,
     ...safety,chart_mutation:false,writer_enabled:false,
     proposals:preflight.actions.map(a=>({
       idempotency_key:a.idempotency_key,chartIndex:a.chartIndex,
       tool:a.tool,anchors:a.anchors,text:a.text,style:a.style
     })),...summary});
 // The injected writer verifies actual Cloud chart-only OAuth, exclusive
 // durable fencing journal, explicit write release and readback. A proposal
 // itself is never an authorization to write.
 const out=await executeBoundedOnce({
   preview:b.structure_preview,client:chart,journal,release,clock
 });
 return Object.freeze({version:FULL_LOOP_VERSION,status:out.status,
   reason:out.reason,workspace_id:WORKSPACE,
   journal_review_required:out.journal_review_required===true,...safety,
   chart_mutation:out.status==='RECORDED_AND_VERIFIED',
   // Do not advertise a live enabled writer when its own provider-scope or
   // durable-dispatch gate has just blocked the attempted operation.
   writer_enabled:out.status==='RECORDED_AND_VERIFIED',proposals:[],
   drawing_id:out.drawing_id??null,
   idempotency_key:out.idempotency_key??null,
   ...summary});
}
