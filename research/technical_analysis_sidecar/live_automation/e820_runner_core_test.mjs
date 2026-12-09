import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 RUNNER_VERSION,UPSTREAM,TOKEN_VAULT_NAME,GATEWAY_VAULT_NAME,ONE_SHOT_MODE,
 timingSafeEqual,validBody,jwtShape,safeToken,
 summarizeUpstream,block
} from './e820_runner_core.mjs';
const secretA='A'.repeat(64),secretB='B'.repeat(64);
const goodJWT=['A'.repeat(80),'B'.repeat(85),'C'.repeat(64)].join('.');
test('E8.20 no arbitrary body, operations or schedule',()=>{
 assert.equal(validBody({mode:ONE_SHOT_MODE}),true);
 for(const x of [{},{mode:ONE_SHOT_MODE,action:'BUY'},
 {mode:'CHART_DRAW'},null,[],{mode:ONE_SHOT_MODE,cron:true},
 {mode:ONE_SHOT_MODE,url:'https://external.example'}]){
  assert.equal(validBody(x),false);
 }
});
test('E8.20 Vault uses its own dedicated secret, not price tokens',()=>{
 assert.equal(TOKEN_VAULT_NAME,'fwios_e820_runner_token');
 assert.equal(GATEWAY_VAULT_NAME,'fwios_e820_gateway_legacy_anon_jwt');
 assert.equal(UPSTREAM,'https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/fwios-e819-live-first-readonly');
 assert.equal(RUNNER_VERSION,'fwios-e820-one-shot-readonly-runner-v1');
});
test('E8.20 strict secret shape, constant-time equality for equal lengths',()=>{
 assert.equal(safeToken(secretA),true);
 assert.equal(timingSafeEqual(secretA,secretA),true);
 assert.equal(timingSafeEqual(secretA,secretB),false);
 assert.equal(timingSafeEqual(secretA,secretA.slice(1)),false);
 assert.equal(timingSafeEqual('', ''),false);
 assert.equal(timingSafeEqual('sb_secret_very_fake','sb_secret_very_fake'),false);
});
test('E8.20 must use verifiable-shaped service JWT, not publishable/modern key',()=>{
 assert.equal(jwtShape(goodJWT),true);
 assert.equal(jwtShape('sb_secret_123456'),false);
 assert.equal(jwtShape('sb_publishable_123'),false);
 assert.equal(jwtShape(undefined),false);
});
test('E8.20 NOOP may pass only when all upstream read-only invariants are false',()=>{
 const result=summarizeUpstream(200,{
  status:'NOOP',reason:null,proposals:[],skipped:[],
  auto_trade:false,portfolio_mutation:false,chart_mutation:false,
  writer_enabled:false,automatic_drawing:false,cron_enabled:false
 });
 assert.equal(result.status,'READONLY_LIVE_HTTP_VERIFIED');
 assert.equal(result.provider_scope_certified,false);
 assert.equal(result.production_chart_writer_released,false);
 assert.equal(result.proposals_count,0);
});
test('E8.20 proposals are NOT chart writes',()=>{
 const result=summarizeUpstream(200,{
  status:'READY_BUT_WRITER_DISABLED',
  proposals:[{action:'ADD_ONLY'}],
  auto_trade:false,portfolio_mutation:false,chart_mutation:false,
  writer_enabled:false,automatic_drawing:false,cron_enabled:false
 });
 assert.equal(result.status,'READONLY_LIVE_HTTP_VERIFIED');
 assert.equal(result.proposals_count,1);
 assert.equal(result.chart_mutation,false);
});
test('E8.20 upstream cannot override writer/trading disabled flag',()=>{
 for(const name of ['auto_trade','portfolio_mutation','chart_mutation',
   'writer_enabled','automatic_drawing','cron_enabled']){
  const body={status:'NOOP',auto_trade:false,portfolio_mutation:false,
   chart_mutation:false,writer_enabled:false,automatic_drawing:false,
   cron_enabled:false};
  body[name]=true;
  const out=summarizeUpstream(200,body);
  assert.equal(out.status,'BLOCKED',name);
  assert.equal(out[name],false,name);
 }
});
test('E8.20 503 is not success even if body lies about status',()=>{
 const out=summarizeUpstream(503,{
  status:'NOOP',auto_trade:false,portfolio_mutation:false,
  chart_mutation:false,writer_enabled:false,automatic_drawing:false,cron_enabled:false
 });
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'UPSTREAM_BLOCKED_OR_UNVERIFIED');
});
test('E8.20 401/403 upstream classified as auth failure, no raw body',()=>{
 for(const code of [401,403]){
  const out=summarizeUpstream(code,{status:'BLOCKED',reason:'SECRETS_ARE_BAD',
   jwt:'very-private-token'});
  assert.equal(out.status,'BLOCKED');
  assert.equal(out.reason,'UPSTREAM_AUTH_BLOCKED');
  assert.equal(JSON.stringify(out).includes('very-private-token'),false);
 }
});
test('E8.20 raw status, reason, and bad analysis fingerprint not echoed',()=>{
 const out=summarizeUpstream(500,{
  status:'BUY_ORDER',reason:'JWT=VERY_SECRET_SENSITIVE',
  source_analysis_id:'token-plain',
  proposals:'secret'
 });
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.upstream_status,'BUY_ORDER'); // classified, not actionable
 assert.equal(out.upstream_reason,null);
 assert.equal(out.source_analysis_id,null);
 assert.equal(JSON.stringify(out).includes('VERY_SECRET_SENSITIVE'),false);
});
test('E8.20 no network/trade/db DDL/Cron in new runner source',()=>{
 const s=readFileSync(new URL('./e820_runner_index.ts',import.meta.url),'utf8');
 const clean=s.replace(/\/\/[^\n]*/g,'');
 assert.match(s,/verify_jwt=false/); // deployment must keep custom auth verified in preflight
 assert.match(s,/x-fwios-e820-runner-token/);
 assert.match(s,/FWIOS_E815_PROBE_ACCESS_SECRET/);
 assert.match(s,/GATEWAY_VAULT_NAME/);
 assert.match(s,/GATEWAY_JWT_NOT_CONFIGURED/);
 assert.match(s,/GATEWAY_JWT_VAULT_READ_FAILED/);
 assert.doesNotMatch(s,/Deno\.env\.get\('SUPABASE_ANON_KEY'\)/);
 assert.doesNotMatch(s,/Deno\.env\.get\('SUPABASE_SERVICE_ROLE_KEY'\)/);
 assert.match(s,/INTERNAL_OPERATOR_SECRET_NOT_CONFIGURED/);
 assert.match(s,/vault\.decrypted_secrets/);
 assert.match(s,/method:'POST',redirect:'error'/);
 assert.match(s,/body:'\{\}'/);
 assert.doesNotMatch(clean,/chart_drawing_add|chart_drawing_update|chart_drawing_remove|cron\.schedule|net\.http_post|INSERT\s+INTO\s+fwios/i);
});
test('E8.20 cloud fail close status never authorizes full production',()=>{
 const out=block('RUNNER_VAULT_READ_FAILED');
 assert.equal(out.auto_trade,false);
 assert.equal(out.portfolio_mutation,false);
 assert.equal(out.chart_mutation,false);
 assert.equal(out.automatic_drawing,false);
 assert.equal(out.writer_enabled,false);
 assert.equal(out.cron_enabled,false);
});


