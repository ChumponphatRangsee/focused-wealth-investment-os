import test from 'node:test';
import assert from 'node:assert/strict';
import {runCloudAuthReadOnlyProbe,PROBE_VERSION} from './probe.mjs';
const token='server-owned-cloud-token-for-offline-tests-only';
function fixture(){
 const calls={init:0,list:0,show:0,drawings:0,add:0,trade:0};
 const list=['chart_show','chart_drawing_list','chart_drawing_add'];
 const w={workspaceId:'Bff6ymmQ',version:40,
  panes:[{chartIndex:0,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'4h'},
   {chartIndex:1,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'1d'}],
  drawings:[{drawingId:'saved-drawing-id-0001',chartIndex:0,tool:'HorizontalLine'}]};
 const d={workspaceId:'Bff6ymmQ',
  marks:[{drawingId:'saved-drawing-id-0001',chartIndex:0,tool:'HorizontalLine'}]};
 const transport={
  async initialize(t){calls.init++;assert.equal(t,token);return {ok:true,protocolVersion:'2025-03-26'}},
  async listTools(t){calls.list++;assert.equal(t,token);return {names:[...list],hasMore:false}},
  async readChart(t,s,id){calls.show++;assert.equal(id,'Bff6ymmQ');return structuredClone(w)},
  async readDrawings(t,s,id){calls.drawings++;assert.equal(id,'Bff6ymmQ');return structuredClone(d)},
  async add(){calls.add++;throw Error('forbidden')},
  async trade(){calls.trade++;throw Error('forbidden')}
 };
 return {calls,list,w,d,transport,token};
}
const run=e=>runCloudAuthReadOnlyProbe({token:e.token,transport:e.transport});
test('E8.15 no credential means no outbound requests',async()=>{
 const e=fixture();e.token='';
 const r=await run(e);assert.equal(r.status,'NOT_CONFIGURED');
 assert.equal(e.calls.init,0);assert.equal(r.writer_enabled,false);
});
test('E8.15 missing cloud transport fails closed',async()=>{
 const e=fixture();delete e.transport.initialize;
 assert.equal((await run(e)).reason,'INDEPENDENT_CLOUD_MCP_TRANSPORT_UNAVAILABLE');
 assert.equal(e.calls.show,0);
});
test('E8.15 read-only success verifies cloud read, NOT provider scopes',async()=>{
 const e=fixture(),r=await run(e);
 assert.equal(r.version,PROBE_VERSION);
 assert.equal(r.status,'CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED');
 assert.equal(r.workspace_version,40);assert.equal(r.drawing_count,1);
 assert.equal(r.cloud_chart_scope_certified,false);
 assert.equal(r.cloud_trade_scope_excluded_certified,false);
 assert.equal(r.chart_add_tool_advertised,true);
 assert.deepEqual([e.calls.init,e.calls.list,e.calls.show,e.calls.drawings],[1,1,1,1]);
 assert.equal(e.calls.add,0);assert.equal(e.calls.trade,0);
});
test('E8.15 initialize exception cannot trigger reads or retry',async()=>{
 const e=fixture();e.transport.initialize=async()=>{e.calls.init++;throw Error('timeout')};
 const r=await run(e);assert.equal(r.reason,'REMOTE_MCP_INITIALIZE_FAILED_NO_RETRY');
 assert.equal(e.calls.init,1);assert.equal(e.calls.list,0);
});
test('E8.15 unknown auth result is not accepted',async()=>{
 const e=fixture();e.transport.initialize=async()=>({ok:false});
 assert.equal((await run(e)).reason,'REMOTE_MCP_INITIALIZE_NOT_AUTHENTICATED');
});
test('E8.15 tool discovery error fails closed',async()=>{
 const e=fixture();e.transport.listTools=async()=>{throw Error('403')};
 assert.equal((await run(e)).reason,'CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY');
});
test('E8.15 pagination is not mistaken for complete scope audit',async()=>{
 const e=fixture();e.transport.listTools=async()=>({names:e.list,hasMore:true});
 assert.equal((await run(e)).reason,'INCOMPLETE_OR_INVALID_MCP_TOOL_LIST');
});
test('E8.15 trade-capable tool visible is STOP_FOR_REVIEW',async()=>{
 const e=fixture();e.list.push('place_order');
 const r=await run(e);assert.equal(r.status,'STOP_FOR_REVIEW');
 assert.equal(e.calls.show,0);
});
test('E8.15 broker tool is forbidden even alongside chart tools',async()=>{
 const e=fixture();e.list.push('broker_status');
 assert.equal((await run(e)).reason,'TRADE_OR_BROKER_TOOL_VISIBLE_ON_CHART_IDENTITY');
});
test('E8.15 missing drawing read tool blocks rather than guessing',async()=>{
 const e=fixture();e.list.splice(e.list.indexOf('chart_drawing_list'),1);
 const r=await run(e);assert.equal(r.status,'NOT_VERIFIED');assert.equal(e.calls.show,0);
});
test('E8.15 absent chart add tool does not assert chart scope',async()=>{
 const e=fixture();e.list.splice(e.list.indexOf('chart_drawing_add'),1);
 const r=await run(e);assert.equal(r.status,'CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED');
 assert.equal(r.chart_add_tool_advertised,false);assert.equal(r.cloud_chart_scope_certified,false);
});
test('E8.15 rejects wrong workspace or changed market',async()=>{
 for(const mutate of [e=>e.w.workspaceId='wrong',e=>e.w.panes[1].exchange='BINANCE',
  e=>e.w.panes[0].interval='1d']){
  const e=fixture();mutate(e);const r=await run(e);
  assert.equal(r.reason,'WORKSPACE_OR_MARK_MEMBERSHIP_UNVERIFIED');
  assert.equal(e.calls.add,0);
 }
});
test('E8.15 duplicate/mismatch drawing identity rejected',async()=>{
 const e=fixture();e.d.marks[0].drawingId='different-id-00001';
 assert.equal((await run(e)).reason,'DRAWING_MEMBERSHIP_MISMATCH');
});
test('E8.15 drawing read timeout stops without retry',async()=>{
 const e=fixture();e.transport.readDrawings=async()=>{e.calls.drawings++;throw Error('timeout')};
 const r=await run(e);assert.equal(r.reason,'CLOUD_WORKSPACE_READ_FAILED_NO_RETRY');
 assert.equal(e.calls.drawings,1);
});
test('E8.15 invalid tool names blocked before chart reads',async()=>{
 const e=fixture();e.transport.listTools=async()=>({names:['chart_show',17],hasMore:false});
 assert.equal((await run(e)).reason,'INCOMPLETE_OR_INVALID_MCP_TOOL_LIST');
});
test('E8.15 rejects mismatched drawing count even when version matches',async()=>{
 const e=fixture();e.d.marks=[];
 assert.equal((await run(e)).reason,'WORKSPACE_OR_MARK_MEMBERSHIP_UNVERIFIED');
});

