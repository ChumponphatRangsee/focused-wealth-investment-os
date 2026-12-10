import {isMcpV2,validMcpV2Evidence} from './mcp_v2_evidence.mjs';
// E8.36 real MCP transport candidate. No runtime registration, no automatic release.
// Binding and dispatch callbacks MUST be independent trusted server implementations.
// Deliberately NOT an approved Writer port; no fabricated scope or receipt.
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
function validateAdd(a){
 const match=typeof a?.text==='string'&&/^FWIOS (BOS|CHOCH) (4H|1D) ((4H|1D):([HL]):([0-9]{13}):BREAK)$/.exec(a.text);
 if(!match||match[2]!==match[4]||a.workspaceId!==WORKSPACE||a.tool!=='HorizontalLine'||
    a.chartIndex!==(match[2]==='4H'?0:1)||!Array.isArray(a.anchors)||a.anchors.length!==1)
   codeError('INVALID_FWIOS_DRAWING');
 const x=a.anchors[0],period=match[2]==='4H'?14400000:86400000;
 const color=match[1]==='CHOCH'?'#E49A34':match[5]==='H'?'#2EAB64':'#D95763';
 const lineStyle=match[1]==='CHOCH'?'dashed':'solid';
 if(x?.role!=='point'||!Number.isSafeInteger(x.time)||x.time<=Number(match[6])||
    x.time>=1e13||x.time%period!==0||x.time>Date.now()||
    Date.now()-x.time>period+600000||!Number.isFinite(x.price)||x.price<=0||
    a.style?.color!==color||a.style?.lineWidth!==2||a.style?.lineStyle!==lineStyle)
   codeError('INVALID_FWIOS_ANCHOR_OR_STYLE');
 const eventKey=WORKSPACE+'|BYBIT_SPOT|BTCUSDT|'+match[2]+'|'+match[3];
 return {eventKey,workspaceId:WORKSPACE,chartIndex:a.chartIndex,tool:'HorizontalLine',
    text:a.text,anchors:[{role:'point',time:x.time,price:x.price}],
    style:{color,lineWidth:2,lineStyle},narration:'FWIOS BTC closed-candle structure only; '+match[1]+'; '+eventKey};
}

// Documented provider ADD result: ok=true, drawingId and version.
// Require an independently read saved workspace + drawing attribution from
// the same authenticated MCP connection. This is observed HTTPS evidence,
// NOT a provider-signed receipt and NOT a database COMMIT authorization.
function memberIds(w){
 if(w?.workspaceId!==WORKSPACE||!Number.isSafeInteger(w.version)||!Array.isArray(w.drawings))
   codeError('WORKSPACE_MEMBERSHIP_UNVERIFIED');
 const ids=w.drawings.map(x=>x?.drawingId);
 if(ids.some(id=>typeof id!=='string'||id.length<8)||new Set(ids).size!==ids.length)
   codeError('WORKSPACE_MEMBERSHIP_UNVERIFIED');
 return ids;
}
function confirmReadback({before,after,listing,response,action,binding,permit}){
 const oldIds=memberIds(before),newIds=memberIds(after);
 if(response?.ok!==true||typeof response.drawingId!=='string'||
    !/^[A-Za-z0-9_-]{8,128}$/.test(response.drawingId)||
    !Number.isSafeInteger(response.version)||response.version<=before.version||
    before.version!==permit.expectedWorkspaceVersion||after.version!==response.version||
    oldIds.includes(response.drawingId)||newIds.length!==oldIds.length+1||
    !newIds.includes(response.drawingId)||!oldIds.every(id=>newIds.includes(id))||
    listing?.workspaceId!==WORKSPACE||!Array.isArray(listing.marks)||
    listing.marks.length!==newIds.length||
    new Set(listing.marks.map(x=>x?.drawingId)).size!==newIds.length||
    !newIds.every(id=>listing.marks.some(x=>x?.drawingId===id)))
   codeError('ADD_READBACK_MEMBERSHIP_OR_VERSION_UNVERIFIED');
 const matches=listing.marks.filter(x=>x?.text===action.text);
 const mark=matches.length===1?matches[0]:null;
 const saved=after.drawings.find(x=>x.drawingId===response.drawingId);
 const sameMark=x=>x?.drawingId===response.drawingId&&x.chartIndex===action.chartIndex&&
   x.tool==='HorizontalLine'&&x.text===action.text&&x.anchors?.length===1&&
   x.anchors[0].time===action.anchors[0].time&&x.anchors[0].price===action.anchors[0].price;
 if(!sameMark(mark)||!sameMark(saved)||mark.authorId!==binding.agentId||
    !['self','peer'].includes(mark.authorKind)||
    !['color','lineStyle','lineWidth'].every(k=>mark.style?.[k]===action.style[k]))
   codeError('ADD_READBACK_IDENTITY_OR_CONTENT_UNVERIFIED');
 return Object.freeze({
   kind:'OPENMARKET_AUTHENTICATED_ACK_READBACK_V1',workspace_id:WORKSPACE,
   event_key:action.eventKey,action_sha256:permit.hash,fence:permit.fence,
   credential_id:binding.credentialId,agent_id:binding.agentId,
   drawing_id:response.drawingId,expected_version:before.version,
   acknowledged_version:response.version,observed_version:after.version,
   chart_index:action.chartIndex,tool:'HorizontalLine',text:action.text,
   anchors:action.anchors.map(a=>Object.freeze({...a})),style:Object.freeze({...action.style}),
   author_kind:mark.authorKind,observed_at_ms:Date.now()
 });
}

