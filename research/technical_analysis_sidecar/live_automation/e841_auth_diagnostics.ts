// Targeted one-shot authentication diagnostics using existing E820 credentials.
// Read-only MCP discovery and SELECT 1 against fixed restricted DB roles.
// No ADD, COMMIT, role changes, credential disclosure, or guessed introspection endpoint.
import postgres from 'npm:postgres@3.4.3';
const MCP_URL='https://mcp.openmarket.xyz/';
const id=(x:unknown)=>typeof x==='string'&&/^[A-Za-z0-9_.:@-]{8,128}$/.test(x);
const obj=(x:any)=>x!==null&&typeof x==='object'&&!Array.isArray(x);
async function bounded(response:Response,maximum:number){
 const reader=response.body?.getReader();
 if(!reader)throw Error('MCP_BODY_UNAVAILABLE');
 const decoder=new TextDecoder();let raw='',size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;
  size+=value.byteLength;if(size>maximum)throw Error('MCP_BODY_TOO_LARGE');
  raw+=decoder.decode(value,{stream:true});
 }return raw+decoder.decode()}finally{reader.releaseLock()}
}
async function provider(includeIdentity=false){
 const token=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'';
 if(token.length<20||token.length>8192)return {status:'TOKEN_UNAVAILABLE'};
 let next=0,session='',version='2025-03-26';
 let phase='INITIALIZE';
 async function rpc(method:string,params?:Record<string,unknown>){
  if(!['initialize','notifications/initialized','tools/list','tools/call'].includes(method))throw Error('METHOD_BLOCKED');
  if(method==='tools/call'&&params?.name!=='chart_status')throw Error('METHOD_BLOCKED');
  const n=++next,notify=method==='notifications/initialized';
  const headers=new Headers({authorization:'Bearer '+token,accept:'application/json, text/event-stream','content-type':'application/json'});
  if(session)headers.set('Mcp-Session-Id',session);
  if(method!=='initialize')headers.set('MCP-Protocol-Version',version);
  const res=await fetch(MCP_URL,{method:'POST',headers,redirect:'error',cache:'no-store',
   body:JSON.stringify({jsonrpc:'2.0',...(notify?{}:{id:n}),method,...(params?{params}:{})}),
   signal:AbortSignal.timeout(9000)});
  if(!res.ok)throw Error('MCP_HTTP_'+res.status);
  if(notify){await res.body?.cancel();return {}}
  const sid=res.headers.get('mcp-session-id');if(sid){if(!/^[A-Za-z0-9_.:-]{8,160}$/.test(sid))throw Error('SESSION_INVALID');session=sid}
  const raw=await bounded(res,method==='tools/list'?2097152:163840);
  const messages:any[]=[];
  if((res.headers.get('content-type')||'').includes('text/event-stream')){
   for(const block of raw.split(/\r?\n\r?\n/)){const d=block.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trim()).join('\n');
    if(d&&d!=='[DONE]')try{messages.push(JSON.parse(d))}catch{}}
  }else{messages.push(JSON.parse(raw))}
  const m=messages.find(x=>obj(x)&&x.id===n);
  if(!m||m.error||!obj(m.result))throw Error('MCP_ENVELOPE_INVALID');
  return m.result;
 }
 try{
  const init=await rpc('initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'fwios-e841-auth-diagnostics',version:'1.0.0'}});
  if(typeof init.protocolVersion!=='string'||!/^20\d{2}-\d\d-\d\d$/.test(init.protocolVersion))throw Error('MCP_PROTOCOL_INVALID');
  version=init.protocolVersion;
  // Observe whether actual authenticated provider response contains identity/scope
  // metadata. Do not interpret arbitrary metadata as an authoritative contract.
  const meta=[init,init._meta,init.auth,init.authorization,init.serverInfo].filter(obj);
  const metadataFields={agent_id_present:meta.some(x=>id(x.agentId??x.agent_id)),
   credential_id_present:meta.some(x=>id(x.credentialId??x.credential_id??x.tokenId??x.token_id)),
   scopes_present:meta.some(x=>Array.isArray(x.scopes)||typeof x.scope==='string'),
   expiry_present:meta.some(x=>typeof (x.expiresAtMs??x.expiresAt??x.expires_at??x.exp)==='number'||typeof (x.expiresAt??x.expires_at)==='string')};
  phase='INITIALIZED';await rpc('notifications/initialized');
  phase='TOOL_DISCOVERY';const names=new Set<string>();const cursors=new Set<string>();let cursor:string|undefined;
  for(let i=0;i<8;i++){
   const page=await rpc('tools/list',cursor?{cursor}:{});
   if(!Array.isArray(page.tools)||page.tools.length>250)throw Error('TOOL_LIST_INVALID');
   for(const tool of page.tools){if(!obj(tool)||typeof tool.name!=='string'||tool.name.length>160)throw Error('TOOL_NAME_INVALID');names.add(tool.name)}
   if(names.size>250)throw Error('TOOL_LIST_TOO_LARGE');
   const c=page.nextCursor??page.next_cursor;
   if(c===null||c===undefined||c===''){
    const discovery={status:'AUTHENTICATED_TOOL_DISCOVERY',read_tools_visible:names.has('chart_show')&&names.has('chart_drawing_list'),
     add_tool_visible:names.has('chart_drawing_add'),trade_named_tool_visible:[...names].some(n=>/(^|[_:/.-])(trade|order|broker|buy|sell|position)([_:/.-]|$)/i.test(n)),
     provider_metadata_fields:metadataFields,provider_scope_binding_verified:false};
    if(!includeIdentity)return discovery;
    if(!names.has('chart_status'))return {...discovery,agent_identity_status:'CHART_STATUS_NOT_ADVERTISED'};
    phase='CHART_STATUS';
    try{
     const reply=await rpc('tools/call',{name:'chart_status',arguments:{}});
     if(reply.isError===true)throw Error('CHART_STATUS_TOOL_ERROR');
     let raw=reply.structuredContent;
     if(!obj(raw)){
      if(!Array.isArray(reply.content)||reply.content.length!==1||reply.content[0]?.type!=='text'||typeof reply.content[0].text!=='string')throw Error('CHART_STATUS_CONTENT_INVALID');
      raw=JSON.parse(reply.content[0].text);
     }
     const x=raw?.data??raw;
     if(!obj(x))throw Error('CHART_STATUS_CONTENT_INVALID');
     // Only emit a documented, non-secret agent peer identifier, never token,
     // raw metadata, session IDs, or credentials. Presence is not scope proof.
     const peer=typeof x.peerId==='string'&&/^agent:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x.peerId)?x.peerId:null;
     const meta=[x,x._meta,x.auth,x.authorization].filter(obj);
     return {...discovery,agent_identity_status:peer?'AUTHENTICATED_PEER_OBSERVED':'PEER_ID_UNAVAILABLE',
      agent_peer_id:peer,active_workspace_matches:x.activeWorkspaceId==='Bff6ymmQ',
      status_metadata_fields:{
       credential_id_present:meta.some(y=>id(y.credentialId??y.credential_id??y.tokenId??y.token_id)),
       scopes_present:meta.some(y=>Array.isArray(y.scopes)||typeof y.scope==='string'),
       expiry_present:meta.some(y=>typeof (y.expiresAtMs??y.expiresAt??y.expires_at??y.exp)==='number'||typeof (y.expiresAt??y.expires_at)==='string')
      }};
    }catch{return {...discovery,agent_identity_status:'CHART_STATUS_FAILED_NO_RETRY'}}
   }
   if(typeof c!=='string'||c.length>4096||cursors.has(c))throw Error('CURSOR_INVALID');
   cursors.add(c);cursor=c;
  }throw Error('DISCOVERY_INCOMPLETE');
 }catch(e){const m=e instanceof Error?e.message:'';return {status:'AUTH_PROBE_FAILED',phase,reason:/^(MCP_[A-Z0-9_]+|TOOL_[A-Z0-9_]+|CURSOR_INVALID|DISCOVERY_INCOMPLETE|SESSION_INVALID)$/.test(m)?m:'TRANSPORT_OR_PARSE_ERROR'}}
}
// Report fixed error categories only; do not serialize error objects or DSNs.
function classifyNative(e:unknown){
 const x=e as {code?:string;name?:string;message?:string};
 const c=x?.code;
 if(typeof c==='string'&&['28000','28P01','42501','53300','57P03','CONNECT_TIMEOUT','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID'].includes(c))return c;
 if(x?.name==='URIError')return 'URI_DECODE_ERROR';
 if(x?.name==='TypeError')return 'CLIENT_TYPE_ERROR';
 const m=typeof x?.message==='string'?x.message:'';
 if(/certificate|\bTLS\b|\bSSL\b/i.test(m))return 'TLS_ERROR';
 if(/timeout|timed out/i.test(m))return 'CONNECTION_TIMEOUT';
 if(/network|unreachable|connection refused/i.test(m))return 'NETWORK_ERROR';
 return 'UNCLASSIFIED';
}
async function native(env:string,role:string){
 const dsn=Deno.env.get(env);
 if(!dsn)return {status:'DSN_UNPROVISIONED'};
 let url:URL;try{url=new URL(dsn)}catch{return {status:'DSN_INVALID'}}
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='db.ysjbmeukwbfnxnwqchuq.supabase.co'||url.port!=='5432'||url.username!==role||url.pathname!=='/postgres'||!url.password||url.search||url.hash)return {status:'DSN_SCOPE_INVALID'};
 // A URL parser may accept a bare percent even though postgres.js cannot
 // decode it. Inspect the exact original authority without exposing it.
 const prefix=url.protocol+'//'+role+':',suffix='@'+url.hostname+':5432/postgres';
 if(!dsn.startsWith(prefix)||!dsn.endsWith(suffix))return {status:'DSN_CANONICAL_SHAPE_REQUIRED'};
 const literal=dsn.slice(prefix.length,dsn.length-suffix.length);
 let decoded:string|undefined;
 try{decoded=decodeURIComponent(url.password)}catch{/* malformed percent */}
 const flags={uri_decode_valid:decoded!==undefined,literal_differs_from_decoded:decoded!==undefined&&literal!==decoded};
 if(decoded!==undefined&&decoded.length===0)return {status:'DSN_PASSWORD_EMPTY',...flags};
 async function attempt(password:string){
  let sql;
  try{
   sql=postgres({host:url.hostname,port:5432,database:'postgres',username:role,password,
    max:1,prepare:false,connect_timeout:5,idle_timeout:5,ssl:{rejectUnauthorized:true},connection:{statement_timeout:5000}});
   const rows=await sql.unsafe("select current_user::text as role,session_user::text as login,current_database() as db, (select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls");
   const ok=rows.length===1&&rows[0].role===role&&rows[0].login===role&&rows[0].db==='postgres'&&rows[0].tls===true;
   return {status:ok?'NATIVE_LOGIN_VERIFIED':'NATIVE_IDENTITY_OR_TLS_MISMATCH',error_code:null};
  }catch(e){return {status:'NATIVE_LOGIN_FAILED',error_code:classifyNative(e)};}
  finally{if(sql)await sql.end({timeout:5}).catch(()=>{})}
 }
 // Standard URI interpretation first. If the only ambiguity is percent
 // encoding, a single literal interpretation is a bounded diagnostic;
 // no mutation and no password guessing/rotation. Never echo either value.
 if(decoded===undefined){
  if(literal.length<1)return {status:'DSN_PASSWORD_EMPTY',...flags};
  const result=await attempt(literal);
  return {...result,...flags,password_interpretation:'LITERAL_MALFORMED_URI'};
 }
 const standard=await attempt(decoded);
 if(standard.status==='NATIVE_LOGIN_VERIFIED'||standard.error_code!=='28P01'||literal===decoded)
  return {...standard,...flags,password_interpretation:'URI_DECODED'};
 const second=await attempt(literal);
 return {...second,...flags,password_interpretation:'LITERAL_AFTER_URI_AUTH_FAILURE',standard_error_code:standard.error_code};
}
export async function runAuthDiagnostics(){
 const [openmarket,writer,verifier]=await Promise.all([provider(),native('FWIOS_E840_NATIVE_WRITER_DSN','fwios_chart_writer'),native('FWIOS_E841_NATIVE_VERIFIER_DSN','fwios_chart_receipt_verifier')]);
 return {status:'AUTH_DIAGNOSTICS_OBSERVED',openmarket,writer,verifier,chart_mutation:false,writer_enabled:false,automatic_drawing:false,auto_trade:false,portfolio_mutation:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'};
}

export async function runProviderIdentityDiagnostics(){
 return {status:'PROVIDER_IDENTITY_DIAGNOSTICS_OBSERVED',openmarket:await provider(true),chart_mutation:false,writer_enabled:false,automatic_drawing:false,auto_trade:false,portfolio_mutation:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'};
}