test('E8.35 publishes exact bounded proposal from verified upstream without chart mutation',()=>{
 const event='4H:H:1796198400000:BREAK';
 const body={status:'READY_BUT_WRITER_DISABLED',workspace_id:'Bff6ymmQ',workspace_version:40,
 source_analysis_id:'ta-analysis-sha256-v1:'+'a'.repeat(64),auto_trade:false,portfolio_mutation:false,
 chart_mutation:false,writer_enabled:false,automatic_drawing:false,cron_enabled:false,
 proposals:[{idempotency_key:'Bff6ymmQ|BYBIT_SPOT|BTCUSDT|4H|'+event,chartIndex:0,tool:'HorizontalLine',
 anchors:[{role:'point',time:1796212800000,price:60745.8}],text:'FWIOS BOS 4H '+event,
 style:{color:'#2EAB64',lineWidth:2,lineStyle:'solid'},secret:'not-published'}]};
 const out=summarizeUpstream(200,body);
 assert.equal(out.proposal_details_status,'READY_FOR_OPERATOR_REVIEW');
 assert.equal(out.proposals[0].anchors[0].price,60745.8);
 assert.equal(out.chart_mutation,false);
 assert.equal(JSON.stringify(out).includes('not-published'),false);
 body.proposals[0].chartIndex=1;
 assert.equal(summarizeUpstream(200,body).proposal_details_status,'UNAVAILABLE');
});
test('E8.35 NOOP output carries an empty actionable list',()=>{
 const out=summarizeUpstream(200,{status:'NOOP',workspace_id:'Bff6ymmQ',workspace_version:40,
 source_analysis_id:'ta-analysis-sha256-v1:'+'a'.repeat(64),proposals:[],
 auto_trade:false,portfolio_mutation:false,chart_mutation:false,writer_enabled:false,
 automatic_drawing:false,cron_enabled:false});
 assert.equal(out.proposal_details_status,'NOOP');
 assert.deepEqual(out.proposals,[]);
});
