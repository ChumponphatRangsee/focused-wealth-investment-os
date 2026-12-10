// FWIOS E8.19: pinned, read-only, SERVER-SIDE Sidecar source adapter.
// Uses the existing protected Production Sidecar. NO chart tab, chart writes,
// database writes, trading, broker, secret disclosure, cron or autostart.
// This port must be constructed *inside* a trusted backend with server-owned
// credentials, never from client/user response JSON or browser-provided JWT.
//
// Source must still be validated by full_loop.mjs before any proposal.
// The shape below is a runtime port assertion, not provider scope attestation.
export const LIVE_SOURCE_VERSION='fwios-e819-pinned-sidecar-server-reader-v1';
const PROJECT='ysjbmeukwbfnxnwqchuq';
const FUNCTION='technical-analysis-sidecar-v1';
const URL='https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/technical-analysis-sidecar-v1';
const REQUIRE={assets:['BTC'],manual_context:'volume_atr_structure'};
const MAX_RESPONSE_BYTES=1024*1024;
const MAX_MS=16000;
const jwt=x=>typeof x==='string'&&x.length>=40&&x.length<=8192&&
 /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const token=x=>typeof x==='string'&&x.length>=32&&x.length<=4096;
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sameRequest=q=>isObject(q)&&Object.keys(q).length===2&&
 Object.keys(REQUIRE).every(k=>Object.hasOwn(q,k))&&
 Array.isArray(q.assets)&&q.assets.length===1&&q.assets[0]==='BTC'&&
 q.manual_context==='volume_atr_structure';

// Fetches at most 1 MiB. This intentionally does not log or emit HTTP
// headers/secret, raw error bodies or a server-controlled redirect location.
async function readBounded(response){
 const type=response.headers?.get?.('content-type')||'';
 if(!type.toLowerCase().includes('application/json'))
   throw Error('SIDECAR_CONTENT_TYPE_INVALID');
 const length=Number(response.headers?.get?.('content-length')||0);
 if(!Number.isFinite(length)||length>MAX_RESPONSE_BYTES)
   throw Error('SIDECAR_BODY_TOO_LARGE');
 if(!response.body||typeof response.body.getReader!=='function'){
   // Deliberately reject undocumented adapters which bypass the byte cap.
   throw Error('SIDECAR_BODY_STREAM_UNAVAILABLE');
 }
 const reader=response.body.getReader();
 const parts=[];
 let size=0;
 try{
   while(true){
     const item=await reader.read();
     if(item.done)break;
     if(!(item.value instanceof Uint8Array))throw Error('SIDECAR_BODY_INVALID');
     size+=item.value.byteLength;
     if(size>MAX_RESPONSE_BYTES)throw Error('SIDECAR_BODY_TOO_LARGE');
     parts.push(item.value);
   }
 }finally{
   reader.releaseLock();
 }
 const all=new Uint8Array(size);let offset=0;
 for(const part of parts){all.set(part,offset);offset+=part.byteLength;}
 let parsed;
 try{parsed=JSON.parse(new TextDecoder().decode(all))}
 catch{throw Error('SIDECAR_JSON_INVALID');}
 if(!isObject(parsed))throw Error('SIDECAR_BODY_NOT_OBJECT');
 return parsed;
}
const blocked=(reason)=>Object.freeze({
 version:LIVE_SOURCE_VERSION,status:'BLOCKED',reason,
 auto_trade:false,portfolio_mutation:false,chart_mutation:false,
 chart_annotations_allowed:false,writer_enabled:false,
 shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'
});

/**
 * Construct ONLY in trusted server-side code using existing Supabase Secrets.
 * sourceJwt must be a valid gateway JWT (not a publishable sb_ key).
 * probeToken is FWIOS_TA_PROBE_TOKEN, never put into a browser bundle.
 * No environment variables or endpoint URLs accepted in caller input.
 *
 * trustBoundary: the boolean port attributes mean "server-provided credential
 * present", not remote signature attestation. The actual Sidecar JWT/probe is
 * checked by the deployed gateway/handler. The consumer rejects non-200 and
 * invalid payload, and may not treat this adapter as a chart writer grant.
 */
