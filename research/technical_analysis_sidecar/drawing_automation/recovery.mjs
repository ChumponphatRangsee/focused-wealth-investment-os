// FWIOS E8.14 — READ-ONLY, fail-closed UNKNOWN drawing outcome adjudication.
// No retry, no chart mutation, no journal mutation, no trading, no network adapters.
// Injected ports are contracts and do NOT prove durable DB or Cloud OAuth availability.
import {WORKSPACE} from './plan.mjs';

export const RECOVERY_VERSION='fwios-e814-drawing-unknown-outcome-readonly-v1';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const answer=(status,reason,extra={})=>Object.freeze({
 version:RECOVERY_VERSION,status,reason,workspace_id:WORKSPACE,
 automatic_retry:false,automatic_rollback:false,chart_mutation:false,
 journal_mutation:false,can_dispatch_add:false,auto_trade:false,
 portfolio_mutation:false,shadow_automation:'OFF',
 capital_lineage_production_activation:'BLOCKED',...extra
});
const block=reason=>answer('BLOCKED',reason);
// Explicit record validation: do not trust a deserialized journal entry to authorize write.
function validate(r,key){
 if(!obj(r)||r.key!==key||r.workspaceId!==WORKSPACE||
   r.status!=='UNKNOWN'||r.kind!=='BOS_CHOCH_ADD_ONLY'||
   !/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(?:4H|1D):[HL]:[0-9]{13}:BREAK$/.test(key)||
   ![0,1].includes(r.chartIndex)||r.tool!=='HorizontalLine'||
   typeof r.text!=='string'||!/^FWIOS (BOS|CHOCH) (4H|1D) (4H|1D):[HL]:[0-9]{13}:BREAK$/.test(r.text)||
   !Array.isArray(r.anchors)||r.anchors.length!==1||
   !Number.isSafeInteger(r.anchors[0]?.time)||!Number.isFinite(r.anchors[0]?.price)||r.anchors[0].price<=0||
   typeof r.agentId!=='string'||r.agentId.length<8||
   !Number.isSafeInteger(r.expectedWorkspaceVersion)||r.expectedWorkspaceVersion<1||
   !Number.isSafeInteger(r.leaseUntilMs))return false;
 const [, , ,tf,ev]=key.split('|');
 if((tf==='4H'?0:1)!==r.chartIndex||
   r.text!=='FWIOS '+(r.type??'')+' '+tf+' '+ev||
   !['BOS','CHOCH'].includes(r.type)||
   Number(ev.split(':')[2])!==r.anchors[0].time)return false;
 return true;
}
/**
 * Assess an UNKNOWN post-ADD event using durable journal READ and two live chart READS.
 * The result is ADVISORY ONLY: even one uniquely matching drawing needs a
 * separately authorized fenced human reconciliation of the durable journal.
 * A missing drawing is never permission to resend an ADD (timeouts are ambiguous).
 */
export async function inspectUnknownDrawing({key,journal,chart}={}){
 if(typeof key!=='string'||key.length>170||
    !/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(?:4H|1D):[HL]:[0-9]{13}:BREAK$/.test(key))
   return block('INVALID_IDEMPOTENCY_KEY');
 if(journal?.kind!=='PRODUCTION_DURABLE_DRAWING_JOURNAL_READER'||
   journal?.durable!==true||typeof journal.readUnknown!=='function')
   return block('DURABLE_JOURNAL_READER_NOT_VERIFIED');
 if(chart?.workspaceId!==WORKSPACE||typeof chart.show!=='function'||
   typeof chart.list!=='function')return block('CHART_READ_ADAPTER_MISSING');
 let record;
 try{record=await journal.readUnknown({key,workspaceId:WORKSPACE});}
 catch{return block('JOURNAL_READ_UNAVAILABLE_NO_RETRY');}
 if(!validate(record,key))return block('UNKNOWN_RECORD_INVALID_OR_NOT_QUARANTINED');
 let w,inventory;
 try{[w,inventory]=await Promise.all([chart.show(WORKSPACE),chart.list(WORKSPACE)]);}
 catch{return answer('QUARANTINED_UNRESOLVED','CHART_READ_UNAVAILABLE_NO_RETRY',{idempotency_key:key});}
 if(w?.workspaceId!==WORKSPACE||!Number.isSafeInteger(w.version)||
   w.version<record.expectedWorkspaceVersion||!Array.isArray(w.drawings)||
   inventory?.workspaceId!==WORKSPACE||!Array.isArray(inventory.marks)||
   w.drawings.length!==inventory.marks.length||
   new Set(inventory.marks.map(m=>m.drawingId)).size!==inventory.marks.length||
   !w.drawings.every(d=>inventory.marks.some(m=>m.drawingId===d.drawingId&&
      m.chartIndex===d.chartIndex&&m.tool===d.tool)))
   return answer('STOP_FOR_REVIEW','INCONSISTENT_WORKSPACE_OR_DRAWING_MEMBERSHIP',{idempotency_key:key});
 const matches=inventory.marks.filter(m=>m.text===record.text);
 if(matches.length===0)return answer('QUARANTINED_UNRESOLVED',
   'NO_MATCHING_DRAWING_OBSERVED_OUTCOME_STILL_UNKNOWN_NO_RETRY',
   {idempotency_key:key,workspace_version:w.version});
 if(matches.length!==1)return answer('STOP_FOR_REVIEW','MULTIPLE_LABEL_MATCHES_POSSIBLE_DUPLICATE',
   {idempotency_key:key,matching_count:matches.length});
 const x=matches[0],a=x.anchors?.[0],want=record.anchors[0];
 if(x.tool!=='HorizontalLine'||x.chartIndex!==record.chartIndex||
    x.anchors?.length!==1||a?.time!==want.time||a?.price!==want.price||
    x.authorId!==record.agentId||!['self','peer'].includes(x.authorKind)||
    typeof x.drawingId!=='string'||x.drawingId.length<8)
   return answer('STOP_FOR_REVIEW','LABEL_MATCH_BUT_ANCHOR_OR_AUTHOR_CONFLICT',
     {idempotency_key:key});
 // The exact matching mark was observed, but we cannot assert a durable commit.
 // No markCommitted here. A human must approve a fenced reconciliation separately.
 return answer('MATCH_FOUND_REVIEW_REQUIRED',
   'EXACT_DRAWING_FOUND_DURABLE_COMMIT_NOT_VERIFIED',
   {idempotency_key:key,drawing_id:x.drawingId,workspace_version:w.version});
}