/** Server-owned configuration only; not a public request interface.
 * @param {{token?:string,requestFetch?:typeof fetch,verifyBinding?:(token:string)=>Promise<any>,authorizeDispatch?:(input:any)=>any,release?:Record<string,unknown>}} [options]
 */
export function createCloudChartAddTransport({token,requestFetch=fetch,verifyBinding,authorizeDispatch,release}={}){
 if(typeof token!=='string'||token.length<20||token.length>8192||
    typeof requestFetch!=='function'||typeof verifyBinding!=='function'||typeof authorizeDispatch!=='function')codeError('SERVER_OPENMARKET_TOKEN_UNAVAILABLE');
 const mcpV2=isMcpV2(release);
 let requestId=1;let startup;let attempted=false;
 async function rpc(method,params,session){
   if(!['initialize','notifications/initialized','tools/list','tools/call'].includes(method))
     codeError('MCP_METHOD_BLOCKED');
   if(method==='tools/call'&&!['chart_show','chart_drawing_list','chart_drawing_add',...(mcpV2?['chart_status']:[])].includes(params?.name))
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
     clientInfo:{name:'fwios-e836-chart-add-transport',version:'1.0.0'}});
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
   if(!tools.has('chart_show')||!tools.has('chart_drawing_list')||!tools.has('chart_drawing_add'))
     codeError('MCP_READ_TOOLS_NOT_ADVERTISED');
   if(mcpV2&&!tools.has('chart_status'))codeError('MCP_V2_REQUIRED_TOOLS_MISSING');
   return s;
 }
 // Startup promise is shared across concurrent show/list calls.
 const ready=()=>startup??(startup=initialize());
 async function call(name,args={workspaceId:WORKSPACE}){
   const session=await ready();
   const r=(await rpc('tools/call',{
     name,arguments:args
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
   if(!isObject(data)||(name!=='chart_drawing_add'&&data.workspaceId!==WORKSPACE))
     codeError('MCP_WORKSPACE_READ_MISMATCH');
   return data;
 }
 return Object.freeze({
   kind:'E836_UNRELEASED_CHART_TRANSPORT',
   workspaceId:WORKSPACE,
   show:async(id)=>id===WORKSPACE?call('chart_show'):codeError('WRONG_WORKSPACE'),
   list:async(id)=>id===WORKSPACE?call('chart_drawing_list'):codeError('WRONG_WORKSPACE'),
   async add(action){
     if(attempted)codeError('ADD_ALREADY_ATTEMPTED_NO_RETRY');
     const normalized=validateAdd(action);
     // Both callbacks must be constructed in the trusted server deployment.
     // Neither tool visibility nor caller booleans establish provider identity.
     const binding=await verifyBinding(token);
     if(mcpV2?!validMcpV2Evidence(binding):(!binding||typeof binding.agentId!=='string'||binding.agentId.length<8||
       typeof binding.credentialId!=='string'||binding.credentialId.length<8||
       !Array.isArray(binding.scopes)||!binding.scopes.includes('mcp:read')||
       !binding.scopes.includes('mcp:chart')||binding.scopes.includes('mcp:trade')||
       !Number.isSafeInteger(binding.expiresAtMs)||binding.expiresAtMs<=Date.now()))
       codeError('PROVIDER_BINDING_UNVERIFIED');
     await ready();
     const before=await call('chart_show');
     memberIds(before);
     if(mcpV2){await call('chart_status',{});if(!validMcpV2Evidence(binding))codeError('MCP_V2_EVIDENCE_STALE');}
     const permit=await authorizeDispatch({action:normalized,agentId:binding.agentId,credentialId:binding.credentialId});
     if(!permit||permit.status!=='ADD_DISPATCHED'||permit.workspaceId!==WORKSPACE||
       permit.eventKey!==normalized.eventKey||typeof permit.fence!=='string'||
       !/^[0-9a-f]{64}$/.test(permit.hash??'')||
       permit.expectedWorkspaceVersion!==before.version||
       !Number.isSafeInteger(permit.leaseUntilMs)||permit.leaseUntilMs<=Date.now()+15000)
       codeError('DURABLE_DISPATCH_NOT_VERIFIED');
     if(attempted)codeError('ADD_ALREADY_ATTEMPTED_NO_RETRY');
     if(mcpV2&&!validMcpV2Evidence(binding))codeError('MCP_V2_EVIDENCE_STALE');
     attempted=true;
     const {eventKey,...args}=normalized;
     const response=await call('chart_drawing_add',args);
     if(response?.ok!==true||typeof response.drawingId!=='string'||response.drawingId.length<8||
        !Number.isSafeInteger(response.version)||response.version<=before.version)
       codeError('ADD_OUTCOME_UNKNOWN_NO_RETRY');
     const [after,listing]=await Promise.all([call('chart_show'),call('chart_drawing_list')]);
     const receipt=confirmReadback({before,after,listing,response,action:normalized,binding,permit});
     // Readback evidence is not a signed receipt and cannot advance the journal
     // while the approved durable COMMIT entrypoint is absent.
     return Object.freeze({status:'PROVIDER_ACK_AND_READBACK_OBSERVED',
       drawingId:response.drawingId,version:response.version,receipt,
       provider_readback_verified:true,production_commit_allowed:false});
   }
 });
}
