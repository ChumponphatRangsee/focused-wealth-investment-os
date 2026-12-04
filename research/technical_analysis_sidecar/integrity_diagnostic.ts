import {CONTEXT_SCHEMA} from './mtf_classifier.ts';
import {collectManualAnalysisEvidence,verifyAnalysisInputs} from './visualization_layer.ts';
import {independentIndicators,compareNumerical,REFERENCE_VERSION,ABS_TOLERANCE} from './numerical_reference.ts';
import type {Asset} from './engine.ts';
type Evidence=Awaited<ReturnType<typeof collectManualAnalysisEvidence>>;
export async function verifyNumericalEvidence({analysis,inputs}:Evidence){
 const reproduction=await verifyAnalysisInputs(analysis,inputs);
 const frames=[];
 if(reproduction.status==='PASS'){
  for(const f of analysis.frames){
   const x=reproduction.verified.get(f.tf);
   if(!x||!f.indicators){frames.push({tf:f.tf,status:'NOT_VERIFIED',checks:[]});continue}
   try{frames.push({tf:f.tf,bars:x.bars.length,dataset_fingerprint:f.provenance?.dataset_fingerprint,...compareNumerical(f.indicators,independentIndicators(x.bars))})}
   catch{frames.push({tf:f.tf,status:'FAIL',reason:'REFERENCE_CALCULATION_FAILED',checks:[]})}
  }
 }
 const numerical_status=reproduction.status!=='PASS'?'NOT_VERIFIED':frames.some(f=>f.status==='FAIL')?'FAIL':frames.length===3&&frames.every(f=>f.status==='PASS')?'PASS':'NOT_VERIFIED';
 return {status:reproduction.status==='FAIL'||numerical_status==='FAIL'?'FAIL':reproduction.status==='PASS'&&numerical_status==='PASS'?'PASS':'NOT_VERIFIED',
  exact_input_reproduction:{status:reproduction.status,reason:reproduction.reason,frames:reproduction.frames},
  independent_numerical:{status:numerical_status,reference_version:REFERENCE_VERSION,absolute_tolerance:ABS_TOLERANCE,frames},
  scope:'SAME_INVOCATION_NORMALIZED_WINDOWS_NOT_SOURCE_AUTHENTICITY',raw_ohlcv_exported:false,raw_ohlcv_persisted:false,chart_annotations_allowed:false,openmarket_consistency:'NOT_VERIFIED',permanent_reproducibility:'NOT_VERIFIED'};
}
export async function runIntegrityDiagnostic(f:typeof fetch,now:()=>number,delay:(ms:number)=>Promise<void>,asset:Asset='BTC'){
 const start=now(),evidence=await collectManualAnalysisEvidence(asset,f,now,delay);
 const integrity=await verifyNumericalEvidence(evidence);
 return {schema_version:CONTEXT_SCHEMA,mode:asset==='BTC'?'MANUAL_BTC_INTEGRITY_DIAGNOSTIC':'MANUAL_ASSET_INTEGRITY_DIAGNOSTIC',analysis_timestamp:new Date(start).toISOString(),execution_duration_ms:now()-start,results:[evidence.analysis],integrity,auto_trade:false,portfolio_mutation:false,database_mutation:false,cron_mutation:false,production_activation:false,chart_annotations_allowed:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'};
}
