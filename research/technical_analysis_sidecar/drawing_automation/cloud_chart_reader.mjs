// FWIOS E8.19 isolated OpenMarket Cloud MCP READ ONLY client.
// No browser tab, chart.add/update/remove, trade/order, broker, cron or DB.
// Pinned MCP URL and exact read-only tool allowlist; every result is bounded.
// Provider token stays in Supabase Secrets, never in client text/errors.
const URL='https://mcp.openmarket.xyz/';
const WORKSPACE='Bff6ymmQ';
const PROTOCOL='2025-03-26';
const MAX_READ=160*1024;
const MAX_TOOLS=2*1024*1024;
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const namesSafe=a=>Array.isArray(a)&&a.length<=250&&a.every(x=>typeof x==='string'&&x.length<=160);
const trading=n=>/(^|[_:/.-])(trade|order|broker|buy|sell|position)([_:/.-]|$)/i.test(n);
const codeError=reason=>{throw Error(reason);};
// A new provider metadata shape is not silently ignored: stop for review.
// In the currently observed protocol these fields are absent; do not invent them.
function checkV2Metadata(x){
 const parts=[x,x?._meta,x?.auth,x?.authorization,x?.serverInfo].filter(isObject);
 const keys=['credentialId','credential_id','tokenId','token_id','scopes','scope','expiresAtMs','expiresAt','expires_at','exp','revoked','revokedAt','revoked_at','active','agentId','agent_id'];
 if(parts.some(p=>keys.some(k=>Object.hasOwn(p,k))))codeError('MCP_V2_PROVIDER_METADATA_CHANGED_REVIEW');
}
const V2_PEER='agent:e8b104a7-94d0-4370-9d2a-34e9da14b960';