test('E8.15 sanitized discovery returns only fixed HTTP 401 classification',async()=>{
 const e=fixture(); e.transport.listTools=async()=>{throw Error('MCP_HTTP_401')};
 const r=await run(e);
 assert.equal(r.status,'NOT_VERIFIED');
 assert.equal(r.reason,'CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY');
 assert.equal(r.tool_discovery_error_class,'MCP_HTTP_401');
 assert.equal(e.calls.show,0);
});
test('E8.15 sanitized discovery tells 403 from 401 without exposing headers',async()=>{
 const e=fixture(); e.transport.listTools=async()=>{throw Error('MCP_HTTP_403')};
 const r=await run(e); assert.equal(r.tool_discovery_error_class,'MCP_HTTP_403');
 assert.equal(e.calls.show,0);
});
test('E8.15 sanitized discovery identifies large tool-list reply',async()=>{
 const e=fixture(); e.transport.listTools=async()=>{throw Error('MCP_RESPONSE_TOO_LARGE')};
 const r=await run(e); assert.equal(r.tool_discovery_error_class,'MCP_RESPONSE_TOO_LARGE');
});
test('E8.15 sanitized discovery identifies MCP JSONRPC error',async()=>{
 const e=fixture(); e.transport.listTools=async()=>{throw Error('MCP_JSONRPC_ERROR')};
 const r=await run(e); assert.equal(r.tool_discovery_error_class,'MCP_JSONRPC_ERROR');
});
test('E8.15 sanitized discovery suppresses raw provider error and secret',async()=>{
 const e=fixture(); const leaked='DO-NOT-SHOW-PRIVATE-TOKEN';
 e.transport.listTools=async()=>{throw Error('Remote 403 token='+leaked)};
 const r=await run(e);assert.equal(r.tool_discovery_error_class,'MCP_UNCLASSIFIED_FAILURE');
 assert.equal(JSON.stringify(r).includes(leaked),false);
});
test('E8.15 sanitized discovery network and timeout are bounded categories',async()=>{
 for(const code of ['MCP_REQUEST_TIMEOUT','MCP_NETWORK_FAILURE','MCP_INVALID_ENVELOPE']){
  const e=fixture(); e.transport.listTools=async()=>{throw Error(code)};
  assert.equal((await run(e)).tool_discovery_error_class,code);
 }
});
