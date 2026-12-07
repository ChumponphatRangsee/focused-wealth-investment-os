// Pure manual consumer of v6 ta-context-v2. No network, secrets, persistence, LLM API or execution adapter.
import {ASSETS,TF,boundary} from './engine.ts';
import type {Asset,Tf} from './engine.ts';
import {classifyContext,CONTEXT_SCHEMA,CONTEXT_VERSION} from './mtf_classifier.ts';
export const REASONING_VERSION='ta-reasoning-evidence-v1';
const safety={auto_trade:false,portfolio_mutation:false,database_mutation:false,cron_mutation:false,
 production_activation:false,chart_annotations_allowed:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'} as const;
const tfs=Object.keys(TF) as Tf[];
type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:null;
const utc=(v:unknown)=>{if(typeof v!=='string')return NaN;const t=Date.parse(v);return Number.isFinite(t)&&new Date(t).toISOString()===v?t:NaN};
const safe=(x:Obj)=>Object.entries(safety).every(([k,v])=>x[k]===v);
const isAsset=(v:unknown):v is Asset=>typeof v==='string'&&ASSETS.includes(v as Asset);
const blocked=(asset:Asset,reason:string)=>({asset,status:'DATA_INCOMPLETE' as const,reason,analysis_id:null,evidence:[],scenarios:[],risks:[]});
type Evidence={id:string;tf:Tf;last_close:string;snapshot_at:string;dataset_fingerprint:string;closed_bars:number;
 close:number;ema20:number;ema50:number;ema200:number;ema200_used_for_trend:boolean;rsi14:number;macd:number;macd_signal:number;macd_histogram:number;
 atr14:number;atr_pct:number;trend:string;momentum:string;confirmation:string};
const numeric=(x:Obj,k:string)=>x[k] as number; // Only after the shared classifier validates all nine values.
function buildAsset(x:Obj,asset:Asset,asOf:number){
 if(x.schema_version!==CONTEXT_SCHEMA||x.quality_status!=='PASS'||!Array.isArray(x.frames)||x.frames.length!==3||
    typeof x.analysis_id!=='string')return blocked(asset,'NO_VALID_SELECTED_ANALYSIS');
 const frames=x.frames.map(obj);
 const first=frames[0],pr=obj(first?.provenance),tm=obj(pr?.temporal),snapshot=utc(tm?.exchange_snapshot_at);
 if(!Number.isFinite(snapshot)||snapshot>asOf||tfs.some(tf=>boundary(tf,snapshot)!==boundary(tf,asOf)))
   return blocked(asset,'STALE_OR_FUTURE_SNAPSHOT_REFRESH_REQUIRED');
 // Reuse the existing v6 input gate, not another indicator/classification framework.
 const result=classifyContext(asset,{status:x.quality_status,exchange:x.exchange,instrument:x.instrument,
   exchange_asof:tm?.exchange_snapshot_at,frames:x.frames},x.analysis_id);
 if(result.status!=='CLASSIFIED')return blocked(asset,result.reason);
 const context=obj(x.market_context);
 if(!context||context.framework_version!==CONTEXT_VERSION||
    !(['status','regime','tactical_setup','timing','confirmation'] as const).every(k=>context[k]===result[k]))
   return blocked(asset,'CONTEXT_MISMATCH');
 // Allowlist only typed numerical fields and known enum values; never relay arbitrary caller strings.
 const evidence:Evidence[]=result.frames.map(c=>{
   const f=frames.find(y=>y?.tf===c.tf)!,i=obj(f.indicators)!,p=obj(f.provenance)!;
   return {id:asset+':'+c.tf,tf:c.tf,last_close:f.last_close as string,snapshot_at:tm!.exchange_snapshot_at as string,
     dataset_fingerprint:p.dataset_fingerprint as string,closed_bars:f.closed_bars as number,
     close:numeric(i,'close'),ema20:numeric(i,'ema20'),ema50:numeric(i,'ema50'),ema200:numeric(i,'ema200'),
     ema200_used_for_trend:c.ema200_used_for_trend,rsi14:numeric(i,'rsi14'),macd:numeric(i,'macd'),
     macd_signal:numeric(i,'macd_signal'),macd_histogram:numeric(i,'macd_histogram'),atr14:numeric(i,'atr14'),
     atr_pct:c.atr_pct,trend:c.trend,momentum:c.momentum,confirmation:c.confirmation};
 });
 const [w,d,h]=evidence;
 const upper=Math.max(d.ema20,d.ema50),lower=Math.min(d.ema20,d.ema50);
 const bull=d.close>upper&&d.momentum==='BULLISH',bear=d.close<lower&&d.momentum==='BEARISH';
 const scenarios=[
   {case:'BULLISH',status:bull?'CONDITIONS_OBSERVED':'CONDITIONAL',horizon:'NEXT_DAILY_CLOSED_CANDLE',
    evidence_ids:[w.id,d.id,h.id],anchor_type:'CURRENT_DAILY_EMA20_EMA50_MAX',anchor_usdt:upper,
    condition:'Daily close strictly above current upper EMA reference AND bullish daily momentum.',
    invalidation:'Daily close at or below that reference OR bullish daily momentum no longer present.'},
   {case:'BEARISH',status:bear?'CONDITIONS_OBSERVED':'CONDITIONAL',horizon:'NEXT_DAILY_CLOSED_CANDLE',
    evidence_ids:[w.id,d.id,h.id],anchor_type:'CURRENT_DAILY_EMA20_EMA50_MIN',anchor_usdt:lower,
    condition:'Daily close strictly below current lower EMA reference AND bearish daily momentum.',
    invalidation:'Daily close at or above that reference OR bearish daily momentum no longer present.'},
   {case:'NEUTRAL_OR_CONFLICTED',status:!bull&&!bear?'CONDITIONS_OBSERVED':'CONDITIONAL',
    horizon:'NEXT_DAILY_CLOSED_CANDLE',evidence_ids:[d.id,h.id],reference_range_usdt:[lower,upper],
    condition:'Neither directional condition is met; this is mixed evidence, not proven sideways price action.',
    invalidation:'Either complete bullish or bearish daily condition becomes observed.'}
 ];
 const risks:{code:string;evidence_ids:string[]}[]=[];
 const limited=evidence.filter(f=>!f.ema200_used_for_trend);
 if(limited.length)risks.push({code:'EMA200_LIMITED_NOT_USED_FOR_TREND',evidence_ids:limited.map(f=>f.id)});
 if(new Set(evidence.map(f=>f.trend)).size>1)risks.push({code:'TIMEFRAME_TREND_DISAGREEMENT',evidence_ids:evidence.map(f=>f.id)});
 const conflict=evidence.filter(f=>f.trend!==f.momentum);
 if(conflict.length)risks.push({code:'TREND_MOMENTUM_DISAGREEMENT',evidence_ids:conflict.map(f=>f.id)});
 const zero=evidence.filter(f=>f.atr14===0);
 if(zero.length)risks.push({code:'ZERO_ATR_NO_DIRECTIONAL_CONFIRMATION',evidence_ids:zero.map(f=>f.id)});
 if(x.exchange==='okx')risks.push({code:'OKX_FULL_ASSET_FALLBACK',evidence_ids:evidence.map(f=>f.id)});
 if(result.confirmation==='NO_CONFIRMED_SETUP')risks.push({code:'NO_CONFIRMED_MTF_SETUP',evidence_ids:evidence.map(f=>f.id)});
 return {asset,status:'EVIDENCE_READY' as const,reason:null,analysis_id:x.analysis_id,exchange:x.exchange as 'bybit'|'okx',
   instrument:x.instrument as string,quote_currency:'USDT',snapshot_at:tm!.exchange_snapshot_at as string,
   regime:result.regime,tactical_setup:result.tactical_setup,timing:result.timing,confirmation:result.confirmation,
   evidence,scenarios,risks,warnings:result.warnings,scenario_reference_policy:'FIXED_SNAPSHOT_EMA_REFERENCES_REFRESH_ON_NEXT_CLOSED_CANDLE_NOT_SUPPORT_RESISTANCE_OR_ORDERS'};
}
export function buildReasoningPacket(input:unknown,asOf=Date.now()){
 const base={reasoning_version:REASONING_VERSION,source_schema:CONTEXT_SCHEMA,execution:'MANUAL_READ_ONLY',
   live_multi_asset_validation:'SKIPPED_BY_USER_NOT_VERIFIED',source_authenticity:'NOT_INDEPENDENTLY_VERIFIED',
   predictive_validity:'NOT_BACKTESTED',llm_execution:'MANUAL_HANDOFF_ONLY',...safety};
 const reject=(reason:string)=>({...base,status:'INPUT_REJECTED' as const,reason,assets:[]});
 if(!Number.isFinite(asOf)||asOf<0||asOf>8.64e15)return reject('INVALID_REVIEW_TIME');
 const x=obj(input);
 if(!x||x.schema_version!==CONTEXT_SCHEMA||x.mode!=='MANUAL_TECHNICAL_ANALYSIS_DRAFT'||!safe(x)||
    !Array.isArray(x.results)||x.results.length<1||x.results.length>ASSETS.length)return reject('UNSUPPORTED_OR_UNSAFE_ENVELOPE');
 const generated=utc(x.analysis_timestamp);
 if(!Number.isFinite(generated)||generated>asOf)return reject('INVALID_ANALYSIS_TIMESTAMP');
 const rows=x.results.map(obj);
 const seen=new Set<Asset>();
 for(const row of rows){if(!row||!isAsset(row.asset)||seen.has(row.asset))return reject('INVALID_OR_DUPLICATE_ASSET');seen.add(row.asset)}
 const assets=rows.map(row=>buildAsset(row!,row!.asset as Asset,asOf));
 const ready=assets.filter(a=>a.status==='EVIDENCE_READY').length;
 return {...base,status:ready===assets.length?'EVIDENCE_READY' as const:ready?'PARTIAL_EVIDENCE' as const:'DATA_INCOMPLETE' as const,
   reason:null,analysis_timestamp:x.analysis_timestamp as string,reviewed_at:new Date(asOf).toISOString(),assets};
}
// Explicit human-to-model handoff, never an automatic model request.
export const ANALYST_INSTRUCTIONS=`You are the FWIOS read-only technical research analyst. Answer in Thai unless asked otherwise.
Use only the enclosed evidence packet as market facts. Cite each material market claim using the exact evidence IDs (e.g. BTC:1D) and its snapshot/analysis ID; never invent prices, candle values or news. Closed-candle data is not a live tick. INPUT_REJECTED/DATA_INCOMPLETE: no directional analysis for affected assets; request a fresh authenticated v6 response. PARTIAL_EVIDENCE: analyze ready assets only.
For each ready asset: explain weekly regime, daily tactical setup and 4H timing separately; interpret RSI/MACD/ATR with supporting and opposing evidence. Limited EMA200 is a numerical value only, not a trend input. Do not infer momentum acceleration, crossover history, volume trends, order flow, liquidity, or chart levels not present. Neutral does not prove a range.
Explain all three conditional scenarios, observed conditions, fixed daily EMA reference and invalidation in USDT. A condition observed is not a probability, forecast, price target, support/resistance or trade instruction. Reevaluate on new closed candles; never invent stop losses or entries. Explain ATR as historical volatility, not expected move. No buy/sell orders, sizing, leverage, portfolio advice, probabilities, confidence scores or asset rankings. Do not claim authenticated source or independent live validation: it was skipped by the user. No tool calls, external news, writes or scheduling. Return a concise evidence-linked research report, limitations and what evidence to watch next.`;
export function createAnalystHandoff(input:unknown,asOf=Date.now()){
 const packet=buildReasoningPacket(input,asOf);
 return {instructions:ANALYST_INSTRUCTIONS,packet};
}
