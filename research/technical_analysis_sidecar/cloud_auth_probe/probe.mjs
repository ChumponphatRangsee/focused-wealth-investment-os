// FWIOS E8.15 — read-only Cloud MCP probe decision core.
// This file has NO fetch, secrets, storage, writer, DB, cron or broker API.
// Calls ONLY injected initialize, listTools, readChart, readDrawings.
export const PROBE_VERSION='fwios-e815-cloud-auth-readonly-probe-v1';
export const WORKSPACE_ID='Bff6ymmQ';
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exit=(status,reason,extra={})=>Object.freeze({
 version:PROBE_VERSION,status,reason,workspace_id:WORKSPACE_ID,
 chart_mutation:false,portfolio_mutation:false,auto_trade:false,
 automatic_drawing:false,writer_enabled:false,cron_enabled:false,
 shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED',
 cloud_chart_scope_certified:false,cloud_trade_scope_excluded_certified:false,...extra
});
const names=x=>Array.isArray(x)&&x.length<=250&&x.every(y=>typeof y==='string'&&y.length<160);
const allowedPane=(p,index,interval)=>p?.chartIndex===index&&p?.symbol==='BTCUSDT'&&p?.exchange==='BYBIT_SPOT'&&p?.interval===interval;
const isTradeTool=n=>/(^|[_:/.-])(trade|order|broker|buy|sell|position)([_:/.-]|$)/i.test(n);
export async function runCloudAuthReadOnlyProbe({token,transport}={}){
 if(typeof token!=='string'||token.length<20)
   return exit('NOT_CONFIGURED','SERVER_OWNED_OPENMARKET_CREDENTIAL_MISSING');
 if(!transport||!['initialize','listTools','readChart','readDrawings'].every(n=>typeof transport[n]==='function'))
   return exit('BLOCKED','INDEPENDENT_CLOUD_MCP_TRANSPORT_UNAVAILABLE');
 let session;
 try{session=await transport.initialize(token)}
 catch{return exit('NOT_VERIFIED','REMOTE_MCP_INITIALIZE_FAILED_NO_RETRY')}
 if(session?.ok!==true||typeof session.protocolVersion!=='string')
   return exit('NOT_VERIFIED','REMOTE_MCP_INITIALIZE_NOT_AUTHENTICATED');
 let listing;
 try{listing=await transport.listTools(token,session)}
 catch(error){
  // A sanitized, fixed-vocabulary diagnostic only. Never include raw provider
  // message, headers, token, payload or exception content in response.
  const allowed=new Set([
   'MCP_HTTP_400','MCP_HTTP_401','MCP_HTTP_403','MCP_HTTP_404',
   'MCP_HTTP_405','MCP_HTTP_406','MCP_HTTP_408','MCP_HTTP_413',
   'MCP_HTTP_415','MCP_HTTP_429','MCP_HTTP_500','MCP_HTTP_502',
   'MCP_HTTP_503','MCP_HTTP_504','MCP_HTTP_OTHER',
   'MCP_REQUEST_TIMEOUT','MCP_NETWORK_FAILURE',
   'MCP_RESPONSE_TOO_LARGE','MCP_JSONRPC_ERROR',
   'MCP_INVALID_ENVELOPE','MCP_INVALID_TOOL_LIST']);
  const code=error instanceof Error&&allowed.has(error.message)?
   error.message:'MCP_UNCLASSIFIED_FAILURE';
  return exit('NOT_VERIFIED','CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY',
   {tool_discovery_error_class:code});
 }
 if(!names(listing?.names)||listing?.hasMore===true)
   return exit('NOT_VERIFIED','INCOMPLETE_OR_INVALID_MCP_TOOL_LIST');
 if(listing.names.some(isTradeTool))
   return exit('STOP_FOR_REVIEW','TRADE_OR_BROKER_TOOL_VISIBLE_ON_CHART_IDENTITY');
 const required=['chart_show','chart_drawing_list'];
 if(!required.every(name=>listing.names.includes(name)))
   return exit('NOT_VERIFIED','REQUIRED_READ_ONLY_CHART_TOOLS_UNAVAILABLE',{
     chart_show_available:listing.names.includes('chart_show'),
     drawing_list_available:listing.names.includes('chart_drawing_list')});
 let w,d;
 try{
  w=await transport.readChart(token,session,WORKSPACE_ID);
  d=await transport.readDrawings(token,session,WORKSPACE_ID);
 }catch{return exit('NOT_VERIFIED','CLOUD_WORKSPACE_READ_FAILED_NO_RETRY')}
 if(!isObj(w)||w.workspaceId!==WORKSPACE_ID||
   !Number.isSafeInteger(w.version)||w.version<1||
   !Array.isArray(w.panes)||w.panes.length!==2||
   !allowedPane(w.panes[0],0,'4h')||!allowedPane(w.panes[1],1,'1d')||
   !Array.isArray(w.drawings)||w.drawings.length>100||
   !isObj(d)||d.workspaceId!==WORKSPACE_ID||
   !Array.isArray(d.marks)||d.marks.length!==w.drawings.length)
   return exit('NOT_VERIFIED','WORKSPACE_OR_MARK_MEMBERSHIP_UNVERIFIED');
 const ids=d.marks.map(x=>x?.drawingId);
 if(ids.some(x=>typeof x!=='string'||x.length<8)||new Set(ids).size!==ids.length||
  !w.drawings.every(x=>d.marks.some(y=>y.drawingId===x.drawingId&&
    y.chartIndex===x.chartIndex&&y.tool===x.tool)))
   return exit('NOT_VERIFIED','DRAWING_MEMBERSHIP_MISMATCH');
 // Discovering chart_drawing_add establishes visibility, NOT a proven
 // independent entitlement to mcp:chart. Never invoke it in this probe.
 return exit('CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED',
   'READBACK_OK_BUT_PROVIDER_SCOPE_ATTESTATION_NOT_AVAILABLE',{
    workspace_version:w.version,
    drawing_count:ids.length,
    chart_show_available:true,
    drawing_list_available:true,
    chart_add_tool_advertised:listing.names.includes('chart_drawing_add'),
    advertised_trade_tool_count:0,
    cloud_reader_independent_of_chatgpt:true,
    provider_scope_proof:'NOT_VERIFIED_BY_PROVIDER_INTROSPECTION'
  });
}
