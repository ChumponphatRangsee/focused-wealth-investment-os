import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {TF,ASSETS,boundary,parsePage,quality,indicators,indicatorsFromBars,atr,INDICATOR_VERSION,rsi,parseClock,validateInstrument,datasetFingerprint,deterministicAnalysisId,INDICATOR_CONFIG} from './engine.ts';import {Client,handler,analyzeAsset} from './sidecar.ts';
const now=Date.parse('2026-12-03T09:33:59Z'),tf='4H',step=TF[tf][0],b=boundary(tf,now), secret='fixture-only-secret-32-characters-long';
const row=(t,c=100)=>[String(t),String(c),String(c+1),String(c-1),String(c),'1','100'];const by=(rows,symbol='BTCUSDT')=>({retCode:0,result:{category:'spot',symbol,list:rows}});const ok=(rows)=>({code:'0',data:rows});
const data=(n,frame=tf)=>Array.from({length:n},(_,i)=>({t:boundary(frame,now)-(n-i)*TF[frame][0],o:100+i,h:101+i,l:99+i,c:100+i,v:1,closed:true}));
const ref=JSON.parse(fs.readFileSync('reference.json','utf8'));
for(const [key,expected] of Object.entries(ref.expected))test('pandas reference '+key,()=>assert.ok(Math.abs(indicators(ref.prices)[key]-expected)<1e-9));
test('constant indicators',()=>{const i=indicators(Array(600).fill(25));assert.equal(i.rsi14,50);assert.equal(i.ema200,25);assert.equal(i.macd,0)});
test('rising RSI',()=>assert.equal(rsi(Array.from({length:200},(_,i)=>i)),100));test('falling RSI',()=>assert.equal(rsi(Array.from({length:200},(_,i)=>200-i)),0));
test('insufficient history',()=>assert.throws(()=>indicators(Array(199).fill(5)),/INVALID/));
test('invalid close',()=>assert.throws(()=>indicators(Array(200).fill(NaN)),/INVALID/));
test('weekly Monday UTC',()=>assert.equal(new Date(boundary('1W',now)).toISOString(),'2026-11-30T00:00:00.000Z'));
test('exclude forming candle',()=>assert.equal(parsePage('bybit','BTC',tf,by([row(b),row(b-step)]),now,1000)[0].closed,false));
test('duplicates',()=>assert.throws(()=>parsePage('bybit','BTC',tf,by([row(b-step),row(b-step)]),now,1000),/DUPLICATE/));
test('wrong symbol',()=>assert.throws(()=>parsePage('bybit','BTC',tf,by([row(b-step)],'ETHUSDT'),now,1000),/IDENTITY/));
test('wrong alignment',()=>assert.throws(()=>parsePage('bybit','BTC',tf,by([row(b-step+1)]),now,1000),/ALIGNMENT/));
test('future candle',()=>assert.throws(()=>parsePage('bybit','BTC',tf,by([row(b+step)]),now,1000),/FUTURE/));
test('cursor overlap',()=>assert.throws(()=>parsePage('bybit','BTC',tf,by([row(b-step)]),now,1000,b-step),/CURSOR/));
test('bad OHLC',()=>{const r=row(b-step);r[2]='1';assert.throws(()=>parsePage('bybit','BTC',tf,by([r]),now,1000),/OHLCV/)});
test('OKX wrong confirm',()=>assert.throws(()=>parsePage('okx','BTC',tf,ok([[...row(b-step),'100','0']]),now,300),/CONFIRMATION/));
test('quality gap',()=>{const a=data(600);a.splice(4,1);assert.equal(quality(a,tf,now).status,'DATA_INCOMPLETE')});
test('quality stale',()=>assert.equal(quality(data(600).slice(0,-1),tf,now).status,'DATA_INCOMPLETE'));
test('quality limited warmup',()=>assert.equal(quality(data(282),tf,now).warmup_status,'LIMITED'));
test('quality full',()=>assert.equal(quality(data(600),tf,now).status,'PASS'));
test('clock skew',()=>assert.throws(()=>parseClock('okx',ok([{ts:String(now+60000)}]),now,now),/SKEW/));
test('clock valid',()=>assert.equal(parseClock('bybit',{retCode:0,result:{timeNano:String(BigInt(now)*1000000n)}},now,now),now));
test('instrument rejects derivative',()=>assert.throws(()=>validateInstrument('okx','BTC',ok([{instType:'SWAP',instId:'BTC-USDT',baseCcy:'BTC',quoteCcy:'USDT',state:'live'}])),/IDENTITY/));
test('pandas independent ATR14',()=>assert.ok(Math.abs(indicatorsFromBars(ref.bars).atr14-ref.expected_atr14)<1e-9));
test('all close-only fields are exactly preserved',()=>{const {atr14,...base}=indicatorsFromBars(ref.bars);assert.deepEqual(base,indicators(ref.prices));assert.ok(Number.isFinite(atr14))});
test('ATR constant range',()=>{const bars=Array.from({length:200},(_,i)=>({t:i,o:100,h:103,l:97,c:100,v:0,closed:true}));assert.equal(atr(bars),6)});
test('ATR zero range',()=>{const bars=Array.from({length:200},(_,i)=>({t:i,o:100,h:100,l:100,c:100,v:0,closed:true}));assert.equal(atr(bars),0)});
test('ATR gap up and down with SMA seed and Wilder update',()=>{const b=(t,o,h,l,c)=>({t,o,h,l,c,v:1,closed:true});const bars=[b(0,100,103,97,100),b(1,110,113,109,112),b(2,90,92,88,90),b(3,90,91,89,90)];assert.equal(atr(bars.slice(0,3),3),43/3);assert.ok(Math.abs(atr(bars,3)-((43/3)*2+2)/3)<1e-12)});
test('ATR exact 14-bar seed',()=>{const bars=Array.from({length:14},(_,i)=>({t:i,o:100,h:101+i,l:99,c:100,v:1,closed:true}));assert.equal(atr(bars),8.5)});
test('parsed OHLCV retained for both providers',()=>{const r=row(b-step,100);const expected={t:b-step,o:100,h:101,l:99,c:100,v:1,closed:true};assert.deepEqual(parsePage('bybit','BTC',tf,by([r]),now,1000)[0],expected);assert.deepEqual(parsePage('okx','BTC',tf,ok([[...r,'100','1']]),now,300)[0],expected)});
test('ATR rejects fewer than 14 bars',()=>assert.throws(()=>atr(data(13)),/INVALID_ATR_INPUT/));
test('ATR rejects unclosed bar',()=>{const bars=data(200);bars[199].closed=false;assert.throws(()=>atr(bars),/INVALID_ATR_INPUT/)});
test('ATR rejects malformed high and nonfinite volume',()=>{const bars=data(200);bars[0].h=1;assert.throws(()=>atr(bars),/INVALID_ATR_INPUT/);bars[0].h=101;bars[0].v=NaN;assert.throws(()=>atr(bars),/INVALID_ATR_INPUT/)});
test('ATR does not weaken minimum indicator history',()=>assert.throws(()=>indicatorsFromBars(data(199)),/INVALID_INDICATOR_INPUT/));
const response=x=>new Response(JSON.stringify(x),{status:200});
function mock({failBy=false,weekly=650,daily=650,fourHour=650,failOk=false}={}){const calls=[];const fetcher=async (u)=>{u=new URL(u);calls.push(u);const q=u.searchParams,p=u.hostname.includes('bybit')?'bybit':'okx',a=(q.get('symbol')||q.get('instId')||'BTCUSDT').replace(/-?USDT$/,'');if(failBy&&p==='bybit'||failOk&&p==='okx')return new Response('',{status:400});if(u.pathname.endsWith('/time'))return response(p==='bybit'?{retCode:0,result:{timeNano:String(BigInt(now)*1000000n)}}:ok([{ts:String(now)}]));if(u.pathname.includes('instruments'))return response(p==='bybit'?{retCode:0,result:{category:'spot',list:[{symbol:a+'USDT',baseCoin:a,quoteCoin:'USDT',status:'Trading'}]}}:ok([{instType:'SPOT',instId:a+'-USDT',baseCcy:a,quoteCcy:'USDT',state:'live'}]));const frame=Object.keys(TF).find(k=>TF[k][p==='bybit'?2:3]===(q.get('interval')||q.get('bar')));const s=TF[frame][0],bb=boundary(frame,now),n=frame==='1W'?weekly:frame==='1D'?daily:fourHour,limit=Number(q.get('limit')),cursor=Number(q.get(p==='bybit'?'end':'after')||Infinity);let rr=Array.from({length:n+1},(_,i)=>row(bb-i*s,100+n-i)).filter(r=>p==='bybit'?Number(r[0])<=cursor:Number(r[0])<cursor).slice(0,limit);return response(p==='bybit'?by(rr,a+'USDT'):ok(rr.map(r=>[...r,'100',Number(r[0])===bb?'0':'1'])))};return {fetcher,calls}}
const client=f=>new Client(f,now+100000,()=>now,async()=>{});
test('ATR in all selected timeframe outputs and version',async()=>{const {fetcher}=mock();const req=new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets:['BTC']})});const res=await handler(req,secret,fetcher,()=>now,async()=>{});const x=await res.json();assert.equal(x.indicator_version,INDICATOR_VERSION);assert.equal(x.results[0].frames.length,3);assert.ok(x.results[0].frames.every(f=>f.indicators.atr14===2));assert.equal(x.results[0].market_context.status,'CLASSIFIED')});
test('OKX pagination 3 pages with exclusive cursor',async()=>{const {fetcher,calls}=mock();const x=await client(fetcher).collect('okx','BTC',tf,now);assert.equal(x.pages,3);assert.equal(x.closed_bars,650);assert.equal(x.status,'PASS');assert.ok(calls[1].searchParams.has('after'))});
test('Bybit weekly short history exhaustion',async()=>{const {fetcher,calls}=mock({weekly:282});const x=await client(fetcher).collect('bybit','BTC','1W',now);assert.equal(x.closed_bars,282);assert.equal(x.history_exhausted,true);assert.equal(x.warmup_status,'LIMITED');assert.ok(calls[1].searchParams.has('end'))});
test('fallback entire asset same exchange',async()=>{const {fetcher}=mock({failBy:true});const x=await analyzeAsset(client(fetcher),'BTC');assert.equal(x.exchange,'okx');assert.equal(x.frames.length,3);assert.equal(x.provider_attempts.length,2);assert.equal(x.market_context.status,'CLASSIFIED');assert.ok(x.market_context.regime)});
test('both fail closed',async()=>{const {fetcher}=mock({failBy:true,failOk:true});const x=await analyzeAsset(client(fetcher),'BTC');assert.equal(x.exchange,null);assert.equal(x.market_context.regime,null);assert.equal(x.frames.length,0)});
test('limited warmup preserves descriptive context',async()=>{const {fetcher}=mock({weekly:282});const x=await analyzeAsset(client(fetcher),'BTC');assert.equal(x.exchange,'bybit');assert.equal(x.market_context.status,'CLASSIFIED');assert.equal(x.history_quality,'LIMITED')});
test('HTTP 429 retry',async()=>{let n=0;const c=client(async()=>++n===1?new Response('',{status:429}):response({ok:true}));assert.deepEqual(await c.request('bybit','/v5/market/time'),{ok:true});assert.equal(n,2)});
test('unauthorized request no network',async()=>{const r=await handler(new Request('https://example.test',{method:'POST'}),secret,()=>{throw Error('unexpected')});assert.equal(r.status,401)});
test('invalid asset no network',async()=>{const r=await handler(new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets:['FAKE']})}),secret,()=>{throw Error('unexpected')});assert.equal(r.status,400)});
test('all six assets fixture',async()=>{const {fetcher}=mock();const c=client(fetcher);for(const a of ASSETS){const x=await analyzeAsset(c,a);assert.equal(x.asset,a);assert.equal(x.exchange,'bybit');assert.equal(x.quality_status,'PASS');assert.equal(x.frames.length,3)}});
test('six-asset handler read-only envelope',async()=>{const {fetcher}=mock();let active=0,max=0;const f=async (...args)=>{active++;max=Math.max(max,active);await Promise.resolve();try{return await fetcher(...args)}finally{active--}};const req=new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets:ASSETS})});const r=await handler(req,secret,f,()=>now,async()=>{});assert.equal(r.status,200);const x=await r.json();assert.equal(x.auto_trade,false);assert.equal(x.portfolio_mutation,false);assert.equal(x.production_activation,false);assert.equal(x.results.length,6);assert.ok(x.results.every(a=>a.quality_status==='PASS'&&a.market_context.status==='CLASSIFIED'));assert.equal(max,2)});
test('retry exhaustion fails closed',async()=>{let n=0;const c=client(async()=>{n++;return new Response('',{status:429})});await assert.rejects(c.request('bybit','/v5/market/time'),/HTTP_429/);assert.equal(n,2)});
test('one primary timeframe fails -> entire asset re-fetched',async()=>{const {fetcher,calls}=mock();const x=await analyzeAsset(client(async(u,...args)=>{if(new URL(u).hostname.includes('bybit')&&new URL(u).searchParams.get('interval')==='D')return new Response('',{status:400});return fetcher(u,...args)}),'BTC');assert.equal(x.exchange,'okx');assert.equal(x.frames.length,3);assert.equal(x.provider_attempts[0].status,'DATA_INCOMPLETE');assert.equal(new Set(calls.filter(u=>u.hostname.includes('okx')&&u.searchParams.has('bar')).map(u=>u.searchParams.get('bar'))).size,3)});
test('no provider calls beyond deadline',async()=>{let n=0;const c=new Client(async()=>{n++;return response({})},now+100,()=>now,async()=>{});await assert.rejects(c.request('okx','/api/v5/public/time'),/DEADLINE/);assert.equal(n,0)});

