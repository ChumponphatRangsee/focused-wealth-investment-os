// FWIOS E8.15 — isolated, opt-in Supabase Edge Function.
// DEPLOYMENT DOES NOT ACTIVATE NETWORK PROBING. No writer, Cron, DB or trading calls.
// Runtime: verify_jwt=true AND second operator secret; disabled by default.
// OpenMarket MCP endpoint and Bearer token transport still need provider validation.
import {runCloudAuthReadOnlyProbe,PROBE_VERSION} from './probe.mjs';
import {readBoundedMcpBody,discoverBoundedToolNames,MCP_DEFAULT_MAX_BYTES,MCP_TOOL_LIST_MAX_BYTES} from './bounded_discovery.mjs';

const MCP_URL='https://mcp.openmarket.xyz/';
const WORKSPACE='Bff6ymmQ';
const PROTOCOL='2025-03-26';
const MAX_BYTES=MCP_DEFAULT_MAX_BYTES;
const response=(status:number,body:Record<string,unknown>)=>
 new Response(JSON.stringify({version:PROBE_VERSION,auto_trade:false,
  portfolio_mutation:false,chart_mutation:false,writer_enabled:false,...body}),{
  status,headers:{'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store','x-content-type-options':'nosniff'}
 });
const safeEqual=(a:string,b:string)=>{
 if(a.length!==b.length||a.length<24)return false;
 let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
};
const unwrap=(raw:string,contentType:string,id:number)=>{
 let messages:unknown[]=[];
 if(contentType.includes('text/event-stream')){
  for(const group of raw.split(/\r?\n\r?\n/)){
   const data=group.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim()).join('\n');
   if(data&&data!=='[DONE]'){try{messages.push(JSON.parse(data))}catch{}}
  }
 }else{try{messages=[JSON.parse(raw)]}catch{}}
 const message=messages.find(x=>x&&typeof x==='object'&&
   (x as Record<string,unknown>).id===id) as Record<string,unknown>|undefined;
 if(message?.error)throw new Error('MCP_JSONRPC_ERROR');
 if(!message||!message.result||typeof message.result!=='object')
  throw new Error('MCP_INVALID_ENVELOPE');
 return message.result as Record<string,unknown>;
};
class McpReadOnlyTransport{
 private next=1;
 async rpc(token:string,method:string,params:Record<string,unknown>|undefined,
  session?:{sessionId?:string,protocolVersion?:string}){
  // Closed allowlist. Never call chart_drawing_add, trade/order, mutation or arbitrary tools.
  if(!['initialize','notifications/initialized','tools/list','tools/call'].includes(method))
   throw new Error('FORBIDDEN_MCP_METHOD');
  if(method==='tools/call'&&!['chart_show','chart_drawing_list'].includes(String(params?.name)))
   throw new Error('FORBIDDEN_CHART_TOOL');
  const notification=method==='notifications/initialized';
  const id=this.next++;
  const payload={jsonrpc:'2.0',...(!notification?{id}:{}),method,
   ...(params?{params}:{})};
  const headers=new Headers({'authorization':'Bearer '+token,
   'accept':'application/json, text/event-stream','content-type':'application/json'});
  if(session?.protocolVersion)headers.set('MCP-Protocol-Version',session.protocolVersion);
  if(session?.sessionId)headers.set('Mcp-Session-Id',session.sessionId);
  let result:Response;
  try{
   result=await fetch(MCP_URL,{method:'POST',headers,body:JSON.stringify(payload),
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)});
  }catch(error){
   // Return categories only. Never return raw network exceptions, URLs, or token.
   if(error instanceof Error&&error.name==='TimeoutError')
    throw new Error('MCP_REQUEST_TIMEOUT');
   throw new Error('MCP_NETWORK_FAILURE');
  }
  if(!result.ok){
   const known=[400,401,403,404,405,406,408,413,415,429,500,502,503,504];
   throw new Error(known.includes(result.status)?
    'MCP_HTTP_'+result.status:'MCP_HTTP_OTHER');
  }
  if(notification)return {data:{},sessionId:undefined};
  // The large tool listing contains schemas; bounded bytes prevent excessive memory.
  // All other RPC replies retain the original 160KB cap.
  const maxBytes=method==='tools/list'?MCP_TOOL_LIST_MAX_BYTES:MAX_BYTES;
  const raw=await readBoundedMcpBody(result,maxBytes);
  return {data:unwrap(raw,result.headers.get('content-type')||'',id),
   sessionId:result.headers.get('mcp-session-id')||undefined};
 }
 async initialize(token:string){
  const out=await this.rpc(token,'initialize',{
   protocolVersion:PROTOCOL,capabilities:{},
   clientInfo:{name:'fwios-e815-cloud-readonly-probe',version:'1.0.0'}});
  const v=out.data.protocolVersion;
  if(typeof v!=='string'||!/^20\d{2}-\d\d-\d\d$/.test(v))throw new Error('UNEXPECTED_PROTOCOL');
  const sid=out.sessionId;
  if(sid&&(!/^[A-Za-z0-9_.:-]{8,160}$/.test(sid)))throw new Error('INVALID_SESSION_ID');
  const session={ok:true,protocolVersion:v,sessionId:sid};
  await this.rpc(token,'notifications/initialized',undefined,session);
  return session;
 }
 async listTools(token:string,session:{protocolVersion:string,sessionId?:string}){
  return discoverBoundedToolNames(async(cursor:string|undefined)=>{
   const r=await this.rpc(token,'tools/list',cursor?{cursor}:{},session);
   return r.data;
  });
 }
 private async callReadonly(token:string,session:{protocolVersion:string,sessionId?:string},
  name:'chart_show'|'chart_drawing_list',args:Record<string,unknown>){
  const r=await this.rpc(token,'tools/call',{name,arguments:args},session);
  if(r.data.isError===true)throw new Error('MCP_TOOL_RETURNED_ERROR');
  const structured=r.data.structuredContent;
  if(structured&&typeof structured==='object')return structured;
  const contents=r.data.content;
  if(!Array.isArray(contents)||contents.length!==1||
   contents[0]?.type!=='text'||typeof contents[0].text!=='string'||
   contents[0].text.length>MAX_BYTES)throw new Error('MCP_TOOL_CONTENT_UNSUPPORTED');
  return JSON.parse(contents[0].text);
 }
 async readChart(token:string,session:{protocolVersion:string,sessionId?:string},id:string){
  if(id!==WORKSPACE)throw new Error('WRONG_WORKSPACE');
  const raw=await this.callReadonly(token,session,'chart_show',{workspaceId:WORKSPACE});
  const r=(raw as Record<string,unknown>).data??raw;
  return r;
 }
 async readDrawings(token:string,session:{protocolVersion:string,sessionId?:string},id:string){
  if(id!==WORKSPACE)throw new Error('WRONG_WORKSPACE');
  const raw=await this.callReadonly(token,session,'chart_drawing_list',{workspaceId:WORKSPACE});
  return (raw as Record<string,unknown>).data??raw;
 }
}
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return response(405,{status:'BLOCKED',reason:'POST_ONLY'});
 if(Deno.env.get('FWIOS_E815_PROBE_ENABLED')!=='true')
  return response(503,{status:'PROBE_DISABLED',reason:'NO_PRODUCTION_AUTH_REQUEST_MADE'});
 const shared=Deno.env.get('FWIOS_E815_PROBE_ACCESS_SECRET')||'';
 const header=req.headers.get('x-fwios-e815-probe-secret')||'';
 if(!safeEqual(header,shared))
  return response(403,{status:'BLOCKED',reason:'OPERATOR_AUTH_REQUIRED'});
 // Never expose or accept external endpoint URLs, OAuth tokens or tool names.
 const token=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN');
 const result=await runCloudAuthReadOnlyProbe({token,transport:new McpReadOnlyTransport()});
 const status=result.status==='CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED'?200:503;
 return response(status,result as unknown as Record<string,unknown>);
});
