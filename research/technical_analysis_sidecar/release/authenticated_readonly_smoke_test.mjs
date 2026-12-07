import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runAuthenticatedReadOnlySmoke,EXPECTED_URL,LIVE_SMOKE_VERSION} from './authenticated_readonly_smoke.mjs';
const jwt=['a'.repeat(24),'b'.repeat(24),'c'.repeat(24)].join('.');
const token='safe-synthetic-token-for-offline-tests-no-live-request';
const SAFE={auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
  production_activation:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'};
const id='ta-analysis-sha256-v1:'+'a'.repeat(64);
function bodies(provider='bybit'){
 const instrument=provider==='bybit'?'BTCUSDT':'BTC-USDT';
 const legacy={mode:'MANUAL_TECHNICAL_ANALYSIS_DRAFT',schema_version:'ta-context-v2',
  ...SAFE,results:[{asset:'BTC',quality_status:'PASS',exchange:provider,instrument,quote_currency:'USDT',
   analysis_id:id,provider_provenance:{market:'SPOT',selected_provider:provider},
   market_context:{status:'CLASSIFIED'},
   frames:['1W','1D','4H'].map(tf=>({tf,status:'PASS',closed_bars:240}))}]};
 const manual={mode:'MANUAL_READ_ONLY_CONTEXT_CANDIDATE',status:'READY_FOR_MANUAL_READ_ONLY_REVIEW',
  ...SAFE,write_authorized:false,automatic_retry:false,automatic_rollback:false,
  source:'SIDECAR_V6_VALIDATED_CLOSED_BARS',provider,asset:'BTC',analysis_id:id,
  request_authentication:'REQUIRES_EXISTING_V6_AUTH_BOUNDARY',
  structure_deployment:'BLOCKED_UNMERGED_ENGINE',
  frames:['1D','4H'].map(tf=>({tf,closed_bars:240,source_provider:provider,source_instrument:instrument,
   last_close:'2026-12-07T04:00:00.000Z',last_price:47000,atr14:1200,atr_pct:1200/47000*100,
   latest_closed_volume:100,previous_20_closed_volume_mean:80,volume_ratio:1.25,volume_status:'AVAILABLE',
   structure:{status:'UNAVAILABLE',bos:null,choch:null,confirmation:false}}))};
 return {legacy,manual};
}
function fake({provider='bybit',manualCode=200,legacyCode=200,manualMutation=null,legacyMutation=null}={}){
 let calls=[];
 const b=bodies(provider);
 if(manualMutation)manualMutation(b.manual);
 if(legacyMutation)legacyMutation(b.legacy);
 const fn=async (url,init)=>{
   calls.push({url,init});
   const isManual=JSON.parse(init.body).manual_context==='volume_atr';
   const status=isManual?manualCode:legacyCode;
   return new Response(JSON.stringify(isManual?b.manual:b.legacy),{status,headers:{'content-type':'application/json'}});
 };
 return {fn,get calls(){return calls;}};
}
const run=async (f,more={})=>runAuthenticatedReadOnlySmoke({
 url:EXPECTED_URL,jwt,probeToken:token,fetchImpl:f.fn,...more});
test('valid Bybit manually authenticated shapes PASS without deployment authority',async()=>{
 const f=fake(),r=await run(f);
 assert.equal(r.status,'LIVE_READONLY_SMOKE_PASS');assert.equal(r.version,LIVE_SMOKE_VERSION);
 assert.equal(r.verified_venue,'bybit');assert.deepEqual(r.frames_checked,['1D','4H']);
 assert.equal(r.release_approval,false);assert.equal(r.production_deployment_performed,false);
 assert.equal(r.auto_trade,false);assert.equal(r.chart_annotations_allowed,false);
 assert.equal(r.automatic_retry,false);assert.equal(r.automatic_rollback,false);
 assert.equal(f.calls.length,2);
 for(const x of f.calls){
  assert.equal(x.url,EXPECTED_URL);assert.equal(x.init.method,'POST');assert.equal(x.init.redirect,'error');
  assert.equal(x.init.headers.authorization,'Bearer '+jwt);
  assert.equal(x.init.headers['x-fwios-probe-token'],token);
 }
});
test('valid OKX fallback is accepted only as OKX',async()=>{
 const f=fake({provider:'okx'}),r=await run(f);
 assert.equal(r.status,'LIVE_READONLY_SMOKE_PASS');assert.equal(r.verified_venue,'okx');
});
test('never sends credentials to an off-domain endpoint or query-string URL',async()=>{
 const f=fake();
 for(const url of ['https://evil.example/functions/v1/technical-analysis-sidecar-v1',
   EXPECTED_URL+'?capture=1','http://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/technical-analysis-sidecar-v1',
   EXPECTED_URL+'/',EXPECTED_URL+'#secret']){
  assert.equal((await run(f,{url})).reason,'WRONG_PRODUCTION_ENDPOINT');
 }
 assert.equal(f.calls.length,0);
});
test('missing JWT or probe token is blocked before any request',async()=>{
 const f=fake();
 for(const x of [{jwt:undefined},{jwt:'x'},{probeToken:undefined},{probeToken:'short'}]){
  assert.equal((await run(f,x)).status,'BLOCKED');
 }
 assert.equal(f.calls.length,0);
});
test('rejects secret keys or other invalid apikey from entering headers',async()=>{
 const f=fake();
 for(const x of [{publicKey:'sb_secret_fake'},{publicKey:'service_role_abc'},{publicKey:'garbage'}]){
  assert.equal((await run(f,x)).status,'BLOCKED');
 }
 assert.equal(f.calls.length,0);
});
test('optional publishable key appears only in apikey, never bearer',async()=>{
 const f=fake(),r=await run(f,{publicKey:'sb_publishable_synthetic'});
 assert.equal(r.status,'LIVE_READONLY_SMOKE_PASS');
 assert.equal(f.calls[0].init.headers.apikey,'sb_publishable_synthetic');
 assert.equal(f.calls[0].init.headers.authorization,'Bearer '+jwt);
});
test('manual feature disabled or old version fails closed, no retries',async()=>{
 for(const code of [400,503]){
  const f=fake({manualCode:code}),r=await run(f);
  assert.equal(r.status,'BLOCKED');assert.equal(f.calls.length,2);
  assert.ok(r.reason.startsWith('MANUAL_'));
 }
});
test('401/403 stop at first request without retry',async()=>{
 for(const code of [401,403]){
  const f=fake({legacyCode:code}),r=await run(f);
  assert.equal(r.reason,'LEGACY_AUTH_NOT_VERIFIED');assert.equal(f.calls.length,1);
 }
});
test('legacy 200 but DATA_INCOMPLETE is not accepted',async()=>{
 const f=fake({legacyMutation:x=>x.results[0].quality_status='DATA_INCOMPLETE'});
 const r=await run(f);assert.equal(r.reason,'LEGACY_DATA_OR_PROVENANCE_GATE_FAILED');
 assert.equal(f.calls.length,1);
});
test('analysis fingerprint must match both authenticated requests',async()=>{
 const f=fake({manualMutation:x=>x.analysis_id='ta-analysis-sha256-v1:'+'f'.repeat(64)});
 const r=await run(f);assert.equal(r.reason,'MANUAL_DATA_OR_AUTH_BOUNDARY_NOT_VERIFIED');
});
test('BOS or CHoCH fabricated signal is rejected',async()=>{
 const f=fake({manualMutation:x=>x.frames[0].structure.bos={direction:'UP'}});
 const r=await run(f);assert.equal(r.status,'BLOCKED');
});
test('manual wrong venue or timeframe fails closed',async()=>{
 for(const m of [x=>x.provider='okx',x=>x.frames[1].tf='1D',x=>x.frames[0].source_provider='okx']){
  const f=fake({manualMutation:m});
  assert.equal((await run(f)).status,'BLOCKED');
 }
});
test('manual malicious numeric / raw structure data fails',async()=>{
 for(const m of [x=>x.frames[1].atr14=-1,
 x=>x.frames[0].volume_ratio=Infinity,
 x=>x.frames[0].volume_ratio=1.3,
 x=>x.frames[1].atr_pct=9.99,
 x=>x.frames[0].volume_status='ZERO_DENOMINATOR',
 x=>x.frames[1].structure.confirmation=true,
 x=>x.frames[0].closed_bars=21]){
  const f=fake({manualMutation:m});assert.equal((await run(f)).status,'BLOCKED');
 }
});
test('network/timeout failure returns sanitized error and never leaks headers',async()=>{
 let called=0;const thrower=async()=>{called++;throw Error('bad '+jwt+' '+token)};
 const r=await run({fn:thrower});assert.equal(called,1);
 assert.equal(r.reason,'LEGACY_LIVE_HTTP_NETWORK_OR_TIMEOUT');
 assert.ok(!JSON.stringify(r).includes(jwt));assert.ok(!JSON.stringify(r).includes(token));
});
test('no implicit command-line execution: explicit flags are required',()=>{
 const path=fileURLToPath(new URL('./authenticated_readonly_smoke.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[path],{encoding:'utf8',env:{PATH:process.env.PATH}});
 assert.equal(r.status,2);assert.match(r.stderr,/explicit operator flags/);
 assert.doesNotMatch(r.stdout,/LIVE_READONLY_SMOKE_PASS/);
});
test('invalid timeout fails closed before any request',async()=>{
 const f=fake();assert.equal((await run(f,{timeoutMs:9000})).reason,'INVALID_RUN_OPTIONS');
 assert.equal(f.calls.length,0);
});
