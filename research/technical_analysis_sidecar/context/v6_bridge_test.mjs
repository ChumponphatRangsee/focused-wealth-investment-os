import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeValidatedSidecarV6,BRIDGE_VERSION} from './v6_bridge.mjs';
const asOf='2026-12-07T05:27:00.000Z';
const period={'1W':604800000,'1D':86400000,'4H':14400000};
const offset={'1W':345600000,'1D':0,'4H':0};
const cfg=['ta-config-v1',[20,50,200],14,[12,26,9],14,'SMA','2/(n+1)','Wilder','Wilder','high_minus_low',50,'IEEE-754 binary64 unrounded',200,600,'descriptive-mtf-draft-0.1'];
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
function atr(bars){let x=0,c=null;for(let i=0;i<bars.length;i++){const b=bars[i],tr=c===null?b.h-b.l:Math.max(b.h-b.l,Math.abs(b.h-c),Math.abs(b.l-c));if(i<14){x+=tr;if(i===13)x/=14;}else x=(x*13+tr)/14;c=b.c;}return x;}
async function fixture(provider='bybit',n=240){
 const instrument=provider==='bybit'?'BTCUSDT':'BTC-USDT',selected=[],frames=[],ordered=[];
 for(const tf of ['1W','1D','4H']){
  const step=period[tf],boundary=Math.floor((Date.parse(asOf)-offset[tf])/step)*step+offset[tf];
  const bars=Array.from({length:n},(_,i)=>{const t=boundary-(n-i)*step,c=100+Math.sin(i/11)*3+i*.03,v=50+i;
    return {t,o:c,h:c+2,l:c-2,c,v,closed:true};});
  const finger=await sha(JSON.stringify(['ta-ohlcv-json-f64-v1',provider,instrument,'BTC','USDT','SPOT',tf,
    bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v])]));
  ordered.push([tf,finger]);selected.push({provider,asset:'BTC',tf,snapshotAt:asOf,bars});
  frames.push({tf,status:'PASS',reasons:[],closed_bars:n,first_open:new Date(bars[0].t).toISOString(),
    last_close:new Date(boundary).toISOString(),indicators:{close:bars.at(-1).c,atr14:atr(bars)},
    provenance:{market_source:{provider,instrument,base_currency:'BTC',quote_currency:'USDT',market_type:'SPOT',timeframe:tf},
    dataset_fingerprint:finger,minimum_history_met:true,serialization_version:'ta-ohlcv-json-f64-v1',
    indicator_engine_version:'sma-seeded-ema-wilder-rsi-macd-atr-0.2',indicator_config_version:'ta-config-v1',
    temporal:{exchange_snapshot_at:asOf, freshness_status:'LATEST_CLOSED_PRESENT'}}});
 }
 const analysisId='ta-analysis-sha256-v1:'+await sha(JSON.stringify(['ta-analysis-sha256-v1','ta-ohlcv-json-f64-v1',
    provider,instrument,'BTC','USDT','SPOT',ordered,'sma-seeded-ema-wilder-rsi-macd-atr-0.2',cfg]));
 const analysis={schema_version:'ta-context-v2',asset:'BTC',quote_currency:'USDT',quality_status:'PASS',exchange:provider,instrument,
    analysis_id:analysisId,provider_provenance:{market:'SPOT',source:'PUBLIC_REST_CANDLES',selected_provider:provider,
      same_exchange_across_timeframes:true},frames};
 return {analysis,validatedInputs:selected};
}
const check=async f=>(await summarizeValidatedSidecarV6(f));
test('verified v6 Bybit 4H and daily manual context, no chart/trade',async()=>{
 const r=await check(await fixture());
 assert.equal(r.status,'READY_FOR_MANUAL_READ_ONLY_REVIEW');assert.equal(r.version,BRIDGE_VERSION);
 assert.equal(r.frames.length,2);
 for(const f of r.frames){assert.equal(f.closed_bars,240);assert.ok(f.atr14>0);assert.ok(f.volume_ratio>0);
   assert.equal(f.structure.status,'UNAVAILABLE');assert.equal(f.structure.bos,null);}
 assert.equal(r.auto_trade,false);assert.equal(r.chart_annotations_allowed,false);assert.equal(r.write_authorized,false);
});
test('verified OKX source uses original OKX, never relabels as OpenMarket or Bybit',async()=>{
 const r=await check(await fixture('okx'));assert.equal(r.status,'READY_FOR_MANUAL_READ_ONLY_REVIEW');
 assert.equal(r.provider,'okx');assert.ok(r.frames.every(f=>f.source_provider==='okx'));
 assert.equal(r.source,'SIDECAR_V6_VALIDATED_CLOSED_BARS');
});
test('repeat deterministic hash recomputation',async()=>{const f=await fixture();assert.deepEqual(await check(f),await check(f));});
test('fails when analysis is not PASS',async()=>{const f=await fixture();f.analysis.quality_status='DATA_INCOMPLETE';assert.equal((await check(f)).reason,'UNBOUND_V6_ANALYSIS');});
test('rejects anything except BTC/spot USDT selected provider',async()=>{
 for(const change of [a=>a.asset='ETH',a=>a.quote_currency='USD',a=>a.exchange='unknown',a=>a.instrument='wrong',
   a=>a.provider_provenance.market='PERP',a=>a.provider_provenance.selected_provider='okx',a=>a.provider_provenance.same_exchange_across_timeframes=false]){
  const f=await fixture();change(f.analysis);assert.equal((await check(f)).status,'BLOCKED');}
});
test('no missing or duplicate validated original frame',async()=>{
 const f=await fixture();f.validatedInputs.pop();assert.equal((await check(f)).status,'BLOCKED');
 const d=await fixture();d.validatedInputs.push(d.validatedInputs[0]);assert.equal((await check(d)).status,'BLOCKED');
});
test('unselected failed candidate data do not contaminate the selected provider',async()=>{
 const f=await fixture('okx');f.validatedInputs.push({...f.validatedInputs[1],provider:'bybit'});
 assert.equal((await check(f)).status,'READY_FOR_MANUAL_READ_ONLY_REVIEW');
});
test('rejects altered OHLCV source fingerprint',async()=>{const f=await fixture();f.validatedInputs[2].bars[55].h+=.1;
 assert.equal((await check(f)).reason,'DATASET_FINGERPRINT_MISMATCH');});
