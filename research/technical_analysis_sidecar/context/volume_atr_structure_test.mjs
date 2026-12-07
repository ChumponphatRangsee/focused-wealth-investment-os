import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeClosedCandleContext, CONTEXT_VERSION} from './volume_atr_structure.mjs';
const asOf = Date.UTC(2026,11,7,5,27);
const clone = x=>structuredClone(x);
function fixture(tf='4H', n=40, forming=false){
 const step=tf==='4H'?14400000:86400000;
 const floor=Math.floor(asOf/step)*step;
 const start=floor-n*step;
 const rows=Array.from({length:n},(_,i)=>{
   const c=100+i/10,v=10;
   return [new Date(start+i*step).toISOString(),c,c+2,c-2,c,v];
 });
 if(forming)rows.push([new Date(floor).toISOString(),1000,2000,1,1000,10_000]);
 const raw={series:[{id:{type:'TRADE_SIDE_AGNOSTIC_AGG',rawSymbol:'BTCUSDT',exchange:'BYBIT_SPOT',category:'SPOT',coin:'BTC',normalizedSymbol:'BTC-USDT',interval:tf==='4H'?'FOUR_HOURS':'DAY'},
   summary:{last_trade_at:new Date(asOf).toISOString()},columns:['t','open','high','low','close','volume'],rows}]};
 const structure={version:'btc-structure-preview-v1',status:'PREVIEW_READY',tf,market:'BYBIT_SPOT:BTCUSDT',closed_bars:n,
 last_close:floor,last_price:100+(n-1)/10,snapshot_at:asOf,structure:'MIXED',selected:[],events:[],
 chart_annotations_allowed:false,auto_trade:false,production_activation:false};
 return {raw,tf,asOf,structure};
}
function event(f,i=22,type='BOS',direction='UP'){
 const b=f.raw.series[0].rows[i],tf=f.tf,step=tf==='4H'?14400000:86400000,price=direction==='UP'?b[4]-1:b[4]+1;
 return {id:tf+':H:test:BREAK',level_id:tf+':H:test',type,direction,
 bar_open:Date.parse(b[0]),confirmed_at:Date.parse(b[0])+step,close:b[4],price,volume_ratio:1,prior_structure:'MIXED'};
}
test('4H baseline deterministic, Wilder ATR and 20 prior bars',()=>{
 const f=fixture(),r=summarizeClosedCandleContext(f);
 assert.equal(r.version,CONTEXT_VERSION);assert.equal(r.status,'CONTEXT_READY_RESEARCH_ONLY');
 assert.equal(r.closed_bars,40);assert.equal(r.atr14,4);assert.equal(r.volume_ratio,1);
 assert.equal(r.volume_previous_20_mean,10);assert.equal(r.indicator_200_bar_gate_met,false);
 assert.equal(r.predictive_validity,'NOT_BACKTESTED');assert.equal(r.write_authorized,false);
 assert.deepEqual(r,summarizeClosedCandleContext(f));
});
test('daily 29 bars reports research-only, not 200-indicator certification',()=>{
 const r=summarizeClosedCandleContext(fixture('1D',29,true));
 assert.equal(r.status,'CONTEXT_READY_RESEARCH_ONLY');assert.equal(r.closed_bars,29);
 assert.equal(r.forming_excluded,1);assert.equal(r.atr14,4);
 assert.equal(r.indicator_certification,'NOT_VERIFIED');
});
test('forming bar extreme values excluded from ATR, volume and latest price',()=>{
 const r=summarizeClosedCandleContext(fixture('4H',40));
 const s=summarizeClosedCandleContext(fixture('4H',40,true));
 for(const k of ['atr14','volume_ratio','volume_last_closed','last_price','closed_bars'])assert.equal(r[k],s[k]);
});
test('last volume compared with prior 20, not with itself',()=>{
 const f=fixture();f.raw.series[0].rows.at(-1)[5]=20;
 const r=summarizeClosedCandleContext(f);assert.equal(r.status,'CONTEXT_READY_RESEARCH_ONLY');
 assert.equal(r.volume_ratio,2);assert.equal(r.volume_last_closed,20);
});
test('ATR gap-aware true range and Wilder smoothing independently checked',()=>{
 const f=fixture('4H',40);const rs=f.raw.series[0].rows;
 rs[20][1]=rs[19][4]+10;rs[20][2]=rs[20][1]+2;rs[20][3]=rs[20][1]-2;rs[20][4]=rs[20][1];
 const t=rs.map((b,i)=>i===0?b[2]-b[3]:Math.max(b[2]-b[3],Math.abs(b[2]-rs[i-1][4]),Math.abs(b[3]-rs[i-1][4])));
 let atr=t.slice(0,14).reduce((s,v)=>s+v,0)/14;for(let i=14;i<t.length;i++)atr=(13*atr+t[i])/14;
 const r=summarizeClosedCandleContext(f);assert.equal(r.status,'CONTEXT_READY_RESEARCH_ONLY');
 assert.ok(Math.abs(r.atr14-atr)<1e-10);
});
test('zero volume denominator is partial and never Infinity or a fabricated signal',()=>{
 const f=fixture();for(const r of f.raw.series[0].rows)r[5]=0;
 f.raw.series[0].rows.at(-1)[5]=100;
 const x=summarizeClosedCandleContext(f);assert.equal(x.status,'CONTEXT_PARTIAL');
 assert.equal(x.reason,'ZERO_REFERENCE_VOLUME');assert.equal(x.volume_ratio,null);assert.ok(Number.isFinite(x.atr14));
});
test('event corroboration: BOS against closed candle, no predictive upgrade',()=>{
 const f=fixture();f.structure.events=[event(f)];
 const x=summarizeClosedCandleContext(f);assert.equal(x.status,'CONTEXT_READY_RESEARCH_ONLY');
 assert.equal(x.latest_bos.type,'BOS');assert.equal(x.latest_bos.volume_ratio,1);
 assert.equal(x.latest_choch,null);assert.equal(x.choch_is_confirmed_reversal,false);
});
test('event corroboration: CHOCH does not certify a reversal',()=>{
 const f=fixture();f.structure.events=[event(f,23,'CHOCH','DOWN')];
 const x=summarizeClosedCandleContext(f);assert.equal(x.latest_choch.type,'CHOCH');
 assert.equal(x.latest_bos,null);assert.equal(x.structure,'MIXED');
 assert.equal(x.choch_is_confirmed_reversal,false);
});
test('changed event close, volume, direction, time or unconfirmed event is blocked',()=>{
 for(const mut of [e=>e.close++,e=>e.volume_ratio=2,e=>e.price=100000,e=>e.confirmed_at++,e=>e.bar_open=asOf+10000]){
  const f=fixture();const e=event(f);mut(e);f.structure.events=[e];
  assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 }
});
test('event duplicate or nonmonotonic order is blocked',()=>{
 const f=fixture();const a=event(f,22),b=event(f,24);b.id='different:BREAK';b.level_id='different';
 f.structure.events=[b,a];assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 f.structure.events=[a,a];assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
});
test('wrong venue, category, symbol and interval blocked',()=>{
 for(const [k,v] of [['exchange','BINANCE'],['category','PERP'],['rawSymbol','BTCUSD'],['interval','DAY'],['coin','ETH']]){
  const f=fixture();f.raw.series[0].id[k]=v;
  assert.equal(summarizeClosedCandleContext(f).reason,'WRONG_MARKET_OR_TIMEFRAME');
 }
});
test('unbound or fabricated structure data is blocked',()=>{
 for(const change of [s=>s.version='other',s=>s.status='DATA_INCOMPLETE',s=>s.last_price=1,s=>s.closed_bars=39,s=>s.snapshot_at++,s=>s.chart_annotations_allowed=true]){
  const f=fixture();change(f.structure);
  assert.equal(summarizeClosedCandleContext(f).reason,'UNBOUND_STRUCTURE_PREVIEW');
 }
});
test('invalid times, future as-of, and stale snapshots blocked',()=>{
 let f=fixture();f.asOf=NaN;assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 f=fixture();f.asOf+=120001;assert.equal(summarizeClosedCandleContext(f).reason,'STALE_OR_UNBOUND_SNAPSHOT');
 f=fixture();f.asOf-=1;assert.equal(summarizeClosedCandleContext(f).reason,'STALE_OR_UNBOUND_SNAPSHOT');
});
test('duplicate or gapped candle cannot be scored',()=>{
 for(const mut of [r=>r.splice(3,0,clone(r[3])),r=>r.splice(3,1),r=>r.reverse()]){
  const f=fixture();mut(f.raw.series[0].rows);assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 }
});
test('invalid candles / nonfinite prices and volume blocked',()=>{
 for(const change of [r=>r[2][2]=NaN,r=>r[3][5]=-1,r=>r[4][1]=0,r=>r[5][2]=r[5][3]-1,r=>r[5][0]='garbage']){
  const f=fixture();change(f.raw.series[0].rows);assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 }
});
test('paginated or partial history and excessive candles blocked',()=>{
 const f=fixture();f.raw.page={next_cursor:'more'};
 assert.equal(summarizeClosedCandleContext(f).reason,'MISSING_OR_PAGINATED_CANDLES');
 const g=fixture('4H',24);assert.equal(summarizeClosedCandleContext(g).reason,'INSUFFICIENT_STRUCTURE_HISTORY');
});
test('20 daily closed candles cannot pass previous-20 volume baseline',()=>{
 const f=fixture('1D',20);const x=summarizeClosedCandleContext(f);
 assert.equal(x.status,'CONTEXT_PARTIAL');assert.equal(x.reason,'INSUFFICIENT_PREVIOUS_20_VOLUME_BARS');
 assert.equal(x.write_authorized,false);
});
test('missing latest candle or multiple forming candles blocked',()=>{
 let f=fixture();f.raw.series[0].rows.pop();assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
 f=fixture('4H',40,true);f.raw.series[0].rows.push(clone(f.raw.series[0].rows.at(-1)));
 assert.equal(summarizeClosedCandleContext(f).status,'BLOCKED');
});
test('no existing market structure imports or side-effectful actions',()=>{
 const f=fixture();const result=summarizeClosedCandleContext(f);
 for(const key of ['auto_trade','chart_annotations_allowed','portfolio_mutation','production_activation','write_authorized','automatic_retry','automatic_rollback'])assert.equal(result[key],false);
 assert.equal(result.shadow_automation,'OFF');assert.equal(result.capital_lineage_production_activation,'BLOCKED');
});
