// Single descriptive research classifier, derived from adaptive v0.4; not a predictive model.
import {TF,MIN,TARGET,boundary,iso,instrument,INDICATOR_VERSION,INDICATOR_CONFIG} from './engine.ts';
import type {Asset,Tf} from './engine.ts';
export const CONTEXT_VERSION='mtf-context-v1' as const;
export const CONTEXT_SCHEMA='ta-context-v2' as const;
const RSI_BULL=55,RSI_BEAR=45;
type Direction='BULLISH'|'BEARISH'|'NEUTRAL';
type FrameContext={tf:Tf;trend:Direction;momentum:Direction;confirmation:Direction;
 trend_basis:'CLOSE_EMA20_EMA50'|'CLOSE_EMA20_EMA50_EMA200';ema200_used_for_trend:boolean;
 indicator_availability:'AVAILABLE';ema200_quality:'LIMITED'|'TARGET_MET';atr_pct:number;ema_spread_atr:number|null};
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Obj:null;
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const tfs=Object.keys(TF) as Tf[];
const hex64=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function frameContext(tf:Tf,raw:unknown,limited:boolean):FrameContext|null{
 const x=obj(raw);if(!x)return null;
 const {close,ema20,ema50,ema200,rsi14,macd,macd_signal,macd_histogram,atr14}=x;
 if(!num(close)||!num(ema20)||!num(ema50)||!num(ema200)||!num(rsi14)||
    !num(macd)||!num(macd_signal)||!num(macd_histogram)||!num(atr14))return null;
 if(Math.min(close,ema20,ema50,ema200)<=0||rsi14<0||rsi14>100||atr14<0||macd-macd_signal!==macd_histogram)return null;
 const trend:Direction=close>ema20&&ema20>ema50&&(limited||ema50>ema200)?'BULLISH':
   close<ema20&&ema20<ema50&&(limited||ema50<ema200)?'BEARISH':'NEUTRAL';
 const momentum:Direction=rsi14>=RSI_BULL&&macd>0&&macd_histogram>0?'BULLISH':
   rsi14<=RSI_BEAR&&macd<0&&macd_histogram<0?'BEARISH':'NEUTRAL';
 const spread=atr14===0||limited?null:Math.abs(ema20-ema200)/atr14;
 const atrPct=atr14/close*100;
 if((spread!==null&&!Number.isFinite(spread))||!Number.isFinite(atrPct))return null;
 return {tf,trend,momentum,confirmation:!limited&&atr14>0&&trend===momentum?trend:'NEUTRAL',
   trend_basis:limited?'CLOSE_EMA20_EMA50':'CLOSE_EMA20_EMA50_EMA200',ema200_used_for_trend:!limited,
   indicator_availability:'AVAILABLE',ema200_quality:limited?'LIMITED':'TARGET_MET',atr_pct:atrPct,ema_spread_atr:spread};
}
// One selected-result boundary; no duplicate classifier, input re-hash, or numerical reference on standard path.
// All inputs must be valid; limited history is not a data defect.
export function classifyContext(asset:Asset,selectedInput:unknown,analysisId:string|null){
 const base={framework_version:CONTEXT_VERSION};
 const blocked=(reason:string)=>({...base,status:'DATA_INCOMPLETE' as const,regime:null,tactical_setup:null,timing:null,
   confirmation:null,reason,frames:[] as FrameContext[],warnings:[] as string[]});
 const selected=obj(selectedInput);
 if(!selected||selected.status!=='PASS'||!analysisId||!/^ta-analysis-sha256-v1:[a-f0-9]{64}$/.test(analysisId))
   return blocked('MANDATORY_DATA_GATE_FAILED');
 const p=selected.exchange;
 if((p!=='bybit'&&p!=='okx')||selected.instrument!==instrument(p,asset)||
    typeof selected.exchange_asof!=='string'||!Array.isArray(selected.frames)||selected.frames.length!==3)
   return blocked('INVALID_SELECTED_IDENTITY_OR_TIMEFRAMES');
 const snapshot=Date.parse(selected.exchange_asof);
 if(!Number.isFinite(snapshot)||snapshot<0)return blocked('INVALID_SNAPSHOT');
 const frames:FrameContext[]=[],warnings:string[]=[];
 for(const tf of tfs){
   const matches=selected.frames.map(obj).filter(x=>x?.tf===tf),f=matches[0];
   if(matches.length!==1||!f||f.status!=='PASS'||!Array.isArray(f.reasons)||f.reasons.length!==0)
     return blocked('MISSING_DUPLICATE_OR_INVALID_TIMEFRAME');
   if(!num(f.closed_bars)||!Number.isSafeInteger(f.closed_bars)||f.closed_bars>4000||f.closed_bars<MIN)
     return blocked('MINIMUM_OR_INVALID_HISTORY');
   const limited=f.closed_bars<TARGET;
   const prov=obj(f.provenance),source=obj(prov?.market_source),temporal=obj(prov?.temporal);
   const end=boundary(tf,snapshot),step=TF[tf][0];
   if(!prov||!source||!temporal||source.provider!==p||source.instrument!==selected.instrument||
      source.base_currency!==asset||source.quote_currency!=='USDT'||source.market_type!=='SPOT'||source.timeframe!==tf||
      !hex64(prov.dataset_fingerprint)||prov.minimum_history_met!==true||
      prov.indicator_engine_version!==INDICATOR_VERSION||prov.indicator_config_version!==INDICATOR_CONFIG.version||
      temporal.exchange_snapshot_at!==selected.exchange_asof||temporal.freshness_status!=='LATEST_CLOSED_PRESENT'||
      temporal.timeframe_duration_ms!==step||temporal.last_open!==iso(end-step)||f.last_close!==iso(end)||
      f.first_open!==iso(end-f.closed_bars*step))
     return blocked('INVALID_PROVENANCE_OR_CLOSED_WINDOW');
   const output=frameContext(tf,f.indicators,limited);
   if(!output)return blocked('INVALID_INDICATOR_INPUT');
   if(limited){
     warnings.push(tf+':EMA200_WARMUP_LIMITED');
     warnings.push(tf+(f.history_exhausted===true?':HISTORY_EXHAUSTED':':HISTORY_TARGET_NOT_MET'));
   }
   frames.push(output);
 }
 const [w,d,h]=frames;
 // Weekly describes regime; daily describes tactical setup; 4H adds timing, not a veto.
 const tactical_setup=w.trend==='BEARISH'&&d.trend==='BULLISH'?'POTENTIAL_RECOVERY':
   w.trend==='BULLISH'&&d.trend==='BEARISH'?'POTENTIAL_PULLBACK':
   w.trend!=='NEUTRAL'&&w.trend===d.trend?'TREND_CONTINUATION':'MIXED_OR_NEUTRAL';
 const confirmation=frames.every(f=>f.confirmation==='BULLISH')?'BULLISH_CONFIRMATION':
   frames.every(f=>f.confirmation==='BEARISH')?'BEARISH_CONFIRMATION':'NO_CONFIRMED_SETUP';
 return {...base,status:'CLASSIFIED' as const,regime:w.trend,tactical_setup,timing:h.trend,
   confirmation,reason:'DESCRIPTIVE_TIMEFRAME_HIERARCHY',frames,warnings};
}