test('DP fingerprint golden SHA-256 canonical bytes',async()=>{
 const bars=[{t:0,o:100,h:101,l:99,c:100,v:1,closed:true},{t:14400000,o:101,h:102,l:100,c:101,v:2,closed:true}];
 assert.equal(await datasetFingerprint('bybit','BTC',tf,bars),'0ac0a7f4e74ac95eb3bb7aadf98e6b2265379bc22fde7a8f8090f68ccab66932');
});
test('DP stable fingerprint despite order and fresh object identities',async()=>{
 const bars=data(600),h=await datasetFingerprint('bybit','BTC',tf,bars);
 assert.equal(await datasetFingerprint('bybit','BTC',tf,bars.map(x=>({...x})).reverse()),h);
 assert.equal(bars[0].t,data(600)[0].t);
});
test('DP every OHLCV modification changes hash',async()=>{
 const bars=data(600),h=await datasetFingerprint('bybit','BTC',tf,bars);
 for(const key of ['o','h','l','c','v']){
  const copy=bars.map(x=>({...x}));copy[20][key]+=0.25;
  assert.notEqual(await datasetFingerprint('bybit','BTC',tf,copy),h,key);
 }
 assert.notEqual(await datasetFingerprint('bybit','BTC',tf,bars.slice(1)),h);
 assert.notEqual(await datasetFingerprint('bybit','BTC',tf,bars.map(x=>({...x,t:x.t-step}))),h);
});
test('DP identity binds exchange, asset and timeframe',async()=>{
 const bars=data(600),h=await datasetFingerprint('bybit','BTC',tf,bars);
 assert.notEqual(await datasetFingerprint('okx','BTC',tf,bars),h);
 assert.notEqual(await datasetFingerprint('bybit','ETH',tf,bars),h);
 const single=[{t:0,o:100,h:101,l:99,c:100,v:1,closed:true}];
 assert.notEqual(await datasetFingerprint('bybit','BTC','1D',single),await datasetFingerprint('bybit','BTC','4H',single));
});
test('DP forming bar excluded from fingerprint and actual collection',async()=>{
 const bars=data(600),forming={...bars.at(-1),t:b,closed:false};
 assert.equal(await datasetFingerprint('bybit','BTC',tf,[...bars,forming]),await datasetFingerprint('bybit','BTC',tf,bars));
 const {fetcher}=mock();const c=client(fetcher),first=await c.collect('bybit','BTC',tf,now);
 const altered=client(async(...args)=>{const response=await fetcher(...args);if(!new URL(args[0]).pathname.endsWith('/kline'))return response;const x=await response.json();for(const r of x.result.list)if(Number(r[0])===b){r[2]='100000';r[5]='9999'}return new Response(JSON.stringify(x))});
 const second=await altered.collect('bybit','BTC',tf,now);
 assert.equal(first.provenance.dataset_fingerprint,second.provenance.dataset_fingerprint);assert.deepEqual(first.indicators,second.indicators);
});
test('DP rejects invalid normalized data',async()=>{
 const bars=data(200);
 await assert.rejects(datasetFingerprint('bybit','BTC',tf,[...bars,bars[0]]),/INVALID/);
 await assert.rejects(datasetFingerprint('bybit','BTC',tf,bars.map((x,i)=>i===1?{...x,v:NaN}:x)),/INVALID/);
 await assert.rejects(datasetFingerprint('bybit','BTC',tf,[]),/EMPTY/);
});
test('DP repeated indicators exactly identical and reference tolerance retained',()=>{
 const bars=data(600);assert.deepEqual(indicatorsFromBars(bars),indicatorsFromBars(bars.map(x=>({...x}))));
 assert.ok(Math.abs(indicatorsFromBars(ref.bars).atr14-ref.expected_atr14)<1e-9);
});
test('DP deterministic analysis ID includes configuration and engine version',async()=>{
 const frames=await Promise.all(Object.keys(TF).map(async tf=>({tf,dataset_fingerprint:await datasetFingerprint('bybit','BTC',tf,data(600,tf))})));
 const id=await deterministicAnalysisId('bybit','BTC',frames);
 assert.match(id,/^ta-analysis-sha256-v1:[a-f0-9]{64}$/);
 assert.equal(await deterministicAnalysisId('bybit','BTC',[...frames].reverse()),id);
 assert.notEqual(await deterministicAnalysisId('bybit','BTC',frames,'other-engine'),id);
 assert.notEqual(await deterministicAnalysisId('bybit','BTC',frames,INDICATOR_VERSION,{...INDICATOR_CONFIG,version:'other-config'}),id);
 assert.notEqual(await deterministicAnalysisId('bybit','BTC',frames,INDICATOR_VERSION,{...INDICATOR_CONFIG,atr_period:15}),id);
 assert.notEqual(await deterministicAnalysisId('bybit','BTC',frames.map((x,i)=>i===0?{...x,dataset_fingerprint:'a'.repeat(64)}:x)),id);
 await assert.rejects(deterministicAnalysisId('bybit','BTC',frames.slice(1)),/INVALID/);
});
test('DP selected frames carry source temporal and quality provenance',async()=>{
 const {fetcher}=mock({weekly:282});const x=await analyzeAsset(client(fetcher),'BTC');
 assert.ok(x.analysis_id);assert.equal(x.selection_provenance.selected_provider,'bybit');assert.equal(x.selection_provenance.fallback_used,false);
 for(const f of x.frames){
  const p=f.provenance;assert.match(p.dataset_fingerprint,/^[a-f0-9]{64}$/);assert.equal(p.market_source.instrument,'BTCUSDT');assert.equal(p.market_source.provider_hostname,'api.bybit.com');assert.equal(p.market_source.source_api_endpoint,'https://api.bybit.com/v5/market/kline');
  assert.equal(p.market_source.timeframe,f.tf);assert.equal(p.temporal.exchange_snapshot_at,new Date(now).toISOString());assert.equal(p.temporal.collected_at,new Date(now).toISOString());assert.equal(p.temporal.timeframe_duration_ms,TF[f.tf][0]);assert.equal(Date.parse(f.last_close)-Date.parse(p.temporal.last_open),TF[f.tf][0]);assert.equal(p.temporal.freshness_status,'LATEST_CLOSED_PRESENT');assert.equal(p.minimum_history_met,true);assert.equal(p.indicator_engine_version,INDICATOR_VERSION);
  assert.equal('bars' in f,false);
 }
 assert.equal(x.frames[0].warmup_status,'LIMITED');assert.equal(x.market_context.status,'CLASSIFIED');assert.equal(x.history_quality,'LIMITED');
 const y=await analyzeAsset(client(fetcher),'BTC');assert.equal(y.analysis_id,x.analysis_id);
});
test('DP fallback no mixing and failed gates have no analysis identity',async()=>{
 const x=await analyzeAsset(client(mock({failBy:true}).fetcher),'BTC');
 assert.equal(x.selection_provenance.fallback_used,true);assert.ok(x.analysis_id);assert.ok(x.frames.every(f=>f.provenance.market_source.provider==='okx'));
 const y=await analyzeAsset(client(mock({failBy:true,failOk:true}).fetcher),'BTC');
 assert.equal(y.analysis_id,null);assert.equal(y.selection_provenance.selected_provider,null);assert.equal(y.selection_provenance.fallback_attempted,true);
});
test('DP invalid dataset does not receive calculation fingerprint',async()=>{
 const x=await client(mock({weekly:199}).fetcher).collect('bybit','BTC','1W',now);
 assert.equal(x.status,'DATA_INCOMPLETE');assert.equal(x.provenance.dataset_fingerprint,null);assert.equal(x.provenance.minimum_history_met,false);assert.equal(x.indicators,null);
});

