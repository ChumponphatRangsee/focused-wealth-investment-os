// FWIOS E8.20: one-shot service-to-service LIVE READ-ONLY probe.
// Deployed as an isolated new Edge Function with verify_jwt=false, because
// pg_net uses a dedicated, strong Vault-authenticated custom header.
// This function is NEVER an OpenMarket writer, broker client or scheduler.
// No tables, Postgres functions, Cron or market price writes.
import postgres from 'npm:postgres@3.4.3';
import {runAuthDiagnostics,runProviderIdentityDiagnostics} from './e841_auth_diagnostics.ts';
import {readProductionLifecycle} from './e837_live_lifecycle.mjs';
import {
  RUNNER_VERSION,UPSTREAM,TOKEN_VAULT_NAME,GATEWAY_VAULT_NAME,validBody,jwtShape,
  timingSafeEqual,block,summarizeUpstream,MAX_UPSTREAM_BYTES
} from './e820_runner_core.mjs';

const dbUrl=Deno.env.get('SUPABASE_DB_URL');
const db=dbUrl?postgres(dbUrl,{prepare:false,max:1}):null;
const reply=(code:number,obj:Record<string,unknown>)=>
 new Response(JSON.stringify(obj),{status:code,headers:{
  'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store',
  'x-content-type-options':'nosniff'
 }});
async function boundedJson(response:Response):Promise<Record<string,unknown>>{
  const contentType=response.headers.get('content-type')||'';
  if(!contentType.toLowerCase().includes('application/json'))
    throw new Error('UPSTREAM_NOT_JSON');
  const size=Number(response.headers.get('content-length')||0);
  if(!Number.isFinite(size)||size>MAX_UPSTREAM_BYTES)
    throw new Error('UPSTREAM_BODY_TOO_LARGE');
  if(!response.body)throw new Error('UPSTREAM_BODY_UNAVAILABLE');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array))throw new Error('UPSTREAM_BODY_INVALID');
      total+=value.byteLength;
      if(total>MAX_UPSTREAM_BYTES)throw new Error('UPSTREAM_BODY_TOO_LARGE');
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const result=new Uint8Array(total);let offset=0;
  for(const x of chunks){result.set(x,offset);offset+=x.byteLength;}
  let parsed:unknown;
  try{parsed=JSON.parse(new TextDecoder().decode(result))}
  catch{throw new Error('UPSTREAM_BODY_INVALID_JSON')}
  if(parsed===null||typeof parsed!=='object'||Array.isArray(parsed))
    throw new Error('UPSTREAM_BODY_INVALID_OBJECT');
  return parsed as Record<string,unknown>;
}
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return reply(405,block('POST_ONLY'));
  // Entire request must be a short, specific one-shot intent, not an
  // arbitrary procedure, URL, OpenMarket or trading instruction.
  const length=Number(req.headers.get('content-length')||0);
  if(!Number.isFinite(length)||length>1024)return reply(400,block('INVALID_REQUEST_SIZE'));
  let parsed:unknown;
  try{
    const raw=await req.text();
    if(raw.length>1024)throw new Error('TOO_LARGE');
    parsed=JSON.parse(raw);
  }catch{return reply(400,block('INVALID_JSON_BODY'))}
  const authDiagnostics=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='AUTH_DIAGNOSTICS_ONCE';
  const providerIdentity=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='PROVIDER_IDENTITY_ONCE';
  if(!authDiagnostics&&!providerIdentity&&!validBody(parsed))return reply(400,block('LIVE_READONLY_ONCE_ONLY'));
  // Reject malformed/missing headers before opening any database connection.
  // New Vault token is exactly 32 secure random bytes encoded as 64 hex chars.
  const provided=req.headers.get('x-fwios-e820-runner-token')||'';
  if(!/^[0-9a-f]{64}$/.test(provided))
    return reply(403,block('RUNNER_SERVICE_AUTH_REQUIRED'));
  if(!db)return reply(503,block('DATABASE_VAULT_UNAVAILABLE'));

  // Read the one dedicated strong token via existing Supabase Vault.
  // Never return or log the decrypted value, request header, or SQL error.
  let expected:string|null=null;
  try{
    const rows=await db.unsafe(
      'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name=$1 LIMIT 1',
      [TOKEN_VAULT_NAME]
    );
    expected=typeof rows?.[0]?.decrypted_secret==='string'?
      rows[0].decrypted_secret:null;
  }catch{return reply(503,block('RUNNER_VAULT_READ_FAILED'))}
  if(!timingSafeEqual(provided,expected))
    return reply(403,block('RUNNER_SERVICE_AUTH_REQUIRED'));
  if(authDiagnostics)return reply(200,await runAuthDiagnostics());
  if(providerIdentity)return reply(200,await runProviderIdentityDiagnostics());

  // Legacy anon JWT is a public, project-enabled credential used only
  // to pass the E8.19 JWT gateway. The Edge runtime does NOT reliably
  // provision SUPABASE_ANON_KEY in the enabled legacy JWT format.
  // Read the pinned public JWT via a separate private Vault entry AFTER
  // the dedicated service-to-service bearer token was authenticated.
  // E8.19 still requires its own operator secret, and the Sidecar separately
  // checks its existing probe token. Never use a service_role credential.
  let gatewayJwt:string|null=null;
  try{
    const jwtRows=await db.unsafe(
      'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name=$1 LIMIT 1',
      [GATEWAY_VAULT_NAME]
    );
    gatewayJwt=typeof jwtRows?.[0]?.decrypted_secret==='string'?
      jwtRows[0].decrypted_secret:null;
  }catch{return reply(503,block('GATEWAY_JWT_VAULT_READ_FAILED'))}
  if(typeof gatewayJwt!=='string'||!jwtShape(gatewayJwt))
    return reply(503,block('GATEWAY_JWT_NOT_CONFIGURED'));
  const operatorSecret=Deno.env.get('FWIOS_E815_PROBE_ACCESS_SECRET')||'';
  if(operatorSecret.length<24)
    return reply(503,block('INTERNAL_OPERATOR_SECRET_NOT_CONFIGURED'));

  let upstream:Response;
  try{
    upstream=await fetch(UPSTREAM,{
      method:'POST',redirect:'error',cache:'no-store',
      headers:{
        authorization:'Bearer '+gatewayJwt,
        apikey:gatewayJwt,
        'x-fwios-e815-probe-secret':operatorSecret,
        'content-type':'application/json',
        accept:'application/json'
      },
      body:'{}',
      signal:AbortSignal.timeout(50000)
    });
  }catch{
    return reply(503,block('UPSTREAM_NETWORK_FAILURE_NO_RETRY'));
  }
  let data:Record<string,unknown>;
  try{data=await boundedJson(upstream)}
  catch{return reply(503,block('UPSTREAM_JSON_INVALID_OR_OVERSIZED'))}
  const result=summarizeUpstream(upstream.status,data);
  // Operational logs are safe and fixed-vocabulary; HTTP receipt persists
  // under pg_net without logging service credentials.
  console.info('FWIOS_E820_READONLY_ONE_SHOT',
    JSON.stringify({status:result.status,upstream_http_status:upstream.status}));
  if(result.status==='READONLY_LIVE_HTTP_VERIFIED'){
    const fields=result as unknown as Record<string,unknown>;
    const lifecycle=await readProductionLifecycle({db,
      chartToken:Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'',
      expectedVersion:fields.workspace_version});
    return reply(200,{...fields,drawing_lifecycle:lifecycle});
  }
  return reply(424,result as unknown as Record<string,unknown>);
});