async function boundedText(response,maximum){
 const length=Number(response.headers?.get('content-length')||0);
 if(!Number.isFinite(length)||length>maximum)codeError('MCP_RESPONSE_TOO_LARGE');
 if(!response.body||typeof response.body.getReader!=='function')
   codeError('MCP_BODY_STREAM_UNAVAILABLE');
 const reader=response.body.getReader(),parts=[];let size=0;
 try{
   while(true){
     const {value,done}=await reader.read();if(done)break;
     if(!(value instanceof Uint8Array))codeError('MCP_RESPONSE_INVALID');
     size+=value.byteLength;if(size>maximum)codeError('MCP_RESPONSE_TOO_LARGE');
     parts.push(value);
   }
 }finally{reader.releaseLock();}
 const buf=new Uint8Array(size);let offset=0;
 for(const x of parts){buf.set(x,offset);offset+=x.byteLength;}
 return new TextDecoder().decode(buf);
}
function unwrap(raw,contentType,id){
 let arr=[];
 if(contentType.includes('text/event-stream')){
  for(const block of raw.split(/\r?\n\r?\n/)){
    const data=block.split(/\r?\n/).filter(x=>x.startsWith('data:'))
      .map(x=>x.slice(5).trim()).join('\n');
    if(data&&data!=='[DONE]'){try{arr.push(JSON.parse(data))}catch{}}
  }
 }else{try{arr=[JSON.parse(raw)]}catch{}}
 const msg=arr.find(x=>isObject(x)&&x.id===id);
 if(!msg||!isObject(msg.result)||msg.error)codeError('MCP_RESPONSE_INVALID');
 return msg.result;
}
/** @param {{token?:string,requestFetch?:typeof fetch,mcpV2?:boolean}} [options] */
export function createCloudChartReadOnly({token,requestFetch=fetch,mcpV2=false}={}){
 if(typeof token!=='string'||token.length<20||token.length>8192||
    typeof requestFetch!=='function')codeError('SERVER_OPENMARKET_TOKEN_UNAVAILABLE');
 let requestId=1;let startup;
 async function rpc(method,params,session){
   if(!['initialize','notifications/initialized','tools/list','tools/call'].includes(method))
     codeError('MCP_METHOD_BLOCKED');
   if(method==='tools/call'&&!['chart_show','chart_drawing_list',...(mcpV2?['chart_status']:[])].includes(params?.name))
     codeError('MCP_TOOL_BLOCKED');
   const notify=method==='notifications/initialized';
   const id=requestId++;
   const headers=new Headers({
     authorization:'Bearer '+token,
     accept:'application/json, text/event-stream',
     'content-type':'application/json'
   });
   if(session?.protocolVersion)headers.set('MCP-Protocol-Version',session.protocolVersion);
   if(session?.sessionId)headers.set('Mcp-Session-Id',session.sessionId);
   let reply;
   try{
     reply=await requestFetch(URL,{
       method:'POST',headers,redirect:'error',cache:'no-store',
       body:JSON.stringify({jsonrpc:'2.0',...(notify?{}:{id}),method,
         ...(params?{params}:{})}),
       signal:AbortSignal.timeout(9000)
     });
   }catch{codeError('MCP_NETWORK_UNAVAILABLE_NO_RETRY')}
   if(!reply?.ok)codeError('MCP_HTTP_BLOCKED');
   if(notify)return {data:{},sessionId:null};
   const max=method==='tools/list'?MAX_TOOLS:MAX_READ;
   const raw=await boundedText(reply,max);
   return {data:unwrap(raw,reply.headers.get('content-type')||'',id),
           sessionId:reply.headers.get('mcp-session-id')||null};
 }
 async function initialize(){
   const r=await rpc('initialize',{protocolVersion:PROTOCOL,capabilities:{},
     clientInfo:{name:'fwios-e819-cloud-readonly',version:'1.0.0'}});
   if(mcpV2)checkV2Metadata(r.data);
   const version=r.data.protocolVersion;
   if(typeof version!=='string'||!/^20\d{2}-\d\d-\d\d$/.test(version))
     codeError('MCP_PROTOCOL_UNEXPECTED');
   if(r.sessionId&&!/^[A-Za-z0-9_.:-]{8,160}$/.test(r.sessionId))
     codeError('MCP_SESSION_ID_INVALID');
   const s={protocolVersion:version,sessionId:r.sessionId};
   await rpc('notifications/initialized',undefined,s);
   const tools=new Set(),seenCursors=new Set();let cursor;let page=0;
   do{
     const t=(await rpc('tools/list',cursor?{cursor}:{},s)).data;
     if(!Array.isArray(t.tools)||t.tools.length>250)codeError('MCP_TOOLS_INVALID');
     for(const x of t.tools){
       if(!isObject(x)||typeof x.name!=='string'||x.name.length>160)
         codeError('MCP_TOOL_NAME_INVALID');
       if(trading(x.name))codeError('BROKER_OR_TRADE_TOOL_VISIBLE');
       tools.add(x.name);
       if(tools.size>250)codeError('MCP_TOOL_LIST_TOO_LARGE');
     }
     // Both no-cursor and explicitly empty cursor indicate final page.
     const next=t.nextCursor??t.next_cursor??null;
     if(next!==null&&next!==undefined&&
       (typeof next!=='string'||next.length<1||next.length>4096||seenCursors.has(next)))
       codeError('MCP_CURSOR_INVALID');
     if(next)seenCursors.add(next);
     cursor=next||undefined;
     page++;
     if(page>8||(cursor&&page>=8))codeError('MCP_TOOL_DISCOVERY_INCOMPLETE');
   }while(cursor);
   if(!tools.has('chart_show')||!tools.has('chart_drawing_list'))
     codeError('MCP_READ_TOOLS_NOT_ADVERTISED');
   if(mcpV2&&(!tools.has('chart_status')||!tools.has('chart_drawing_add')))codeError('MCP_V2_REQUIRED_TOOLS_MISSING');
   return s;
 }
 // Startup promise is shared across concurrent show/list calls.
 const ready=()=>startup??(startup=initialize());
 async function call(name){
   const session=await ready();
   const r=(await rpc('tools/call',{
     name,arguments:name==='chart_status'?{}:{workspaceId:WORKSPACE}
   },session)).data;
   if(r.isError===true)codeError('MCP_READ_TOOL_ERROR');
   let data=r.structuredContent;
   if(!isObject(data)){
     if(!Array.isArray(r.content)||r.content.length!==1||
         r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||
         r.content[0].text.length>MAX_READ)
       codeError('MCP_READ_TOOL_CONTENT_INVALID');
     try{data=JSON.parse(r.content[0].text)}catch{
       codeError('MCP_READ_TOOL_JSON_INVALID');
     }
   }
   data=data?.data??data;
   if(name==='chart_status'&&mcpV2){
     if(!isObject(data)||data.peerId!==V2_PEER||data.activeWorkspaceId!==WORKSPACE)codeError('MCP_V2_PEER_OR_WORKSPACE_CHANGED');
     checkV2Metadata(data);return data;
   }
   if(!isObject(data)||data.workspaceId!==WORKSPACE)
     codeError('MCP_WORKSPACE_READ_MISMATCH');
   return data;
 }
 return Object.freeze({
   workspaceId:WORKSPACE,
   observeIdentity:async()=>mcpV2?call('chart_status'):codeError('MCP_V2_NOT_ENABLED'),
   show:async(id)=>id===WORKSPACE?call('chart_show'):codeError('WRONG_WORKSPACE'),
   list:async(id)=>id===WORKSPACE?call('chart_drawing_list'):codeError('WRONG_WORKSPACE')
 });
}