/** @param {{sourceJwt?:string,probeToken?:string,requestFetch?:typeof fetch}} [options] */
export function createPinnedSidecarSource({
 sourceJwt,probeToken,requestFetch=fetch
}={}){
 const configured=jwt(sourceJwt)&&token(probeToken)&&
   typeof requestFetch==='function';
 const port={
   kind:'PINNED_V9_AUTHENTICATED_SUPABASE_READER',
   projectId:PROJECT,functionSlug:FUNCTION,runtimeVersion:9,
   jwtVerified:configured,probeVerified:configured,
   async call(request){
     if(!configured)throw Error('SERVER_SIDECAR_CREDENTIALS_UNAVAILABLE');
     if(!sameRequest(request))throw Error('SIDECAR_REQUEST_NOT_ALLOWLISTED');
     let reply;
     try{
       reply=await requestFetch(URL,{
         method:'POST',redirect:'error',cache:'no-store',
         headers:{
           'authorization':'Bearer '+sourceJwt,
           'apikey':sourceJwt,
           'x-fwios-probe-token':probeToken,
           'content-type':'application/json',
           'accept':'application/json'
         },
         body:JSON.stringify(REQUIRE),
         signal:AbortSignal.timeout(MAX_MS)
       });
     }catch{
       throw Error('SIDECAR_NETWORK_UNAVAILABLE_NO_RETRY');
     }
     if(!reply||typeof reply.status!=='number')throw Error('SIDECAR_INVALID_RESPONSE');
     // Never read/log the raw body for an HTTP error (could contain secrets).
     if(reply.status!==200){
       return {statusCode:reply.status,body:blocked(
         [401,403].includes(reply.status)?'SIDECAR_AUTH_FAILED':
           'SIDECAR_HTTP_NON_200')};
     }
     return {statusCode:200,body:await readBounded(reply)};
   }
 };
 return Object.freeze(port);
}

// A single read-only workflow composing the existing *unchanged* v9 full-loop
// validator and OpenMarket Cloud show/list port. No chart tab is needed:
// the Sidecar sources Bybit and the MCP port reads saved workspace state.
// No release object or writer port can ever be forwarded by this wrapper.
/** @param {{sourceJwt?:string,probeToken?:string,requestFetch?:typeof fetch,chartReadOnly?:{workspaceId:string,show:Function,list:Function},clock?:()=>number}} [options] */
export async function runLiveFirstReadOnly({
  sourceJwt,probeToken,requestFetch=fetch,chartReadOnly,clock=Date.now
}={}){
  if(!chartReadOnly||
    chartReadOnly.workspaceId!=='Bff6ymmQ'||
    typeof chartReadOnly.show!=='function'||
    typeof chartReadOnly.list!=='function'){
    return blocked('SERVER_CLOUD_CHART_SHOW_LIST_UNAVAILABLE');
  }
  // Ensure the chart adapter used by this path cannot expose a write method
  // to the imported orchestrator. The underlying existing full-loop defaults
  // to writer disabled and cannot invoke chart.add on this port.
  const chart=Object.freeze({
    workspaceId:'Bff6ymmQ',
    show:()=>chartReadOnly.show('Bff6ymmQ'),
    list:()=>chartReadOnly.list('Bff6ymmQ')
  });
  const source=createPinnedSidecarSource({sourceJwt,probeToken,requestFetch});
  if(!source.jwtVerified||!source.probeVerified)
    return blocked('SERVER_SIDECAR_CREDENTIALS_UNAVAILABLE');
  const {runFullLoopCandidate}=await import('./full_loop.mjs');
  const answer=await runFullLoopCandidate({source,chart,clock});
  // Successful source + chart read may produce a PROPOSALS_READY candidate,
  // but this endpoint always reports the writer disabled.
  if(answer.chart_mutation===true||answer.writer_enabled===true)
    return blocked('READ_ONLY_RELEASE_INVARIANT_VIOLATION');
  return Object.freeze({
    ...answer,live_source_reader_version:LIVE_SOURCE_VERSION,
    chart_tab_required:false,
    auto_trade:false,portfolio_mutation:false,chart_mutation:false,
    writer_enabled:false
  });
}