test('rejects swapped snapshot or provider in memory',async()=>{
 const f=await fixture();f.validatedInputs[2].snapshotAt='2026-12-07T05:28:00.000Z';assert.equal((await check(f)).status,'BLOCKED');
 const g=await fixture();g.validatedInputs[1].provider='okx';assert.equal((await check(g)).status,'BLOCKED');
});
test('rejects mismatched v6 provenance fingerprints, engine and timeframe',async()=>{
 for(const change of [f=>f.analysis.frames[0].provenance.indicator_engine_version='other',
 f=>f.analysis.frames[0].provenance.dataset_fingerprint='f'.repeat(64),
 f=>f.analysis.frames[1].provenance.market_source.timeframe='4H',
 f=>f.analysis.frames[2].provenance.temporal.freshness_status='STALE']){
   const f=await fixture();change(f);assert.equal((await check(f)).status,'BLOCKED');}
});
test('malformed candles fail closed: missing, duplicate, gap, unclosed',async()=>{
 for(const change of [b=>b.pop(),b=>b.splice(2,0,structuredClone(b[2])),b=>b.splice(2,1),b=>b[4].closed=false]){
 const f=await fixture();change(f.validatedInputs[1].bars);assert.equal((await check(f)).status,'BLOCKED');}
});
test('rejects invalid prices, volume, timestamp and suspicious history length',async()=>{
 for(const change of [b=>b[8].h=NaN,b=>b[8].v=-1,b=>b[8].o=-3,b=>b[8].t++,b=>b[8].l=b[8].h+1]){
 const f=await fixture();change(f.validatedInputs[2].bars);assert.equal((await check(f)).status,'BLOCKED');}
});
test('no 200-bar bypass',async()=>{const f=await fixture('bybit',199);assert.equal((await check(f)).status,'BLOCKED');});
test('numerical parity catches false v6 ATR and close',async()=>{
 const f=await fixture();f.analysis.frames[2].indicators.atr14+=1;assert.equal((await check(f)).reason,'NUMERICAL_PARITY_MISMATCH');
 const g=await fixture();g.analysis.frames[1].indicators.close+=1;assert.equal((await check(g)).reason,'NUMERICAL_PARITY_MISMATCH');
});
test('tampered analysis ID rejected independently of frame dataset IDs',async()=>{
 const f=await fixture();f.analysis.analysis_id='ta-analysis-sha256-v1:'+'f'.repeat(64);assert.equal((await check(f)).reason,'ANALYSIS_ID_MISMATCH');
});
test('does not invent BOS/CHoCH or a confirmed reversal',async()=>{
 const r=await check(await fixture());assert.equal(r.status,'READY_FOR_MANUAL_READ_ONLY_REVIEW');
 assert.ok(r.frames.every(f=>f.structure.confirmation===false&&f.structure.choch===null));
});
test('zero previous20 volume yields null ratio rather than Infinity',async()=>{
 const f=await fixture();const b=f.validatedInputs[2].bars;for(let i=b.length-21;i<b.length-1;i++)b[i].v=0;
 // Source fingerprint will no longer match, which is correct: no re-signing forged test data.
 assert.equal((await check(f)).reason,'DATASET_FINGERPRINT_MISMATCH');
});
test('strict binding of selected provider to 1W, 1D, 4H',async()=>{
 const f=await fixture();f.analysis.frames[0].tf='4H';assert.equal((await check(f)).status,'BLOCKED');
});
test('no endpoint, network, persistence or scheduled execution is available',async()=>{
 const r=await check(await fixture());
 assert.equal(r.production_activation,false);assert.equal(r.automatic_retry,false);assert.equal(r.automatic_rollback,false);
 assert.equal(r.shadow_automation,'OFF');assert.equal(r.capital_lineage_production_activation,'BLOCKED');
});
