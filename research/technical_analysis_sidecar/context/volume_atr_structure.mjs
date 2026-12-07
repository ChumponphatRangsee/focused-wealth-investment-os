// FWIOS E8.0 — independent closed-candle research context, code-only / no IO.
// Consumes one OpenMarket points response and the pinned, caller-supplied
// btc-structure-preview-v1 result. It does not execute or authorize a chart command.
export const CONTEXT_VERSION = 'fwios-e80-volume-atr-structure-v1';
const ENGINE_VERSION = 'btc-structure-preview-v1';
const STEP = Object.freeze({'4H': 14_400_000, '1D': 86_400_000});
const SAFETY = Object.freeze({
  auto_trade: false, chart_annotations_allowed: false, portfolio_mutation: false,
  production_activation: false, shadow_automation: 'OFF',
  capital_lineage_production_activation: 'BLOCKED', write_authorized: false,
  automatic_retry: false, automatic_rollback: false
});
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const utcMs = s => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)) return null;
  const t = Date.parse(s);
  if (!Number.isSafeInteger(t) || new Date(t).toISOString() !== s.replace(/Z$/, s.includes('.') ? 'Z' : '.000Z')) return null;
  return t;
};
const result = (status, reason, values={}) => ({
  version: CONTEXT_VERSION, mode: 'CLOSED_CANDLE_RESEARCH_ONLY', status, reason,
  ...SAFETY, ...values
});
const near = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= 1e-11 * Math.max(1,Math.abs(a),Math.abs(b));
const volumeRatio = (bars,i) => {
  if (i < 20) return null;
  const mean = bars.slice(i-20,i).reduce((sum,b) => sum+b.v,0)/20;
  return Number.isFinite(mean) && mean > 0 ? bars[i].v/mean : null;
};

/**
 * @param {{raw:any,tf:'4H'|'1D',asOf:number,structure:any}} input
 * Caller supplies read-only OpenMarket points evidence and the separate pinned
 * market-structure preview. No provider identity/authentication or 200-bar
 * indicator certification is inferred. This module never generates signals.
 */