import {verifyChartConsistency} from './openmarket_consistency.ts';
const omIntervals={'1W':'1w','1D':'1d','4H':'4h'};
async function chartFixture(opts={}){
 const analysis=await analyzeAsset(client(mock(opts).fetcher),'BTC');
 const venue=analysis.exchange==='okx'?'OKEX':'BYBIT_SPOT';
 const workspace={workspaceId:'fixture',version:1,panes:Object.keys(TF).map((tf,chartIndex)=>({chartIndex,exchange:venue,symbol:analysis.instrument,interval:omIntervals[tf]}))};
 const stamp=new Date(now).toISOString();
 const evidence=workspace.panes.map((pane,i)=>{
  const tf=Object.keys(TF)[i],n=tf==='1W'?(opts.weekly??650):650;
  return {...pane,workspaceId:'fixture',workspaceVersion:1,capturedAt:stamp,source:'LIVE_CHART_READ',replay:false,transformations:[],volumeUnit:'BASE',candles:data(n,tf).map(x=>[x.t,x.o,x.h,x.l,x.c,x.v])};
 });
 return {analysis,workspace,evidence,stamp,verify:(w=workspace,after=w,e=evidence,t=stamp)=>verifyChartConsistency(analysis,w,after,e,t)};
}
test('OM exact selected input fingerprints for all three frames',async()=>{
 const x=await chartFixture();const v=await x.verify();assert.equal(v.status,'PASS');assert.equal(v.chart_annotations_allowed,false);assert.equal(v.indicator_display_parity,'NOT_VERIFIED');assert.ok(v.frames.every(f=>f.matched_bars===650));
});
test('OM live workspace shape Binance 4h and 1d fails exchange and weekly coverage',async()=>{
 const x=await chartFixture();const w={...x.workspace,panes:[{chartIndex:0,exchange:'BINANCE',symbol:'BTCUSDT',interval:'4h'},{chartIndex:1,exchange:'BINANCE',symbol:'BTCUSDT',interval:'1d'}]};
 const v=await x.verify(w,w,[]);assert.equal(v.status,'FAIL');assert.equal(v.chart_annotations_allowed,false);assert.deepEqual(v.frames.map(f=>f.reason),['MISSING_TIMEFRAME','MARKET_IDENTITY_MISMATCH','MARKET_IDENTITY_MISMATCH']);
});
test('OM Bybit derivatives and wrong symbol fail despite same base',async()=>{
 const x=await chartFixture();for(const patch of [{exchange:'BYBIT'},{symbol:'ETHUSDT'}]){
 const w={...x.workspace,panes:x.workspace.panes.map((p,i)=>i===1?{...p,...patch}:p)};assert.equal((await x.verify(w,w)).status,'FAIL');}
});
test('OM fallback OKX spot must match all panes',async()=>{
 const x=await chartFixture({failBy:true});assert.equal((await x.verify()).status,'PASS');
 const w={...x.workspace,panes:x.workspace.panes.map((p,i)=>i===0?{...p,exchange:'BYBIT_SPOT',symbol:'BTCUSDT'}:p)};
 assert.equal((await x.verify(w,w)).status,'FAIL');
});
test('OM live chart absent or 300-bar cap cannot certify exact inputs',async()=>{
 const x=await chartFixture();assert.equal((await x.verify(x.workspace,x.workspace,[])).status,'NOT_VERIFIED');
 const e=x.evidence.map(y=>({...y,candles:y.candles.slice(-300)}));const v=await x.verify(x.workspace,x.workspace,e);
 assert.equal(v.status,'NOT_VERIFIED');assert.equal(v.chart_annotations_allowed,false);assert.ok(v.frames.every(f=>f.reason==='INCOMPLETE_EXACT_INPUT_WINDOW'));
});
test('OM a single changed closed candle fails exact fingerprint',async()=>{
 const x=await chartFixture();const e=x.evidence.map((y,i)=>i!==1?y:{...y,candles:y.candles.map((r,j)=>j===50?r.map((n,k)=>k===5?n+1:n):r)});
 const v=await x.verify(x.workspace,x.workspace,e);assert.equal(v.status,'FAIL');assert.equal(v.frames[1].reason,'DATASET_FINGERPRINT_MISMATCH');
});
test('OM forming bar is excluded and older extra bar ignored',async()=>{
 const x=await chartFixture();const e=x.evidence.map((y,i)=>{const tf=Object.keys(TF)[i],s=TF[tf][0],r=y.candles[0];return {...y,candles:[[r[0]-s,100,101,99,100,1],...y.candles,[boundary(tf,now),100,101,99,100,999]]}});
 assert.equal((await x.verify(x.workspace,x.workspace,e)).status,'PASS');
});
test('OM invalid gap duplicate timestamp and alignment rejected',async()=>{
 const x=await chartFixture();for(const alter of [r=>[...r.slice(0,10),...r.slice(11)],r=>[r[0],...r],r=>r.map((v,i)=>i===0?[v[0]+1,...v.slice(1)]:v)]){
 const e=x.evidence.map((y,i)=>i===0?{...y,candles:alter(y.candles)}:y);assert.equal((await x.verify(x.workspace,x.workspace,e)).status,'FAIL');}
});
test('OM workspace version change or evidence bound to another pane fails',async()=>{
 const x=await chartFixture();assert.equal((await x.verify(x.workspace,{...x.workspace,version:2})).status,'FAIL');
 const e=x.evidence.map((y,i)=>i===0?{...y,workspaceId:'other'}:y);assert.equal((await x.verify(x.workspace,x.workspace,e)).status,'FAIL');
});
test('OM replay transforms non-chart source and unknown volume units fail closed',async()=>{
 const x=await chartFixture();for(const patch of [{replay:true},{transformations:['normalize']},{source:'POINTS_API'},{volumeUnit:'UNKNOWN'}]){
 const e=x.evidence.map((y,i)=>i===0?{...y,...patch}:y);const v=await x.verify(x.workspace,x.workspace,e);assert.notEqual(v.status,'PASS');assert.equal(v.chart_annotations_allowed,false);}
});
test('OM stale snapshot crossing candle boundary cannot certify current chart',async()=>{
 const x=await chartFixture();const v=await x.verify(x.workspace,x.workspace,x.evidence,new Date(now+86400000).toISOString());assert.equal(v.status,'FAIL');
});
test('OM limited history exact parity does not change classification gate',async()=>{
 const x=await chartFixture({weekly:282});assert.equal((await x.verify()).status,'PASS');assert.equal(x.analysis.history_quality,'LIMITED');assert.equal(x.analysis.market_context.status,'CLASSIFIED');
});
test('OM no valid selected analysis returns not verified',async()=>{
 const a=await analyzeAsset(client(mock({failBy:true,failOk:true}).fetcher),'BTC');const w={workspaceId:'fixture',version:1,panes:[]};
 const v=await verifyChartConsistency(a,w,w,[],new Date(now).toISOString());assert.equal(v.status,'NOT_VERIFIED');assert.equal(v.chart_annotations_allowed,false);
});

