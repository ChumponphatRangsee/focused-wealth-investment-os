// Phase 5.7.9: new research-only framework; not a recovery of v0.2.
import {TF,MIN,TARGET,boundary,iso,instrument,INDICATOR_VERSION,INDICATOR_CONFIG} from './engine.ts';
import type {Asset,Tf} from './engine.ts';

export const MTF_VERSION='mtf-confirmation-v0.3' as const;
export const MTF_RULES=Object.freeze({rsi_bull_min:55,rsi_bear_max:45,min_closed_bars:TARGET,
  require_close_ema20_ema50_ema200_strict_order:true,require_macd_and_histogram_same_direction:true});
export const ADAPTIVE_MTF_VERSION='mtf-adaptive-warmup-v0.4' as const;
export const ADAPTIVE_MTF_RULES=Object.freeze({
 rsi_bull_min:MTF_RULES.rsi_bull_min,rsi_bear_max:MTF_RULES.rsi_bear_max,
 minimum_closed_bars:MIN,target_closed_bars:TARGET,
 limited_weekly_requires_exhausted_history:true,limited_weekly_uses_ema200:false,
 require_macd_and_histogram_same_direction:true,limited_weekly_full_confirmation:false
});
type Direction='BULLISH'|'BEARISH'|'NEUTRAL';
type State='BULLISH_CONFIRMED'|'BEARISH_CONFIRMED'|'RECOVERY_UNCONFIRMED'|'PULLBACK_UNCONFIRMED'|'MIXED_OR_NEUTRAL';
type LimitedState='BULLISH_ALIGNED_LIMITED_WEEKLY'|'BEARISH_ALIGNED_LIMITED_WEEKLY'|
 'BULLISH_TREND_LIMITED_WEEKLY'|'BEARISH_TREND_LIMITED_WEEKLY'|
 'RECOVERY_UNCONFIRMED_LIMITED_WEEKLY'|'PULLBACK_UNCONFIRMED_LIMITED_WEEKLY'|'MIXED_OR_NEUTRAL_LIMITED_WEEKLY';