export function summarizeClosedCandleContext(input){
  if (!isObj(input)) return result('BLOCKED','INVALID_INPUT');
  const {raw,tf,asOf,structure} = input;
  if (!Object.hasOwn(STEP,tf) || !Number.isSafeInteger(asOf) || asOf<0 || asOf>8.64e15)
    return result('BLOCKED','INVALID_TIMEFRAME_OR_ASOF');
  const step=STEP[tf], s=raw?.series?.[0], id=s?.id;
  if (!Array.isArray(raw?.series) || raw.series.length !== 1 ||
      id?.type !== 'TRADE_SIDE_AGNOSTIC_AGG' || id?.rawSymbol !== 'BTCUSDT' ||
      id?.exchange !== 'BYBIT_SPOT' || id?.category !== 'SPOT' ||
      id?.coin !== 'BTC' || id?.normalizedSymbol !== 'BTC-USDT' ||
      id?.interval !== (tf==='4H'?'FOUR_HOURS':'DAY'))
    return result('BLOCKED','WRONG_MARKET_OR_TIMEFRAME');
  if (raw?.page?.next_cursor || !Array.isArray(s.rows) || s.rows.length>4000 ||
      JSON.stringify(s.columns) !== '["t","open","high","low","close","volume"]')
    return result('BLOCKED','MISSING_OR_PAGINATED_CANDLES');
  const snap=utcMs(s.summary?.last_trade_at);
  if (snap===null || snap>asOf || asOf-snap>120_000 || Math.floor(snap/step)!==Math.floor(asOf/step))
    return result('BLOCKED','STALE_OR_UNBOUND_SNAPSHOT');
  const bars=[];let forming=0,lastT=-1;
  for (const row of s.rows){
    if (!Array.isArray(row)||row.length!==6) return result('BLOCKED','MALFORMED_CANDLE');
    const t=utcMs(row[0]),[o,h,l,c,v]=row.slice(1);
    if(t===null || t<0 || t%step!==0 || t>Math.floor(snap/step)*step ||
       !row.slice(1).every(Number.isFinite) || Math.min(o,h,l,c)<=0 || v<0 ||
       h<Math.max(o,c,l) || l>Math.min(o,c))
      return result('BLOCKED','INVALID_OHLCV_OR_ALIGNMENT');
    if(lastT!==-1 && t-lastT!==step) return result('BLOCKED','GAP_DUPLICATE_OR_ORDER');
    lastT=t;
    if(t+step<=snap) bars.push({t,o,h,l,c,v}); else forming++;
  }
  const n=bars.length, last=bars.at(-1);
  if(!last || last.t!==Math.floor(asOf/step)*step-step || forming>1)
    return result('BLOCKED','LATEST_CLOSED_CANDLE_NOT_PROVEN');
  if(n<(tf==='4H'?25:20)) return result('BLOCKED','INSUFFICIENT_STRUCTURE_HISTORY');
  if(!isObj(structure) || structure.version!==ENGINE_VERSION || structure.status!=='PREVIEW_READY' ||
     structure.tf!==tf || structure.market!=='BYBIT_SPOT:BTCUSDT' ||
     structure.closed_bars!==n || structure.last_close!==last.t+step ||
     structure.snapshot_at!==snap || !near(structure.last_price,last.c) ||
     !Array.isArray(structure.events) || !Array.isArray(structure.selected) ||
     !['BULLISH','BEARISH','MIXED','INSUFFICIENT_SWINGS','TRANSITION'].includes(structure.structure) ||
     structure.chart_annotations_allowed!==false || structure.auto_trade!==false ||
     structure.production_activation!==false)
    return result('BLOCKED','UNBOUND_STRUCTURE_PREVIEW');
  if(n<21) return result('CONTEXT_PARTIAL','INSUFFICIENT_PREVIOUS_20_VOLUME_BARS',{
    tf,closed_bars:n,indicator_200_bar_gate_met:false,volume_ratio:null,atr14:null});
  let atr=null;const tr=[];
  for(let i=0;i<n;i++){
    const b=bars[i],prev=bars[i-1];
    tr.push(i===0 ? b.h-b.l : Math.max(b.h-b.l,Math.abs(b.h-prev.c),Math.abs(b.l-prev.c)));
  }
  if(n>=14){
    atr=tr.slice(0,14).reduce((sum,v)=>sum+v,0)/14;
    for(let i=14;i<n;i++) atr=(atr*13+tr[i])/14;
  }
  const mean20=bars.slice(-21,-1).reduce((sum,b)=>sum+b.v,0)/20;
  const vol=volumeRatio(bars,n-1);
  if(atr===null || !Number.isFinite(atr) || atr<0 || !Number.isFinite(mean20))
    return result('BLOCKED','INVALID_ATR_OR_REFERENCE');
  // Check event corroboration against closed OHLCV; never upgrade a supplied
  // event to a predictive signal or to chart-operation attribution.
  const events=[];const seen=new Set();let previousTime=-1;
  for(const e of structure.events){
    if(!isObj(e)|| !['BOS','CHOCH','STRUCTURE_BREAK'].includes(e.type) ||
       !['UP','DOWN'].includes(e.direction) || typeof e.id!=='string' ||
       typeof e.level_id!=='string' || e.id!==e.level_id+':BREAK' ||
       seen.has(e.id)|| !Number.isSafeInteger(e.bar_open) ||
       e.confirmed_at!==e.bar_open+step || e.confirmed_at>last.t+step ||
       e.confirmed_at<=previousTime|| !Number.isFinite(e.price) ||e.price<=0 ||
       !Number.isFinite(e.close) ||
       !['BULLISH','BEARISH','MIXED','INSUFFICIENT_SWINGS','TRANSITION'].includes(e.prior_structure))
      return result('BLOCKED','INVALID_STRUCTURE_EVENT');
    const i=(e.bar_open-bars[0].t)/step;
    if(!Number.isSafeInteger(i)||i<0||i>=n || !near(bars[i].c,e.close) ||
       (e.direction==='UP' ? !(e.close>e.price) : !(e.close<e.price)) ||
       (volumeRatio(bars,i)===null ? e.volume_ratio!==null : !near(e.volume_ratio,volumeRatio(bars,i))))
      return result('BLOCKED','EVENT_NOT_CORROBORATED_BY_CLOSED_CANDLES');
    seen.add(e.id);previousTime=e.confirmed_at;
    events.push({type:e.type,direction:e.direction,confirmed_at:e.confirmed_at,
      break_level:e.price,close:e.close,volume_ratio:e.volume_ratio,
      prior_structure:e.prior_structure});
  }
  return result(mean20===0?'CONTEXT_PARTIAL':'CONTEXT_READY_RESEARCH_ONLY',
    mean20===0?'ZERO_REFERENCE_VOLUME':null,{
      tf,market:'BYBIT_SPOT:BTCUSDT',snapshot_at:snap,last_close:last.t+step,
      closed_bars:n,forming_excluded:forming,source_history_clamp:raw.history_clamp??null,
      indicator_200_bar_gate_met:n>=200,indicator_certification:'NOT_VERIFIED',
      atr_period:14,atr_method:'WILDER_SMA_SEED',atr14:atr,atr_quote_currency:'USDT',
      atr_pct_of_last_close:atr/last.c*100,volume_last_closed:last.v,
      volume_previous_20_mean:mean20,volume_ratio:vol,
      volume_reference:'LAST_CLOSED_VS_PREVIOUS_20_CLOSED',
      structure:structure.structure,last_price:last.c,events_total:events.length,
      latest_event:events.at(-1)??null,latest_bos:events.filter(e=>e.type==='BOS').at(-1)??null,
      latest_choch:events.filter(e=>e.type==='CHOCH').at(-1)??null,
      predictive_validity:'NOT_BACKTESTED',source_authenticity:'NOT_INDEPENDENTLY_VERIFIED',
      chart_display_parity:'NOT_VERIFIED',choch_is_confirmed_reversal:false
    });
}
