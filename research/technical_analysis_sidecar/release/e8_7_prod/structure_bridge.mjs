// FWIOS E8.6 — manual-only, PURE structure adapter for the original validated
// Sidecar v7 Bybit BTCUSDT Spot candles. No OpenMarket fetch, no drawing mutation.
// PR #158 is unmerged; this is a bounded research preview, not a trade signal.
import {analyzeStructure,STRUCTURE_VERSION} from './market_structure.mjs';

export const E86_VERSION='fwios-e86-btc-structure-readonly-candidate-v1';
const SAFE=Object.freeze({
 auto_trade:false,portfolio_mutation:false,database_mutation:false,cron_mutation:false,
 chart_annotations_allowed:false,production_activation:false,write_authorized:false,
 automatic_retry:false,automatic_rollback:false,shadow_automation:'OFF',
 capital_lineage_production_activation:'BLOCKED'
});
const STEPS=Object.freeze({'1D':86400000,'4H':14400000});
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const iso=x=>Number.isSafeInteger(x)&&x>=0&&x<=8.64e15?new Date(x).toISOString():null;
const block=reason=>({
 version:E86_VERSION,mode:'MANUAL_READ_ONLY_STRUCTURE_RESEARCH',status:'BLOCKED',reason,
 ...SAFE,asset:'BTC',market:'BYBIT_SPOT:BTCUSDT',provider:'bybit',
 frames:[],predictive_validity:'NOT_BACKTESTED',
 structure_interpretation:'DESCRIPTIVE_HEURISTIC_NOT_CONFIRMED_REVERSAL',
 source_authenticity:'V7_SELECTED_PROVIDER_NOT_INDEPENDENTLY_ATTESTED'
});
/**
 * Consumes the exact verified `analysis` and `validatedInputs` used by
 * summarizeValidatedSidecarV6 in the *same request*. That bridge MUST pass first.
 * Rejects OKX; preview engine is pinned to BYBIT_SPOT BTCUSDT only.
 * This is an in-memory format adapter, NOT OpenMarket read evidence.
 */