type Frame={tf:Tf;trend:Direction;momentum:Direction;confirmation:Direction;ema_spread_atr:number|null;atr_pct:number};
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Obj:null;
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const tfs=Object.keys(TF) as Tf[];
const hex64=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function frameIndicators(tf:Tf,raw:unknown,limitedWeekly=false):Frame|null{
 const x=obj(raw);if(!x)return null;
 const {close,ema20,ema50,ema200,rsi14,macd,macd_signal,macd_histogram,atr14}=x;
 if(!num(close)||!num(ema20)||!num(ema50)||!num(ema200)||!num(rsi14)||
    !num(macd)||!num(macd_signal)||!num(macd_histogram)||!num(atr14))return null;
 if(Math.min(close,ema20,ema50,ema200)<=0||rsi14<0||rsi14>100||atr14<0||
    macd-macd_signal!==macd_histogram)return null;
 const trend:Direction=close>ema20&&ema20>ema50&&(limitedWeekly||ema50>ema200)?'BULLISH':
   close<ema20&&ema20<ema50&&(limitedWeekly||ema50<ema200)?'BEARISH':'NEUTRAL';
 const momentum:Direction=rsi14>=MTF_RULES.rsi_bull_min&&macd>0&&macd_histogram>0?'BULLISH':
   rsi14<=MTF_RULES.rsi_bear_max&&macd<0&&macd_histogram<0?'BEARISH':'NEUTRAL';
 const spread=atr14===0||limitedWeekly?null:Math.abs(ema20-ema200)/atr14;
 const atrPct=atr14/close*100;
 if((spread!==null&&!Number.isFinite(spread))||!Number.isFinite(atrPct))return null;
 return {tf,trend,momentum,confirmation:atr14>0&&trend===momentum?trend:'NEUTRAL',ema_spread_atr:spread,atr_pct:atrPct};
}
// This consumes the selected, internally validated provider result only, never chart values or rejected attempts.
// The analysis_id binds the candidate to existing indicator provenance; no independent authenticity claim.
export function classifyMtf(asset:Asset,selectedInput:unknown,analysisId:string|null){
 return classify(asset,selectedInput,analysisId,false);
}
export function classifyAdaptiveMtf(asset:Asset,selectedInput:unknown,analysisId:string|null){
 return classify(asset,selectedInput,analysisId,true);
}
function classify(asset:Asset,selectedInput:unknown,analysisId:string|null,adaptive:boolean){
 const base={framework_version:adaptive?ADAPTIVE_MTF_VERSION:MTF_VERSION,
   rules:adaptive?ADAPTIVE_MTF_RULES:MTF_RULES,input_analysis_id:analysisId,
   scope:'OFFLINE_RESEARCH_CANDIDATE' as const,auto_trade:false as const,
   portfolio_mutation:false as const,production_activation:false as const,chart_annotations_allowed:false as const};
 const blocked=(reason:string)=>({...base,status:'DATA_INCOMPLETE' as const,market_state:null,
   confirmation:null,reason,frames:[] as Frame[],...(adaptive?{weekly_history:null}: {})});
 const selected=obj(selectedInput);
 if(!selected||selected.status!=='PASS'||!analysisId||!/^ta-analysis-sha256-v1:[a-f0-9]{64}$/.test(analysisId))
   return blocked('MANDATORY_DATA_GATE_FAILED');
 const p=selected.exchange;
 if((p!=='bybit'&&p!=='okx')||selected.instrument!==instrument(p,asset)||
    typeof selected.exchange_asof!=='string'||!Array.isArray(selected.frames)||selected.frames.length!==3)
   return blocked('INVALID_SELECTED_IDENTITY_OR_TIMEFRAMES');
 const snapshot=Date.parse(selected.exchange_asof);
 if(!Number.isFinite(snapshot)||snapshot<0)return blocked('INVALID_SNAPSHOT');
 const frames:Frame[]=[];
 let weeklyHistory:{closed_bars:number;ema200_seed_weight:number;ema200_used_for_trend:boolean;history_status:'LIMITED'|'TARGET_MET'}|null=null;
 for(const tf of tfs){
  const matches=selected.frames.map(obj).filter(x=>x?.tf===tf);
  const f=matches[0];
  if(matches.length!==1||!f||f.status!=='PASS'||!Array.isArray(f.reasons)||f.reasons.length!==0)
    return blocked('MISSING_DUPLICATE_OR_INVALID_TIMEFRAME');
  if(!num(f.closed_bars)||!Number.isSafeInteger(f.closed_bars)||f.closed_bars>4000||f.closed_bars<MIN)
    return blocked('LIMITED_HISTORY_NO_CLASSIFICATION');
  const limitedWeekly=adaptive&&tf==='1W'&&f.closed_bars<TARGET;
  if(limitedWeekly){
   if(f.warmup_status!=='LIMITED'||f.target_600_met!==false||f.history_exhausted!==true||f.history_limit_reached!==false)
    return blocked('WEEKLY_HISTORY_NOT_VERIFIED_EXHAUSTED');
  }else if(f.closed_bars<TARGET||f.warmup_status!=='TARGET_MET'||f.target_600_met!==true)
    return blocked('LIMITED_HISTORY_NO_CLASSIFICATION');
  if(adaptive&&tf==='1W'){
   const seed=Math.pow(199/201,f.closed_bars-MIN);
   if(f.ema200_seed_weight!==seed)return blocked('INVALID_WEEKLY_WARMUP_METADATA');
   weeklyHistory={closed_bars:f.closed_bars,ema200_seed_weight:seed,ema200_used_for_trend:!limitedWeekly,
    history_status:limitedWeekly?'LIMITED':'TARGET_MET'};
  }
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
  const output=frameIndicators(tf,f.indicators,limitedWeekly);
  if(!output)return blocked('INVALID_INDICATOR_INPUT');
  frames.push(output);
 }
 const [w,d,h]=frames;
 let market_state:State='MIXED_OR_NEUTRAL',reason='NO_FULL_ALIGNMENT';
 if(frames.every(f=>f.confirmation==='BULLISH')){market_state='BULLISH_CONFIRMED';reason='ALL_TF_BULLISH_ALIGNMENT';}
 else if(frames.every(f=>f.confirmation==='BEARISH')){market_state='BEARISH_CONFIRMED';reason='ALL_TF_BEARISH_ALIGNMENT';}
 else if(w.trend==='BEARISH'&&d.confirmation==='BULLISH'&&h.confirmation==='BULLISH'){
  market_state='RECOVERY_UNCONFIRMED';reason='WEEKLY_BEARISH_SHORTER_TF_BULLISH';}
 else if(w.trend==='BULLISH'&&d.confirmation==='BEARISH'&&h.confirmation==='BEARISH'){
  market_state='PULLBACK_UNCONFIRMED';reason='WEEKLY_BULLISH_SHORTER_TF_BEARISH';}
 if(adaptive&&weeklyHistory?.history_status==='LIMITED'){
  let limitedState:LimitedState='MIXED_OR_NEUTRAL_LIMITED_WEEKLY',limitedReason='NO_FULL_ALIGNMENT_LIMITED_WEEKLY';
  if(market_state==='BULLISH_CONFIRMED'){limitedState='BULLISH_ALIGNED_LIMITED_WEEKLY';limitedReason='ALL_TF_BULLISH_ALIGNMENT_WITHOUT_WEEKLY_EMA200';}
  else if(market_state==='BEARISH_CONFIRMED'){limitedState='BEARISH_ALIGNED_LIMITED_WEEKLY';limitedReason='ALL_TF_BEARISH_ALIGNMENT_WITHOUT_WEEKLY_EMA200';}
  else if(market_state==='RECOVERY_UNCONFIRMED'){limitedState='RECOVERY_UNCONFIRMED_LIMITED_WEEKLY';limitedReason=reason;}
  else if(market_state==='PULLBACK_UNCONFIRMED'){limitedState='PULLBACK_UNCONFIRMED_LIMITED_WEEKLY';limitedReason=reason;}
  else if(frames.every(f=>f.trend==='BULLISH')){limitedState='BULLISH_TREND_LIMITED_WEEKLY';limitedReason='ALL_TF_BULLISH_TREND_MOMENTUM_NOT_ALIGNED';}
  else if(frames.every(f=>f.trend==='BEARISH')){limitedState='BEARISH_TREND_LIMITED_WEEKLY';limitedReason='ALL_TF_BEARISH_TREND_MOMENTUM_NOT_ALIGNED';}
  return {...base,status:'CLASSIFIED_LIMITED_HISTORY' as const,market_state:limitedState,
   confirmation:'NO_CONFIRMED_SETUP' as const,reason:limitedReason,weekly_history:weeklyHistory,
   frames:frames.map(f=>({...f,trend_basis:f.tf==='1W'?'CLOSE_EMA20_EMA50':'CLOSE_EMA20_EMA50_EMA200',
    ...(f.tf==='1W'?{limited_alignment:f.confirmation,confirmation:'NEUTRAL' as const}: {})}))};
 }
 const confirmation=market_state==='BULLISH_CONFIRMED'?'BULLISH_CONFIRMATION':
   market_state==='BEARISH_CONFIRMED'?'BEARISH_CONFIRMATION':'NO_CONFIRMED_SETUP';
 return {...base,status:'CLASSIFIED' as const,market_state,confirmation,reason,frames:adaptive?frames.map(f=>({...f,trend_basis:'CLOSE_EMA20_EMA50_EMA200'})):frames,...(adaptive?{weekly_history:weeklyHistory}:{})};
}