import {collectManualAnalysisEvidence,verifyAnalysisInputs,assessVisualization} from './visualization_layer.ts';
async function vizFixture(opts={},n=179){
 const {analysis,inputs}=await collectManualAnalysisEvidence('BTC',mock(opts).fetcher,()=>now,async()=>{});
 const workspace={workspaceId:'free',version:27,panes:[{chartIndex:0,exchange:analysis.exchange==='okx'?'OKEX':'BYBIT_SPOT',symbol:analysis.instrument,interval:'4h'},{chartIndex:1,exchange:analysis.exchange==='okx'?'OKEX':'BYBIT_SPOT',symbol:analysis.instrument,interval:'1d'}]};
 const stamp=new Date(now).toISOString();
 const evidence=workspace.panes.map(p=>({...p,workspaceId:'free',workspaceVersion:27,capturedAt:stamp,source:'LIVE_CHART_READ',replay:false,transformations:[],volumeUnit:'BASE',candles:(inputs.find(x=>x.tf===(p.interval==='4h'?'4H':'1D'))?.bars??[]).slice(-(p.interval==='1d'&&n===179?29:n)).map(b=>[b.t,b.o,b.h,b.l,b.c,b.v])}));
 return {analysis,inputs,workspace,evidence,stamp,verify:(w=workspace,after=w,e=evidence,t=stamp,i=inputs,a=analysis)=>assessVisualization(a,i,w,after,e,t)};
}
test('VIZ manual capture reproduces all three exact windows and indicators',async()=>{
 const x=await vizFixture({weekly:282});const v=await x.verify();
 assert.equal(v.analysis_integrity.status,'PASS');assert.equal(v.analysis_integrity.market_context.status,'CLASSIFIED');
 assert.deepEqual(v.analysis_integrity.frames.map(f=>f.bars),[282,650,650]);
 assert.ok(x.inputs.every(x=>Object.isFrozen(x)&&Object.isFrozen(x.bars)&&x.bars.every(Object.isFrozen)));
});
test('VIZ free-plan exact partial match is sample only not full MTF or permission',async()=>{
 const x=await vizFixture();const v=await x.verify();assert.equal(v.visualization.configuration_status,'MATCH');assert.equal(v.visualization.status,'SAMPLE_MATCH_ONLY');
 assert.deepEqual(v.visualization.frames.map(f=>[f.tf,f.status,f.matched_bars]),[['1W','NOT_DISPLAYED',0],['1D','SAMPLE_MATCH_ONLY',29],['4H','SAMPLE_MATCH_ONLY',179]]);
 assert.equal(v.full_mtf_chart_parity,'NOT_VERIFIED');assert.equal(v.chart_annotations_allowed,false);
 assert.equal(v.visualization.indicator_display_parity,'NOT_VERIFIED');
});
test('VIZ exact displayed full windows still not all-frame parity',async()=>{
 const x=await vizFixture({},650);const v=await x.verify();assert.equal(v.visualization.status,'DISPLAYED_WINDOWS_MATCH');assert.equal(v.chart_annotations_allowed,false);assert.equal(v.full_mtf_chart_parity,'NOT_VERIFIED');
 const old=await verifyChartConsistency(x.analysis,x.workspace,x.workspace,x.evidence,x.stamp);assert.equal(old.status,'FAIL');assert.equal(old.chart_annotations_allowed,false);
});
test('VIZ no chart tab is independent of reproduced analysis',async()=>{
 const x=await vizFixture();const v=await x.verify(x.workspace,x.workspace,[]);assert.equal(v.analysis_integrity.status,'PASS');assert.equal(v.visualization.status,'NOT_VERIFIED');assert.equal(v.chart_annotations_allowed,false);
});
test('VIZ unavailable original windows cannot be substituted by chart samples',async()=>{
 const x=await vizFixture();const v=await x.verify(x.workspace,x.workspace,x.evidence,x.stamp,x.inputs.slice(1));assert.equal(v.analysis_integrity.status,'NOT_VERIFIED');assert.equal(v.visualization.status,'NOT_VERIFIED');
});
test('VIZ mutated original OHLCV or indicator output fails reproduction',async()=>{
 const x=await vizFixture();const i=x.inputs.map((z,j)=>j?z:{...z,bars:z.bars.map((b,k)=>k?b:{...b,v:b.v+1})});assert.equal((await verifyAnalysisInputs(x.analysis,i)).status,'FAIL');
 const a=structuredClone(x.analysis);a.frames[0].indicators.atr14+=1;assert.equal((await verifyAnalysisInputs(a,x.inputs)).status,'FAIL');
});
test('VIZ tampered analysis id or mixed provenance fails reproduction',async()=>{
 const x=await vizFixture();assert.equal((await verifyAnalysisInputs({...x.analysis,analysis_id:'fake'},x.inputs)).status,'FAIL');
 const i=x.inputs.map((z,j)=>j?z:{...z,provider:'okx'});assert.equal((await verifyAnalysisInputs(x.analysis,i)).status,'FAIL');
});
test('VIZ duplicate or forming original input fails closed',async()=>{
 const x=await vizFixture();assert.equal((await verifyAnalysisInputs(x.analysis,[...x.inputs,x.inputs[0]])).status,'FAIL');
 const i=x.inputs.map((z,j)=>j?z:{...z,bars:z.bars.map((b,k)=>k?b:{...b,closed:false})});assert.equal((await verifyAnalysisInputs(x.analysis,i)).status,'FAIL');
});
test('VIZ a changed chart close or volume rejects sample matching',async()=>{
 const x=await vizFixture();for(const field of [4,5]){
 const e=x.evidence.map((z,j)=>j?z:{...z,candles:z.candles.map((r,k)=>k?r:r.map((v,i)=>i===field?v+0.5:v))});const v=await x.verify(x.workspace,x.workspace,e);assert.equal(v.visualization.status,'FAIL');assert.equal(v.analysis_integrity.status,'PASS');}
});
test('VIZ gap duplicate timestamp and latest missing fail closed',async()=>{
 const x=await vizFixture();for(const alter of [r=>[...r.slice(0,2),...r.slice(3)],r=>[r[0],...r]]){
 const e=x.evidence.map((z,j)=>j?z:{...z,candles:alter(z.candles)});assert.equal((await x.verify(x.workspace,x.workspace,e)).visualization.status,'FAIL');}
 const e=x.evidence.map((z,j)=>j?z:{...z,candles:z.candles.slice(0,-1)});assert.equal((await x.verify(x.workspace,x.workspace,e)).visualization.status,'NOT_VERIFIED');
});
test('VIZ forming candles excluded but malformed timestamps rejected',async()=>{
 const x=await vizFixture();const e=x.evidence.map((z,j)=>j?z:{...z,candles:[...z.candles,[boundary('4H',now),100,101,99,100,777]]});
 assert.equal((await x.verify(x.workspace,x.workspace,e)).visualization.status,'SAMPLE_MATCH_ONLY');
 e[0].candles.at(-1)[0]+=1;assert.equal((await x.verify(x.workspace,x.workspace,e)).visualization.status,'FAIL');
});
test('VIZ no points API, replay, transforms, wrong workspace or volume ambiguity',async()=>{
 const x=await vizFixture();for(const patch of [{source:'POINTS_API'},{replay:true},{transformations:['USD']},{workspaceVersion:26},{volumeUnit:'UNKNOWN'}]){
 const e=x.evidence.map((z,j)=>j?z:{...z,...patch});const v=await x.verify(x.workspace,x.workspace,e);assert.notEqual(v.visualization.status,'SAMPLE_MATCH_ONLY');assert.equal(v.chart_annotations_allowed,false);}
});
test('VIZ workspace changed or invalid pane profile fails independently',async()=>{
 const x=await vizFixture();assert.equal((await x.verify(x.workspace,{...x.workspace,version:28})).visualization.status,'FAIL');
 const w={...x.workspace,panes:x.workspace.panes.map(p=>({...p,chartIndex:0}))};assert.equal((await x.verify(w,w)).visualization.status,'FAIL');
});
test('VIZ selected OKX fallback not allowed on Bybit display',async()=>{
 const x=await vizFixture({failBy:true});assert.ok(x.inputs.every(z=>z.provider==='okx'));assert.equal((await x.verify()).visualization.status,'SAMPLE_MATCH_ONLY');
 const w={...x.workspace,panes:x.workspace.panes.map(p=>({...p,exchange:'BYBIT_SPOT',symbol:'BTCUSDT'}))};
 const v=await x.verify(w,w);assert.equal(v.analysis_integrity.status,'PASS');assert.equal(v.visualization.status,'FAIL');
});
test('VIZ partial primary attempt discarded after fallback',async()=>{
 const {fetcher}=mock();const selective=async u=>{const url=new URL(u);if(url.hostname.includes('bybit')&&url.searchParams.get('interval')==='D')return new Response('',{status:400});return fetcher(u)};
 const x=await collectManualAnalysisEvidence('BTC',selective,()=>now,async()=>{});assert.equal(x.analysis.exchange,'okx');assert.equal(x.inputs.length,3);assert.ok(x.inputs.every(z=>z.provider==='okx'));assert.equal((await verifyAnalysisInputs(x.analysis,x.inputs)).status,'PASS');
});
test('VIZ no successful provider yields no transient evidence',async()=>{
 const x=await collectManualAnalysisEvidence('BTC',mock({failBy:true,failOk:true}).fetcher,()=>now,async()=>{});assert.deepEqual(x.inputs,[]);assert.equal((await verifyAnalysisInputs(x.analysis,x.inputs)).status,'NOT_VERIFIED');
});
test('VIZ stale snapshot fails display but not historical reproduction',async()=>{
 const x=await vizFixture();const v=await x.verify(x.workspace,x.workspace,x.evidence,new Date(now+86400000).toISOString());assert.equal(v.analysis_integrity.status,'PASS');assert.equal(v.visualization.status,'FAIL');
});
test('VIZ HTTP handler retains response contract no raw dataset export',async()=>{
 const req=new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets:['BTC']})});const res=await handler(req,secret,mock().fetcher,()=>now,async()=>{});const a=await res.json();
 assert.equal(res.status,200);assert.equal('inputs' in a,false);assert.equal('inputs' in a.results[0],false);assert.ok(a.results[0].frames.every(f=>!('bars' in f)&&!('candles' in f)));
});