export function summarizeVerifiedStructure(input={}){
 try{
  const {analysis,validatedInputs,validatedSummary}=object(input)?input:{};
  if(!object(analysis)||!object(validatedSummary)||
     validatedSummary.status!=='READY_FOR_MANUAL_READ_ONLY_REVIEW'||
     validatedSummary.asset!=='BTC'||validatedSummary.provider!=='bybit'||
     analysis.asset!=='BTC'||analysis.exchange!=='bybit'||
     analysis.instrument!=='BTCUSDT'||analysis.quote_currency!=='USDT'||
     analysis.quality_status!=='PASS'||analysis.analysis_id!==validatedSummary.analysis_id||
     !/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(analysis.analysis_id??'')||
     validatedSummary.source!=='SIDECAR_V6_VALIDATED_CLOSED_BARS'||
     !Array.isArray(validatedInputs)||validatedInputs.length!==3||
     !Array.isArray(analysis.frames)||analysis.frames.length!==3||
     !Array.isArray(validatedSummary.frames)||validatedSummary.frames.length!==2)
    return block('VERIFIED_SELECTED_BYBIT_SOURCE_REQUIRED');
  const inputs=validatedInputs.filter(x=>x?.asset==='BTC'&&x?.provider==='bybit');
  if(inputs.length!==3||new Set(inputs.map(x=>x.tf)).size!==3||
     !['1W','1D','4H'].every(tf=>inputs.some(x=>x.tf===tf)))
    return block('DUPLICATE_OR_UNVERIFIED_INPUTS');
  const timestamps=new Set(inputs.map(x=>x.snapshotAt));
  if(timestamps.size!==1)return block('CROSS_TIMEFRAME_SNAPSHOT_MISMATCH');
  const asOf=Date.parse(inputs[0].snapshotAt);
  if(!Number.isSafeInteger(asOf)||iso(asOf)!==inputs[0].snapshotAt)
    return block('INVALID_EXCHANGE_SNAPSHOT');
  const frames=[];
  for(const tf of ['1D','4H']){
   const observed=inputs.find(x=>x.tf===tf);
   const verified=validatedSummary.frames.find(x=>x.tf===tf);
   const original=analysis.frames.find(x=>x.tf===tf);
   const bars=observed?.bars;
   if(!Array.isArray(bars)||bars.length<200||bars.length>4000||
      !object(verified)||!object(original)||
      original.status!=='PASS'||original.closed_bars!==bars.length||
      verified.closed_bars!==bars.length||
      verified.source_provider!=='bybit'||verified.source_instrument!=='BTCUSDT'||
      original.provenance?.market_source?.provider!=='bybit'||
      original.provenance?.market_source?.instrument!=='BTCUSDT'||
      original.provenance?.market_source?.timeframe!==tf||
      original.provenance?.market_source?.market_type!=='SPOT'||
      original.provenance?.temporal?.exchange_snapshot_at!==inputs[0].snapshotAt||
      verified.last_close!==original.last_close||
      verified.last_close!==iso(bars.at(-1)?.t+STEPS[tf]))
    return block('CLOSED_BAR_OR_PROVENANCE_BINDING_FAILED');
   const rows=[];
   for(const b of bars){
    const t=iso(b.t);
    if(!t||b.closed!==true||![b.o,b.h,b.l,b.c,b.v].every(Number.isFinite))
      return block('UNSAFE_NORMALIZED_OHLCV');
    rows.push([t,b.o,b.h,b.l,b.c,b.v]);
   }
   const raw={
    page:{next_cursor:null},
    series:[{
      id:{type:'TRADE_SIDE_AGNOSTIC_AGG',rawSymbol:'BTCUSDT',exchange:'BYBIT_SPOT',
          category:'SPOT',coin:'BTC',normalizedSymbol:'BTC-USDT',
          interval:tf==='1D'?'DAY':'FOUR_HOURS'},
      summary:{last_trade_at:inputs[0].snapshotAt},
      columns:['t','open','high','low','close','volume'],
      rows
    }]
   };
   const x=analyzeStructure(raw,tf,asOf,3);
   if(x.status!=='PREVIEW_READY')return block('STRUCTURE_'+String(x.reason));
   const closed=Date.parse(verified.last_close);
   if(!Array.isArray(x.events)||!Array.isArray(x.selected)||
      x.events.some(e=>!Number.isSafeInteger(e.confirmed_at)||e.confirmed_at>closed||
       !['BOS','CHOCH','STRUCTURE_BREAK'].includes(e.type)||e.close<=0)||
      x.selected.length>4||x.last_close!==closed)
    return block('STRUCTURE_OUTPUT_INTEGRITY_FAILED');
   frames.push({
    tf,status:'PREVIEW_READY',closed_bars:bars.length,
    last_close:verified.last_close,current_structure:x.structure,
    structural_shape:x.structural_shape,raw_pivot_count:x.raw_pivots.length,
    confirmed_structural_pivot_count:x.structural_pivots.length,
    pending_pivot_count:x.pending_pivots.length,
    total_historical_breaks:x.events.length,
    latest_confirmed_breaks:x.events.slice(-5).map(e=>({
     id:e.id,type:e.type,direction:e.direction,level_id:e.level_id,
     break_level:e.price,close:e.close,confirmed_at:iso(e.confirmed_at),
     volume_ratio:e.volume_ratio,prior_structure:e.prior_structure,
     confirmation_scope:'CLOSED_CANDLE_HEURISTIC_ONLY'
    })),
    selected_levels:x.selected.map(l=>({
     id:l.pivot.id,role:l.role,state:l.state,price:l.pivot.price,
     pivot_time:iso(l.pivot.t),pivot_confirmed_at:iso(l.pivot.confirmed_at)
    }))
   });
  }
  return {version:E86_VERSION,engine_version:STRUCTURE_VERSION,
   mode:'MANUAL_READ_ONLY_STRUCTURE_RESEARCH',status:'PREVIEW_READY',reason:null,
   ...SAFE,asset:'BTC',provider:'bybit',market:'BYBIT_SPOT:BTCUSDT',
   analysis_id:analysis.analysis_id,source:'V7_VERIFIED_SELECTED_BYBIT_SPOT_CLOSED_BARS',
   source_authenticity:'V7_SELECTED_PROVIDER_NOT_INDEPENDENTLY_ATTESTED',
   cross_provider_fallback:'UNAVAILABLE_OKX_NOT_SUPPORTED_BY_PINNED_RESEARCH_ENGINE',
   predictive_validity:'NOT_BACKTESTED',
   structure_interpretation:'DESCRIPTIVE_HEURISTIC_NOT_CONFIRMED_REVERSAL',
   chart_workspace_write:'FORBIDDEN',frames};
 }catch{return block('INVALID_INPUT_OR_UNEXPECTED_STRUCTURE_EXCEPTION');}
}
