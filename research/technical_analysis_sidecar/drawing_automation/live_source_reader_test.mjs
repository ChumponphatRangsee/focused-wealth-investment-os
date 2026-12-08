import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtures,NOW} from './plan_test.mjs';
import {createPinnedSidecarSource,runLiveFirstReadOnly} from './live_source_reader.mjs';

const jwt=['a'.repeat(64),'b'.repeat(70),'c'.repeat(64)].join('.');
const probe='SECRET_INTERNAL_PROBE_TOKEN_'.repeat(2);
const clone=x=>structuredClone(x);
const mk=()=>{
 const f=fixtures();
 const b={
  version:'fwios-e81-sidecar-v6-bridge-v1',
  status:'READY_FOR_MANUAL_READ_ONLY_REVIEW',
  mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE',
  asset:'BTC',provider:'bybit',analysis_id:f.preview.analysis_id,
  structure_deployment:'MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE',
  structure_native_engine_status:'UNAVAILABLE_V6_NATIVE_ENGINE',
  auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
  write_authorized:false,production_activation:false,
  shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED',
  frames:f.preview.frames.map(x=>({tf:x.tf,last_close:x.last_close,closed_bars:x.closed_bars})),
  structure_preview:f.preview
 };
 const calls={fetch:0,show:0,list:0,add:0,read:0,secretExposed:false};
 const requestFetch=async(url,options)=>{
  calls.fetch++;
  assert.equal(url,'https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/technical-analysis-sidecar-v1');
  assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body),{assets:['BTC'],manual_context:'volume_atr_structure'});
  assert.equal(options.headers['x-fwios-probe-token'],probe);
  assert.equal(options.headers.authorization,'Bearer '+jwt);
  return new Response(JSON.stringify(b),{status:200,
   headers:{'content-type':'application/json; charset=utf-8'}});
 };
 const chartReadOnly={
  workspaceId:'Bff6ymmQ',
  async show(id){calls.show++;assert.equal(id,'Bff6ymmQ');return clone(f.workspace)},
  async list(id){calls.list++;assert.equal(id,'Bff6ymmQ');return clone(f.drawingList)},
  async read(){calls.read++;throw Error('no_tab')},
  async add(){calls.add++;throw Error('not authorized')}
 };
 return {f,b,calls,requestFetch,chartReadOnly};
};
const invoke=e=>runLiveFirstReadOnly({
 sourceJwt:jwt,probeToken:probe,requestFetch:e.requestFetch,
 chartReadOnly:e.chartReadOnly,clock:()=>NOW
});
test('E8.19 real pipeline uses server Sidecar + saved workspace, never chart tab',async()=>{
 const e=mk();
 const out=await invoke(e);
 assert.equal(out.status,'READY_BUT_WRITER_DISABLED',out.reason);
 assert.equal(out.live_source_reader_version,'fwios-e819-pinned-sidecar-server-reader-v1');
 assert.equal(out.chart_tab_required,false);
 assert.equal(out.chart_mutation,false);
 assert.equal(out.writer_enabled,false);
 assert.equal(out.auto_trade,false);
 assert.equal(out.proposals.length,2);
 assert.deepEqual(e.calls,{fetch:1,show:1,list:1,add:0,read:0,secretExposed:false});
 assert.equal(JSON.stringify(out).includes(probe),false);
 assert.equal(JSON.stringify(out).includes(jwt),false);
});
test('E8.19 authentic no fresh break returns NOOP, never fabricates a drawing',async()=>{
 const e=mk();
 e.f.preview.frames.forEach(x=>x.latest_confirmed_breaks=[]);
 const out=await invoke(e);
 assert.equal(out.status,'NOOP');
 assert.deepEqual(out.proposals,[]);
 assert.equal(e.calls.add,0);
});
test('E8.19 missing server credentials stops before contacting Sidecar or chart',async()=>{
 const e=mk();
 const out=await runLiveFirstReadOnly({
  sourceJwt:null,probeToken:null,chartReadOnly:e.chartReadOnly,
  requestFetch:e.requestFetch,clock:()=>NOW});
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'SERVER_SIDECAR_CREDENTIALS_UNAVAILABLE');
 assert.equal(e.calls.fetch,0);assert.equal(e.calls.show,0);
});
test('E8.19 non-JWT publishable key is not accepted with verify_jwt=true',async()=>{
 const e=mk();
 const out=await runLiveFirstReadOnly({
  sourceJwt:'sb_publishable_abcdefghijk',probeToken:probe,
  chartReadOnly:e.chartReadOnly,requestFetch:e.requestFetch,clock:()=>NOW});
 assert.equal(out.status,'BLOCKED');assert.equal(e.calls.fetch,0);
});
test('E8.19 request is rigidly allowlisted',async()=>{
 const e=mk();
 const s=createPinnedSidecarSource({sourceJwt:jwt,probeToken:probe,requestFetch:e.requestFetch});
 for(const request of [
   {assets:['NVDA'],manual_context:'volume_atr_structure'},
   {assets:['BTC'],manual_context:'trade'},
   {assets:['BTC'],manual_context:'volume_atr_structure',auto_trade:true},
   {assets:['BTC','ETH'],manual_context:'volume_atr_structure'}
 ]){
   await assert.rejects(()=>s.call(request),/SIDECAR_REQUEST_NOT_ALLOWLISTED/);
 }
 assert.equal(e.calls.fetch,0);
});
test('E8.19 HTTP auth failure stops before chart read, does not echo secrets',async()=>{
 const e=mk();
 e.requestFetch=async()=>{e.calls.fetch++;return new Response('secret upstream diagnostic',
  {status:403,headers:{'content-type':'text/plain'}})};
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'V9_AUTHENTICATED_RESPONSE_INTEGRITY_OR_SOURCE_BLOCKED');
 assert.equal(e.calls.show,0);
 assert.equal(JSON.stringify(out).includes('secret upstream'),false);
});
test('E8.19 malformed successful body is rejected by pinned full loop',async()=>{
 const e=mk();
 e.requestFetch=async()=>new Response(JSON.stringify({status:'READY_FOR_MANUAL_READ_ONLY_REVIEW',secret:'never-echo'}),
  {status:200,headers:{'content-type':'application/json'}});
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'V9_AUTHENTICATED_RESPONSE_INTEGRITY_OR_SOURCE_BLOCKED');
 assert.equal(JSON.stringify(out).includes('never-echo'),false);
});
test('E8.19 a Sidecar response that exceeds fixed byte cap fails before chart',async()=>{
 const e=mk();
 e.requestFetch=async()=>new Response(JSON.stringify({padding:'A'.repeat(1024*1024+500)}),
  {status:200,headers:{'content-type':'application/json'}});
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'SOURCE_REQUEST_FAILED_NO_RETRY');
 assert.equal(e.calls.show,0);
});
test('E8.19 remote fetch never redirects and network failures do not trigger retries',async()=>{
 const e=mk();
 e.requestFetch=async()=>{e.calls.fetch++;throw Error('secret DNS token')};
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'SOURCE_REQUEST_FAILED_NO_RETRY');
 assert.equal(e.calls.fetch,1);
 assert.equal(JSON.stringify(out).includes('secret DNS token'),false);
});
test('E8.19 if Cloud MCP show/list unavailable, no read, no write',async()=>{
 const e=mk();e.chartReadOnly={workspaceId:'Bff6ymmQ'};
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');
 assert.equal(out.reason,'SERVER_CLOUD_CHART_SHOW_LIST_UNAVAILABLE');
 assert.equal(e.calls.fetch,0);
});
test('E8.19 conflicting existing chart mark returns blocked and never calls add',async()=>{
 const e=mk();e.f.drawingList.marks.push({
   drawingId:'human_new_line',chartIndex:0,tool:'HorizontalLine',
   text:'manual collision',anchors:[{time:NOW,price:47500}],authorKind:'human'
 });e.f.workspace.drawings.push({drawingId:'human_new_line',chartIndex:0,tool:'HorizontalLine'});
 const out=await invoke(e);
 assert.equal(out.status,'BLOCKED');assert.equal(out.chart_mutation,false);
 assert.equal(e.calls.add,0);
});