import {independentIndicators,compareNumerical} from './numerical_reference.ts';
import {runIntegrityDiagnostic,verifyNumericalEvidence} from './integrity_diagnostic.ts';
test('INTEGRITY independent finite sums agree with pandas on all nine fields',()=>{const expected={...ref.expected,atr14:ref.expected_atr14};assert.equal(compareNumerical(expected,independentIndicators(ref.bars)).status,'PASS')});
test('INTEGRITY reference handles BTC magnitude and flat RSI',()=>{const bars=ref.bars.map(b=>({...b,o:b.o*400,h:b.h*400,l:b.l*400,c:b.c*400}));assert.equal(compareNumerical(indicatorsFromBars(bars),independentIndicators(bars)).status,'PASS');const flat=data(200).map(b=>({...b,o:100,h:100,l:100,c:100}));assert.equal(independentIndicators(flat).rsi14,50);assert.equal(independentIndicators(flat).atr14,0)});
test('INTEGRITY reference detects changed result',()=>{const expected=independentIndicators(ref.bars);assert.equal(compareNumerical({...expected,ema200:expected.ema200+1},expected).status,'FAIL')});
test('INTEGRITY limited weekly input reproduces and classifies descriptively',async()=>{const d=await runIntegrityDiagnostic(mock({weekly:282}).fetcher,()=>now,async()=>{});assert.equal(d.integrity.status,'PASS');assert.equal(d.integrity.independent_numerical.frames.length,3);assert.ok(d.integrity.independent_numerical.frames.every(f=>f.checks.length===9&&f.checks.every(c=>c.status==='PASS')));assert.equal(d.results[0].history_quality,'LIMITED');assert.equal(d.results[0].market_context.status,'CLASSIFIED');assert.equal(d.integrity.raw_ohlcv_exported,false);assert.equal(d.integrity.chart_annotations_allowed,false)});
test('INTEGRITY missing or tampered captured data cannot pass',async()=>{const x=await vizFixture();assert.equal((await verifyNumericalEvidence({...x,inputs:x.inputs.slice(1)})).status,'NOT_VERIFIED');const a=structuredClone(x.analysis);a.frames[0].indicators.ema20+=1;assert.equal((await verifyNumericalEvidence({analysis:a,inputs:x.inputs})).status,'FAIL')});
test('INTEGRITY fallback retains only selected provider',async()=>{const d=await runIntegrityDiagnostic(mock({failBy:true}).fetcher,()=>now,async()=>{});assert.equal(d.results[0].exchange,'okx');assert.equal(d.integrity.status,'PASS')});
test('INTEGRITY failed provider gate is not numerical pass',async()=>{const d=await runIntegrityDiagnostic(mock({failBy:true,failOk:true}).fetcher,()=>now,async()=>{});assert.equal(d.integrity.status,'NOT_VERIFIED');assert.equal(d.integrity.independent_numerical.frames.length,0)});
test('INTEGRITY HTTP auth and single-asset opt in',async()=>{let calls=0;const cb=async(...args)=>{calls++;return runIntegrityDiagnostic(...args)};const invoke=(body,token=secret,method='POST')=>handler(new Request('https://example.test',{method,headers:{'x-fwios-probe-token':token},body:JSON.stringify(body)}),secret,mock().fetcher,()=>now,async()=>{},cb);assert.equal((await invoke({assets:['BTC'],diagnostic:'integrity'},'bad')).status,401);for(const b of [{assets:['FAKE'],diagnostic:'integrity'},{assets:['BTC','ETH'],diagnostic:'integrity'},{assets:['BTC'],diagnostic:'unknown'},{assets:['BTC'],diagnostic:'integrity',extra:1}])assert.equal((await invoke(b)).status,400);assert.equal(calls,0);const normal=await (await invoke({assets:['BTC']})).json();assert.equal(normal.mode,'MANUAL_TECHNICAL_ANALYSIS_DRAFT');assert.equal('integrity' in normal,false);const d=await (await invoke({assets:['BTC'],diagnostic:'integrity'})).json();assert.equal(d.mode,'MANUAL_BTC_INTEGRITY_DIAGNOSTIC');assert.equal(d.integrity.status,'PASS');assert.equal('inputs' in d,false);assert.equal(calls,1)});


