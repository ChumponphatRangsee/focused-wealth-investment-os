// FWIOS E8.1: isolated, manual read-only research bridge for deployed Sidecar v6.
// Requires original, already validated in-memory bars + the matched analyzeAsset
// response; never fetches, persists, trades, draws, alters endpoint or schedules.
export const BRIDGE_VERSION = 'fwios-e81-sidecar-v6-bridge-v1';
const SOURCE_VERSION='ta-ohlcv-json-f64-v1';
const ANALYSIS_VERSION='ta-analysis-sha256-v1';
const INDICATOR_VERSION='sma-seeded-ema-wilder-rsi-macd-atr-0.2';
const CONFIG_VERSION='ta-config-v1';
const TF=Object.freeze({'1W':604_800_000,'1D':86_400_000,'4H':14_400_000});
const SAFETY=Object.freeze({auto_trade:false,portfolio_mutation:false,
  chart_annotations_allowed:false,production_activation:false,write_authorized:false,
  automatic_retry:false,automatic_rollback:false,shadow_automation:'OFF',
  capital_lineage_production_activation:'BLOCKED'});
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const num=x=>typeof x==='number'&&Number.isFinite(x);
const goodTime=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&
  Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
const result=(status,reason,more={})=>({version:BRIDGE_VERSION,mode:'MANUAL_READ_ONLY_CANDIDATE',status,reason,...SAFETY,...more});
const fail=reason=>result('BLOCKED',reason);
const closeEnough=(a,b)=>num(a)&&num(b)&&Math.abs(a-b)<=1e-11*Math.max(1,Math.abs(a),Math.abs(b));
async function sha256(text){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');}
function atr14(bars){let seed=0,value=0,lastClose=null;
 for(let i=0;i<bars.length;i++){const b=bars[i],tr=lastClose===null?b.h-b.l:Math.max(b.h-b.l,Math.abs(b.h-lastClose),Math.abs(b.l-lastClose));
 if(i<14){seed+=tr;if(i===13)value=seed/14;}else value=(value*13+tr)/14;
 lastClose=b.c;
 }return value;
}
function checkBars(input,tf,asOf){
 if(!object(input)||!Array.isArray(input.bars)||input.bars.length<200||input.bars.length>4000||
 input.tf!==tf||!goodTime(input.snapshotAt)||input.snapshotAt!==asOf)return null;
 const ms=Date.parse(asOf),step=TF[tf],anchor=tf==='1W'?345_600_000:0;
 if((ms-anchor)<0)return null;
 let prev=-1;
 const bars=[];
 for(const b of input.bars){if(!object(b)||!Number.isSafeInteger(b.t)||b.t<0||
 (b.t-anchor)%step!==0||(prev!==-1&&b.t-prev!==step)||b.closed!==true||b.t+step>ms||
 ![b.o,b.h,b.l,b.c,b.v].every(num)||Math.min(b.o,b.h,b.l,b.c)<=0||b.v<0||
 b.h<Math.max(b.o,b.c,b.l)||b.l>Math.min(b.o,b.c))return null;
 bars.push({t:b.t,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v});prev=b.t;
 }
 const bound=Math.floor((ms-anchor)/step)*step+anchor;
 if(!bars.length||bars.at(-1).t!==bound-step)return null;
 return bars;
}
const config=[CONFIG_VERSION,[20,50,200],14,[12,26,9],14,'SMA','2/(n+1)','Wilder','Wilder',
  'high_minus_low',50,'IEEE-754 binary64 unrounded',200,600,'descriptive-mtf-draft-0.1'];
/**
 * @param {{analysis:any,validatedInputs:any[]}} input
 * Integrate ONLY at a trusted manual path after the existing v6 handler's auth
 * and Client.collect validation. Not an independently authenticated API or live endpoint.
 */
export async function summarizeValidatedSidecarV6(input){
 try{
 const analysis=input?.analysis, observed=input?.validatedInputs;
 if(!object(analysis)||!Array.isArray(observed)||analysis.schema_version!=='ta-context-v2'||
 analysis.asset!=='BTC'||analysis.quote_currency!=='USDT'||analysis.quality_status!=='PASS'||
 !['bybit','okx'].includes(analysis.exchange)||analysis.instrument!==(analysis.exchange==='bybit'?'BTCUSDT':'BTC-USDT')||
 !/^ta-analysis-sha256-v1:[a-f0-9]{64}$/.test(analysis.analysis_id)||
 !object(analysis.provider_provenance)||analysis.provider_provenance.market!=='SPOT'||
 analysis.provider_provenance.source!=='PUBLIC_REST_CANDLES'||
 analysis.provider_provenance.selected_provider!==analysis.exchange||
 analysis.provider_provenance.same_exchange_across_timeframes!==true||
 !Array.isArray(analysis.frames)||analysis.frames.length!==3||
 new Set(analysis.frames.map(x=>x?.tf)).size!==3||
 !['1W','1D','4H'].every(tf=>analysis.frames.some(f=>f.tf===tf)))return fail('UNBOUND_V6_ANALYSIS');
 // The observer may have inputs from a failed provider attempt. Never mix them.
 const selected=observed.filter(x=>x?.provider===analysis.exchange&&x?.asset==='BTC');
 if(selected.length!==3||new Set(selected.map(x=>x.tf)).size!==3)return fail('MISSING_OR_DUPLICATE_SELECTED_INPUTS');
 const bound=[];const contexts=[];
 for(const tf of ['1W','1D','4H']){
   const frame=analysis.frames.find(f=>f.tf===tf),obs=selected.find(x=>x.tf===tf);
   if(!object(frame)||frame.status!=='PASS'||!Array.isArray(frame.reasons)||frame.reasons.length!==0||
      !object(frame.provenance)||!object(frame.provenance.market_source)||!object(frame.provenance.temporal)||
      frame.provenance.market_source.provider!==analysis.exchange||
      frame.provenance.market_source.instrument!==analysis.instrument||
      frame.provenance.market_source.base_currency!=='BTC'||
      frame.provenance.market_source.quote_currency!=='USDT'||
      frame.provenance.market_source.market_type!=='SPOT'||
      frame.provenance.market_source.timeframe!==tf||
      frame.provenance.minimum_history_met!==true||
      frame.provenance.serialization_version!==SOURCE_VERSION||
      frame.provenance.indicator_engine_version!==INDICATOR_VERSION||
      frame.provenance.indicator_config_version!==CONFIG_VERSION||
      frame.provenance.temporal.freshness_status!=='LATEST_CLOSED_PRESENT'||
      frame.provenance.temporal.exchange_snapshot_at!==obs?.snapshotAt||
      !goodTime(obs.snapshotAt)||!/^([a-f0-9]{64})$/.test(frame.provenance.dataset_fingerprint))return fail('V6_PROVENANCE_MISMATCH');
   const bars=checkBars(obs,tf,obs.snapshotAt);
   if(!bars||bars.length!==frame.closed_bars||!goodTime(frame.last_close)||
      frame.last_close!==new Date(bars.at(-1).t+TF[tf]).toISOString()||
      frame.first_open!==new Date(bars[0].t).toISOString())return fail('V6_CLOSED_BARS_MISMATCH');
   const dataset=await sha256(JSON.stringify([SOURCE_VERSION,analysis.exchange,analysis.instrument,'BTC','USDT','SPOT',tf,
      bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v])]));
   if(dataset!==frame.provenance.dataset_fingerprint)return fail('DATASET_FINGERPRINT_MISMATCH');
   const atr=atr14(bars);
   if(!object(frame.indicators)||!closeEnough(frame.indicators.atr14,atr)||
      !closeEnough(frame.indicators.close,bars.at(-1).c))return fail('NUMERICAL_PARITY_MISMATCH');
   bound.push([tf,dataset]);
   if(tf!=='1W'){
     const prev20=bars.slice(-21,-1).reduce((sum,b)=>sum+b.v,0)/20;
     const ratio=prev20>0?bars.at(-1).v/prev20:null;
     contexts.push({tf,closed_bars:bars.length,source_provider:analysis.exchange,
       source_instrument:analysis.instrument,last_close:frame.last_close,
       last_price:bars.at(-1).c,atr14:atr,atr_pct:atr/bars.at(-1).c*100,
       latest_closed_volume:bars.at(-1).v,previous_20_closed_volume_mean:prev20,
       volume_ratio:Number.isFinite(ratio)?ratio:null,volume_status:prev20>0?'AVAILABLE':'ZERO_DENOMINATOR',
       indicator_200_bar_gate_met:true,structure:{status:'UNAVAILABLE',reason:'NO_MERGED_V6_NATIVE_BOS_CHOCH_ENGINE',
       bos:null,choch:null,confirmation:false}});
   }
 }
 const expected=ANALYSIS_VERSION+':'+await sha256(JSON.stringify([ANALYSIS_VERSION,SOURCE_VERSION,
   analysis.exchange,analysis.instrument,'BTC','USDT','SPOT',bound,INDICATOR_VERSION,config]));
 if(expected!==analysis.analysis_id)return fail('ANALYSIS_ID_MISMATCH');
 return result('READY_FOR_MANUAL_READ_ONLY_REVIEW',null,{asset:'BTC',provider:analysis.exchange,
  analysis_id:analysis.analysis_id,source:'SIDECAR_V6_VALIDATED_CLOSED_BARS',
  provenance:'V6_FINGERPRINT_RECOMPUTED_IN_MEMORY',request_authentication:'REQUIRES_EXISTING_V6_AUTH_BOUNDARY',
  provider_authenticity:'AS_REPORTED_BY_V6_COLLECTOR_NOT_INDEPENDENTLY_ATTESTED',
  structure_deployment:'BLOCKED_UNMERGED_ENGINE',backtest_status:'SKIPPED_BY_USER',
  frames:contexts});
 }catch{return fail('UNEXPECTED_INPUT_OR_HASH_FAILURE');}
}
