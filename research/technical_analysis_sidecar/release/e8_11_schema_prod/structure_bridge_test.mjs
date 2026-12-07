import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeVerifiedStructure,E86_VERSION} from './structure_bridge.mjs';

const AT=Date.UTC(2026,11,7,6,30),snapshot=new Date(AT).toISOString();
const ID='ta-analysis-sha256-v1:'+'a'.repeat(64);
const STEPS={'1W':604800000,'1D':86400000,'4H':14400000};
const ANCHORS={'1W':345600000,'1D':0,'4H':0};
function bars(tf){
 const step=STEPS[tf],end=Math.floor((AT-ANCHORS[tf])/step)*step+ANCHORS[tf];
 return Array.from({length:240},(_,i)=>{
  const c=100+i*.02;
  return {t:end-(240-i)*step,o:c,h:c+4,l:c-4,c,v:30+i*.1,closed:true};
 });
}
function fixture(){
 const validatedInputs=['1W','1D','4H'].map(tf=>({tf,provider:'bybit',asset:'BTC',snapshotAt:snapshot,bars:bars(tf)}));
 const analysis={asset:'BTC',exchange:'bybit',instrument:'BTCUSDT',quote_currency:'USDT',
  quality_status:'PASS',analysis_id:ID,
  frames:validatedInputs.map(x=>({tf:x.tf,status:'PASS',closed_bars:x.bars.length,
    last_close:new Date(x.bars.at(-1).t+STEPS[x.tf]).toISOString(),
    provenance:{market_source:{provider:'bybit',instrument:'BTCUSDT',timeframe:x.tf,market_type:'SPOT'},
      temporal:{exchange_snapshot_at:snapshot}}}))};
 const validatedSummary={status:'READY_FOR_MANUAL_READ_ONLY_REVIEW',asset:'BTC',provider:'bybit',
   analysis_id:ID,source:'SIDECAR_V6_VALIDATED_CLOSED_BARS',
   frames:['1D','4H'].map(tf=>({tf,source_provider:'bybit',source_instrument:'BTCUSDT',
      closed_bars:240,last_close:analysis.frames.find(f=>f.tf===tf).last_close}))};
 return {analysis,validatedInputs,validatedSummary};
}
test('verified Bybit v7 bars get bounded 1D/4H descriptive structure only',()=>{
 const x=fixture();const pre=JSON.stringify(x);
 const r=summarizeVerifiedStructure(x);
 assert.equal(r.version,E86_VERSION);assert.equal(r.status,'PREVIEW_READY',r.reason);
 assert.equal(r.frames.length,2);assert.deepEqual(r.frames.map(f=>f.tf),['1D','4H']);
 assert.equal(r.analysis_id,ID);assert.equal(r.provider,'bybit');
 assert.equal(r.auto_trade,false);assert.equal(r.chart_annotations_allowed,false);
 assert.equal(r.write_authorized,false);assert.equal(r.automatic_retry,false);
 assert.equal(r.predictive_validity,'NOT_BACKTESTED');
 assert.ok(r.frames.every(f=>f.closed_bars===240&&f.latest_confirmed_breaks.length<=5&&f.selected_levels.length<=4));
 assert.ok(!JSON.stringify(r).includes('"rows"')&&!JSON.stringify(r).includes('"validatedInputs"'));
 assert.equal(JSON.stringify(x),pre,'must not modify original already verified data');
});
test('wrong provider/asset/market/analysis fingerprint are blocked',()=>{
 const mutate=[
  x=>x.validatedSummary.provider='okx',
  x=>x.analysis.exchange='okx',
  x=>x.analysis.asset='ETH',
  x=>x.analysis.instrument='BTCUSDT-PERP',
  x=>x.analysis.quality_status='DATA_INCOMPLETE',
  x=>x.analysis.analysis_id='different',
  x=>x.validatedSummary.source='UNVERIFIED',
  x=>x.validatedSummary.status='BLOCKED'
 ];
 for(const m of mutate){const x=fixture();m(x);assert.equal(summarizeVerifiedStructure(x).status,'BLOCKED');}
});
test('missing or duplicate selected timeframes and mismatched snapshots fail closed',()=>{
 const mut=[
  x=>x.validatedInputs.pop(),
  x=>x.validatedInputs[0].tf='4H',
  x=>x.validatedInputs[0].snapshotAt='2026-12-07T06:30:03.000Z',
  x=>x.validatedInputs[0].snapshotAt='bogus',
  x=>x.validatedInputs[1].provider='okx'
 ];
 for(const m of mut){const x=fixture();m(x);assert.equal(summarizeVerifiedStructure(x).status,'BLOCKED');}
});
test('closed candle count, UTC boundary and selected venue binding prevent fabricated preview',()=>{
 const mut=[
  x=>x.validatedInputs[1].bars.pop(),
  x=>x.validatedInputs[2].bars.splice(2,1),
  x=>x.analysis.frames[1].closed_bars=17,
  x=>x.validatedSummary.frames[0].closed_bars=12,
  x=>x.validatedSummary.frames[0].last_close='2026-12-01T00:00:00.000Z',
  x=>x.analysis.frames[2].provenance.market_source.timeframe='1D',
  x=>x.analysis.frames[1].provenance.market_source.market_type='PERP',
  x=>x.analysis.frames[1].provenance.temporal.exchange_snapshot_at='2026-12-07T06:10:00.000Z'
 ];
 for(const m of mut){const x=fixture();m(x);assert.equal(summarizeVerifiedStructure(x).status,'BLOCKED');}
});
test('unclosed or invalid OHLCV never turns into BOS/CHOCH signals',()=>{
 const mut=[
  x=>x.validatedInputs[2].bars[3].closed=false,
  x=>x.validatedInputs[2].bars[3].v=-1,
  x=>x.validatedInputs[2].bars[3].h=1,
  x=>x.validatedInputs[1].bars[0].c=Infinity,
  x=>x.validatedInputs[1].bars[22].t+=3600000
 ];
 for(const m of mut){const x=fixture();m(x);const r=summarizeVerifiedStructure(x);assert.equal(r.status,'BLOCKED');assert.equal(r.frames.length,0);}
});
test('preview engine never claims independent source authentication or predictive certification',()=>{
 const r=summarizeVerifiedStructure(fixture());
 assert.equal(r.source_authenticity,'V7_SELECTED_PROVIDER_NOT_INDEPENDENTLY_ATTESTED');
 assert.equal(r.structure_interpretation,'DESCRIPTIVE_HEURISTIC_NOT_CONFIRMED_REVERSAL');
 assert.equal(r.chart_workspace_write,'FORBIDDEN');
});
test('malformed source evidence fails closed and never throws to caller',()=>{
 for(const e of [undefined,null,{},[],{analysis:{},validatedSummary:{},validatedInputs:[]}]){
  const r=summarizeVerifiedStructure(e);assert.equal(r.status,'BLOCKED');assert.equal(r.write_authorized,false);
 }
});