test('Phase 5.8 all six assets authenticated single-asset diagnostic',async()=>{
 for(const asset of ASSETS){
  const {fetcher,calls}=mock();
  const res=await handler(new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets:[asset],diagnostic:'integrity'})}),secret,fetcher,()=>now,async()=>{},runIntegrityDiagnostic);
  assert.equal(res.status,200);
  const d=await res.json(),a=d.results[0];
  assert.equal(d.mode,asset==='BTC'?'MANUAL_BTC_INTEGRITY_DIAGNOSTIC':'MANUAL_ASSET_INTEGRITY_DIAGNOSTIC');
  assert.equal(d.results.length,1);assert.equal(a.asset,asset);assert.equal(a.instrument,asset+'USDT');
  assert.equal(a.quality_status,'PASS');assert.equal(d.integrity.status,'PASS');
  assert.equal(d.integrity.exact_input_reproduction.frames.length,3);
  assert.equal(d.integrity.independent_numerical.frames.length,3);
  assert.ok(d.integrity.independent_numerical.frames.every(f=>f.checks.length===9&&f.checks.every(c=>c.status==='PASS')));
  assert.equal(a.market_context.status,'CLASSIFIED');assert.equal(a.schema_version,'ta-context-v2');
  assert.equal(d.auto_trade,false);assert.equal(d.database_mutation,false);assert.equal(d.production_activation,false);
  assert.equal(d.integrity.raw_ohlcv_exported,false);assert.equal(d.integrity.raw_ohlcv_persisted,false);
  assert.equal('inputs' in d,false);assert.equal('bars' in a,false);
  assert.ok(calls.filter(u=>u.searchParams.has('symbol')).every(u=>u.searchParams.get('symbol')===asset+'USDT'));
 }
});
test('Phase 5.8 non-BTC limited history and full-asset fallback remain fail closed',async()=>{
 const d=await runIntegrityDiagnostic(mock({failBy:true,weekly:282}).fetcher,()=>now,async()=>{},'HBAR');
 assert.equal(d.results[0].asset,'HBAR');assert.equal(d.results[0].exchange,'okx');assert.equal(d.results[0].instrument,'HBAR-USDT');
 assert.equal(d.integrity.status,'PASS');assert.equal(d.results[0].market_context.status,'CLASSIFIED');
 assert.equal(d.results[0].history_quality,'LIMITED');
 const e=await runIntegrityDiagnostic(mock({failBy:true,failOk:true}).fetcher,()=>now,async()=>{},'ETH');
 assert.equal(e.integrity.status,'NOT_VERIFIED');assert.equal(e.results[0].market_context.regime,null);
});



import {classifyContext,CONTEXT_VERSION} from './mtf_classifier.ts';
const mtfBull={close:120,ema20:110,ema50:100,ema200:90,rsi14:55,macd:3,macd_signal:2,macd_histogram:1,atr14:5};
const mtfBear={close:80,ema20:90,ema50:100,ema200:110,rsi14:45,macd:-3,macd_signal:-2,macd_histogram:-1,atr14:5};
const mtfFlat={close:100,ema20:100,ema50:100,ema200:100,rsi14:50,macd:0,macd_signal:0,macd_histogram:0,atr14:0};
async function contextFixture(values=[mtfBull,mtfBull,mtfBull],opts={}){
 const analysis=await analyzeAsset(client(mock(opts).fetcher),'BTC');
 const selected={exchange:analysis.exchange,instrument:analysis.instrument,status:analysis.quality_status,
   exchange_asof:analysis.frames[0].provenance.temporal.exchange_snapshot_at,frames:structuredClone(analysis.frames)};
 selected.frames.forEach((f,i)=>{f.indicators={...values[i]}});
 return {analysis,selected,run:()=>classifyContext('BTC',selected,analysis.analysis_id)};
}
for(const [name,values,regime,tactical,timing,confirmation] of [
 ['bull',[mtfBull,mtfBull,mtfBull],'BULLISH','TREND_CONTINUATION','BULLISH','BULLISH_CONFIRMATION'],
 ['bear',[mtfBear,mtfBear,mtfBear],'BEARISH','TREND_CONTINUATION','BEARISH','BEARISH_CONFIRMATION'],
 ['recovery',[mtfBear,mtfBull,mtfBull],'BEARISH','POTENTIAL_RECOVERY','BULLISH','NO_CONFIRMED_SETUP'],
 ['pullback',[mtfBull,mtfBear,mtfBear],'BULLISH','POTENTIAL_PULLBACK','BEARISH','NO_CONFIRMED_SETUP'],
 ['recovery with contrary timing',[mtfBear,mtfBull,mtfBear],'BEARISH','POTENTIAL_RECOVERY','BEARISH','NO_CONFIRMED_SETUP'],
 ['flat',[mtfFlat,mtfFlat,mtfFlat],'NEUTRAL','MIXED_OR_NEUTRAL','NEUTRAL','NO_CONFIRMED_SETUP']
])test('context hierarchy '+name,async()=>{
 const x=await contextFixture(values),v=x.run();
 assert.equal(v.status,'CLASSIFIED');assert.equal(v.framework_version,CONTEXT_VERSION);
 assert.equal(v.regime,regime);assert.equal(v.tactical_setup,tactical);assert.equal(v.timing,timing);assert.equal(v.confirmation,confirmation);
});
for(const [name,patch,reason] of [
 ['missing frame',s=>s.frames.pop(),'INVALID_SELECTED_IDENTITY_OR_TIMEFRAMES'],
 ['duplicate frame',s=>s.frames[1].tf='1W','MISSING_DUPLICATE_OR_INVALID_TIMEFRAME'],
 ['bad quality',s=>s.frames[1].status='DATA_INCOMPLETE','MISSING_DUPLICATE_OR_INVALID_TIMEFRAME'],
 ['below minimum',s=>s.frames[0].closed_bars=199,'MINIMUM_OR_INVALID_HISTORY'],
 ['invalid count',s=>s.frames[0].closed_bars=Infinity,'MINIMUM_OR_INVALID_HISTORY'],
 ['mixed provider',s=>s.frames[1].provenance.market_source.provider='okx','INVALID_PROVENANCE_OR_CLOSED_WINDOW'],
 ['wrong instrument',s=>s.frames[1].provenance.market_source.instrument='ETHUSDT','INVALID_PROVENANCE_OR_CLOSED_WINDOW'],
 ['stale',s=>s.frames[2].provenance.temporal.freshness_status='NOT_FRESH','INVALID_PROVENANCE_OR_CLOSED_WINDOW'],
 ['wrong close',s=>s.frames[2].last_close='2026-12-01T00:00:00.000Z','INVALID_PROVENANCE_OR_CLOSED_WINDOW'],
 ['missing digest',s=>s.frames[0].provenance.dataset_fingerprint=null,'INVALID_PROVENANCE_OR_CLOSED_WINDOW'],
 ['bad indicator',s=>s.frames[1].indicators.rsi14=NaN,'INVALID_INDICATOR_INPUT'],
 ['bad EMA200',s=>s.frames[0].indicators.ema200=NaN,'INVALID_INDICATOR_INPUT'],
 ['RSI outside range',s=>s.frames[1].indicators.rsi14=101,'INVALID_INDICATOR_INPUT'],
 ['inconsistent MACD',s=>s.frames[1].indicators.macd_histogram=2,'INVALID_INDICATOR_INPUT'],
 ['negative ATR',s=>s.frames[2].indicators.atr14=-1,'INVALID_INDICATOR_INPUT']
])test('context hard gate '+name,async()=>{
 const x=await contextFixture();patch(x.selected);const v=x.run();
 assert.equal(v.status,'DATA_INCOMPLETE');assert.equal(v.regime,null);assert.equal(v.confirmation,null);assert.deepEqual(v.frames,[]);assert.equal(v.reason,reason);
});
test('context invalid analysis ID remains fail closed',async()=>{
 const x=await contextFixture();assert.equal(classifyContext('BTC',x.selected,null).status,'DATA_INCOMPLETE');
});
for(const n of [200,257,267,274,280,282,599,600])test('context history boundary '+n,async()=>{
 const x=await contextFixture(undefined,{weekly:n}),v=x.run(),limited=n<600;
 assert.equal(v.status,'CLASSIFIED');assert.equal(v.regime,'BULLISH');
 assert.equal(v.frames[0].ema200_used_for_trend,!limited);assert.equal(v.frames[0].indicator_availability,'AVAILABLE');
 assert.equal(v.frames[0].ema200_quality,limited?'LIMITED':'TARGET_MET');
 assert.equal(v.confirmation,limited?'NO_CONFIRMED_SETUP':'BULLISH_CONFIRMATION');
 assert.equal(x.analysis.frames[0].ema200_seed_weight,Math.pow(199/201,n-200));
 assert.equal(v.warnings.includes('1W:EMA200_WARMUP_LIMITED'),limited);
});
for(const [tf,opts] of [['1D',{daily:599}],['4H',{fourHour:200}]])test('limited shorter frame '+tf,async()=>{
 const x=await contextFixture(undefined,opts),v=x.run(),f=v.frames.find(f=>f.tf===tf);
 assert.equal(v.status,'CLASSIFIED');assert.equal(f.ema200_used_for_trend,false);assert.equal(f.indicator_availability,'AVAILABLE');
 assert.equal(v.confirmation,'NO_CONFIRMED_SETUP');assert.equal(x.analysis.quality_status,'PASS');
});
test('history not exhausted is warning not a gate',async()=>{
 const x=await contextFixture(undefined,{weekly:282});x.selected.frames[0].history_exhausted=false;x.selected.frames[0].history_limit_reached=true;
 const v=x.run();assert.equal(v.status,'CLASSIFIED');assert.ok(v.warnings.includes('1W:HISTORY_TARGET_NOT_MET'));
});
test('seed metadata is produced once and not a classifier gate',async()=>{
 const x=await contextFixture(undefined,{weekly:282});const v=x.run();x.selected.frames[0].ema200_seed_weight=0;
 assert.deepEqual(x.run(),v);
});
test('limited EMA200 value does not affect trend',async()=>{
 const x=await contextFixture([mtfBear,mtfBear,mtfBear],{weekly:282});const v=x.run();
 x.selected.frames[0].indicators.ema200=100000;assert.deepEqual(x.run(),v);
});
test('RSI thresholds, strict alignment and zero ATR',async()=>{
 const x=await contextFixture();assert.equal(x.run().confirmation,'BULLISH_CONFIRMATION');
 x.selected.frames[2].indicators.rsi14=54.999;assert.equal(x.run().frames[2].momentum,'NEUTRAL');assert.equal(x.run().confirmation,'NO_CONFIRMED_SETUP');
 x.selected.frames[2].indicators.rsi14=55;x.selected.frames[2].indicators.close=110;assert.equal(x.run().frames[2].trend,'NEUTRAL');
 x.selected.frames[2].indicators.close=120;x.selected.frames[2].indicators.macd_signal=3;x.selected.frames[2].indicators.macd_histogram=0;
 assert.equal(x.run().frames[2].momentum,'NEUTRAL');
 const y=await contextFixture([mtfBear,mtfBear,mtfBear]);assert.equal(y.run().confirmation,'BEARISH_CONFIRMATION');
 y.selected.frames[2].indicators.rsi14=45.001;assert.equal(y.run().frames[2].momentum,'NEUTRAL');
 const z=await contextFixture();z.selected.frames[2].indicators.atr14=0;
 assert.equal(z.run().frames[2].atr_pct,0);assert.equal(z.run().frames[2].ema_spread_atr,null);assert.equal(z.run().confirmation,'NO_CONFIRMED_SETUP');
});
test('all six historical weekly counts retain context and no duplicated selected frames',async()=>{
 for(const [asset,n] of [['BTC',282],['ETH',282],['XRP',280],['SOL',267],['DOGE',274],['HBAR',257]]){
  const a=await analyzeAsset(client(mock({weekly:n}).fetcher),asset);
  assert.equal(a.quality_status,'PASS');assert.equal(a.history_quality,'LIMITED');assert.equal(a.market_context.status,'CLASSIFIED');
  assert.equal(a.market_context.confirmation,'NO_CONFIRMED_SETUP');assert.equal(a.frames[0].closed_bars,n);
  assert.ok(a.frames.every(f=>f.indicators&&f.context));assert.ok(a.provider_attempts.every(p=>!('frames' in p)&&p.frame_status.every(f=>!('indicators' in f))));
  for(const key of ['mtf_classification','mtf_adaptive_classification','provisional_market_state','market_state'])assert.equal(key in a,false);
 }
});
test('context numerical diagnostic fallback limited history',async()=>{
 const d=await runIntegrityDiagnostic(mock({failBy:true,weekly:257}).fetcher,()=>now,async()=>{},'HBAR');
 assert.equal(d.integrity.status,'PASS');assert.equal(d.results[0].exchange,'okx');assert.equal(d.results[0].market_context.status,'CLASSIFIED');
 assert.equal(d.results[0].market_context.confirmation,'NO_CONFIRMED_SETUP');assert.equal(d.chart_annotations_allowed,false);assert.equal(d.auto_trade,false);
});
test('context both providers fail closed; no selected data or ID',async()=>{
 const a=await analyzeAsset(client(mock({failBy:true,failOk:true}).fetcher),'BTC');
 assert.equal(a.quality_status,'DATA_INCOMPLETE');assert.equal(a.market_context.status,'DATA_INCOMPLETE');assert.equal(a.market_context.regime,null);
 assert.equal(a.analysis_id,null);assert.deepEqual(a.frames,[]);
});

import {buildReasoningPacket,createAnalystHandoff,REASONING_VERSION} from './reasoning_layer.ts';
async function reasoningFixture(options={},assets=['BTC']){
 const res=await handler(new Request('https://example.test',{method:'POST',headers:{'x-fwios-probe-token':secret},body:JSON.stringify({assets})}),secret,mock(options).fetcher,()=>now,async()=>{});
 assert.equal(res.status,200);return await res.json();
}
test('reasoning real v6 schema via mocked collection preserves evidence identity and levels',async()=>{
 const x=await reasoningFixture(),before=JSON.stringify(x),out=buildReasoningPacket(x,now),a=out.assets[0];
 assert.equal(out.reasoning_version,REASONING_VERSION);assert.equal(out.status,'EVIDENCE_READY');assert.equal(a.analysis_id,x.results[0].analysis_id);
 assert.deepEqual(a.evidence.map(f=>f.id),['BTC:1W','BTC:1D','BTC:4H']);
 for(const f of a.evidence){const source=x.results[0].frames.find(y=>y.tf===f.tf);assert.equal(f.close,source.indicators.close);assert.equal(f.dataset_fingerprint,source.provenance.dataset_fingerprint);}
 const d=x.results[0].frames[1].indicators;
 assert.equal(a.scenarios[0].anchor_usdt,Math.max(d.ema20,d.ema50));assert.equal(a.scenarios[1].anchor_usdt,Math.min(d.ema20,d.ema50));
 assert.equal(a.scenarios[0].status,'CONDITIONAL');assert.equal(a.scenarios[2].status,'CONDITIONS_OBSERVED');assert.equal(a.scenarios.filter(s=>s.status==='CONDITIONS_OBSERVED').length,1);
 assert.equal(JSON.stringify(x),before);
});
test('reasoning limited weekly history usable but no full confirmation',async()=>{
 const x=await reasoningFixture({weekly:282}),a=buildReasoningPacket(x,now).assets[0];
 assert.equal(a.status,'EVIDENCE_READY');assert.equal(a.evidence[0].ema200_used_for_trend,false);assert.equal(a.confirmation,'NO_CONFIRMED_SETUP');
 assert.ok(a.risks.some(r=>r.code==='EMA200_LIMITED_NOT_USED_FOR_TREND'));
});
test('reasoning stale or future snapshots fail closed',async()=>{
 const x=await reasoningFixture();
 for(const stamp of [now+TF['4H'][0],now-1]){const a=buildReasoningPacket(x,stamp);assert.notEqual(a.status,'EVIDENCE_READY');}
 assert.equal(buildReasoningPacket(x,now+TF['4H'][0]).assets[0].scenarios.length,0);
});
test('reasoning partial evidence never substitutes failed assets',async()=>{
 const x=await reasoningFixture({},['BTC','ETH']);const failed=(await reasoningFixture({failBy:true,failOk:true},['ETH'])).results[0];x.results[1]=failed;
 const y=buildReasoningPacket(x,now);assert.equal(y.status,'PARTIAL_EVIDENCE');assert.equal(y.assets[0].status,'EVIDENCE_READY');
 assert.equal(y.assets[1].status,'DATA_INCOMPLETE');assert.deepEqual(y.assets[1].scenarios,[]);
});
test('reasoning respects unsafe flags, schema, diagnostics and duplicate assets',async()=>{
 const x=await reasoningFixture();
 for(const patch of [{auto_trade:true},{chart_annotations_allowed:true},{schema_version:'legacy'},{mode:'MANUAL_BTC_INTEGRITY_DIAGNOSTIC'},{results:[x.results[0],x.results[0]]}])
  assert.equal(buildReasoningPacket({...x,...patch},now).status,'INPUT_REJECTED');
});
test('reasoning malformed frame or tampered classification rejected',async()=>{
 const x=await reasoningFixture(),y=structuredClone(x);y.results[0].frames[0].indicators.atr14=-1;
 assert.equal(buildReasoningPacket(y,now).status,'DATA_INCOMPLETE');
 const z=structuredClone(x);z.results[0].market_context.regime='BEARISH';assert.equal(buildReasoningPacket(z,now).status,'DATA_INCOMPLETE');
});
test('reasoning all six assets and full asset fallback',async()=>{
 const x=await reasoningFixture({failBy:true,weekly:257},ASSETS),out=buildReasoningPacket(x,now);
 assert.equal(out.status,'EVIDENCE_READY');assert.equal(out.assets.length,6);
 assert.ok(out.assets.every(a=>a.exchange==='okx'&&a.risks.some(r=>r.code==='OKX_FULL_ASSET_FALLBACK')));
});
test('reasoning handoff is bounded, manual, no credentials or untrusted free text',async()=>{
 const x=await reasoningFixture();x.results[0].warnings=['INJECT_UNTRUSTED_TEXT'];x.api_key='DO_NOT_RELAY';
 const y=createAnalystHandoff(x,now),s=JSON.stringify(y);
 assert.equal(y.packet.llm_execution,'MANUAL_HANDOFF_ONLY');assert.equal(y.packet.auto_trade,false);assert.equal(y.packet.production_activation,false);
 assert.equal(y.packet.live_multi_asset_validation,'SKIPPED_BY_USER_NOT_VERIFIED');
 assert.ok(y.instructions.includes('evidence IDs'));assert.ok(!s.includes('INJECT_UNTRUSTED_TEXT')&&!s.includes('DO_NOT_RELAY'));
 assert.equal('bars' in y.packet.assets[0].evidence[0],false);
});
test('reasoning bearish and mixed scenarios retain counterevidence',async()=>{
 const x=await reasoningFixture(),a=x.results[0];
 for(const [i,values] of [mtfBear,mtfBear,mtfBull].entries())a.frames[i].indicators={...values};
 const context=classifyContext('BTC',{status:'PASS',exchange:a.exchange,instrument:a.instrument,exchange_asof:a.frames[0].provenance.temporal.exchange_snapshot_at,frames:a.frames},a.analysis_id);
 const {frames,warnings,...summary}=context;a.market_context=summary;
 const out=buildReasoningPacket(x,now).assets[0];
 assert.equal(out.scenarios[1].status,'CONDITIONS_OBSERVED');assert.ok(out.risks.some(r=>r.code==='TIMEFRAME_TREND_DISAGREEMENT'));
 a.frames[1].indicators={...mtfFlat};
 const next=classifyContext('BTC',{status:'PASS',exchange:a.exchange,instrument:a.instrument,exchange_asof:a.frames[0].provenance.temporal.exchange_snapshot_at,frames:a.frames},a.analysis_id);
 const {frames:f2,warnings:w2,...summary2}=next;a.market_context=summary2;
 assert.equal(buildReasoningPacket(x,now).assets[0].scenarios[2].status,'CONDITIONS_OBSERVED');
});

test('reasoning bullish scenario requires actual bullish momentum and close above both EMA references',async()=>{
 const x=await reasoningFixture(),a=x.results[0];
 for(const f of a.frames)f.indicators={...mtfBull};
 const {frames,warnings,...summary}=classifyContext('BTC',{status:'PASS',exchange:a.exchange,instrument:a.instrument,exchange_asof:a.frames[0].provenance.temporal.exchange_snapshot_at,frames:a.frames},a.analysis_id);
 a.market_context=summary;
 const result=buildReasoningPacket(x,now).assets[0];
 assert.equal(result.scenarios[0].status,'CONDITIONS_OBSERVED');
 assert.equal(result.scenarios[1].status,'CONDITIONAL');
 assert.equal(result.scenarios[2].status,'CONDITIONAL');
 assert.equal(result.scenarios[0].anchor_usdt,mtfBull.ema20);
});
