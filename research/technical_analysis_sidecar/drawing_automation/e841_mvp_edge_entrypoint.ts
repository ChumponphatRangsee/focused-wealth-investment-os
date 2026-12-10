// FWIOS E8.41 MVP: candidate replacement entrypoint for the existing E820 slug.
// Keep its original authenticated read-only mode; FULL_LOOP is explicit opt-in.
// This module exports a registration function: a deployment must supply a
// provider-authoritative binding resolver and pinned reviewed release config.
// No placeholder binding or automatic registration is permitted.
// Deployed as an isolated new Edge Function with verify_jwt=false, because
// pg_net uses a dedicated, strong Vault-authenticated custom header.
// The original read-only branch never writes. The new mode is chart ADD-only.
// No tables, Postgres functions, Cron or market price writes.
import postgres from 'npm:postgres@3.4.3';
import {runE841SingleRuntime,type VerifyBinding} from './e841_native_writer_runtime.ts';
import {createMcpV2Resolver} from './mcp_v2_evidence.mjs';
import {runHistoricalPreflight} from './e841_historical_preflight.ts';
import {runAuthDiagnostics,runProviderIdentityDiagnostics} from '../live_automation/e841_auth_diagnostics.ts';
import {readProductionLifecycle} from '../live_automation/e837_live_lifecycle.mjs';
import {
  RUNNER_VERSION,UPSTREAM,TOKEN_VAULT_NAME,GATEWAY_VAULT_NAME,validBody,jwtShape,
  timingSafeEqual,block,summarizeUpstream,MAX_UPSTREAM_BYTES
} from '../live_automation/e820_runner_core.mjs';

const PIN_NAME='fwios_e841_mcp_token_sha256';
const ENABLE_NAME='fwios_e841_mvp_enabled';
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
type RuntimeConfig={
  verifyBinding?:VerifyBinding;
  release:Readonly<Record<string,unknown>>;
  engineSha?:string;
  allowPinEnrollment?:boolean;
};
// Only trusted deployment code can register this handler. Never construct
// config from a request or from an unverified token payload.
export function serveE841MvpRunner(config:RuntimeConfig){
 if(!config||typeof config.release!=='object')throw Error('REVIEWED_MVP_CONFIG_UNAVAILABLE');
 const trustedRelease=Object.freeze({...config.release});
 const engineSha=config.engineSha;
 const allowPinEnrollment=config.allowPinEnrollment===true;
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
  const fullLoop=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&
    Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='LIVE_FULL_LOOP_ONCE';
  const authDiagnostics=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='AUTH_DIAGNOSTICS_ONCE';
  const providerIdentity=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='PROVIDER_IDENTITY_ONCE';
  const pinEnrollment=allowPinEnrollment&&parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='MCP_V2_PIN_ENROLL_ONCE';
  const historicalPreflight=parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&(parsed as Record<string,unknown>).mode==='MCP_V2_HISTORICAL_PREFLIGHT_ONCE';
  if(!fullLoop&&!authDiagnostics&&!providerIdentity&&!pinEnrollment&&!historicalPreflight&&!validBody(parsed))return reply(400,block('REQUEST_MODE_NOT_ALLOWED'));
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
  // Temporary, deployment-authorized, one-shot initial enrollment. The only
  // input is the fixed intent; no caller credential or arbitrary Vault name.
  // Never return/log the token or derived fingerprint. Unique Vault name
  // prevents overwrite; existing pin is not automatically rotated.
  if(pinEnrollment){
    try{
      const existing=await db.unsafe('SELECT count(*)::int as n FROM vault.secrets WHERE name=$1',[PIN_NAME]);
      if(existing.length!==1||existing[0].n!==0)return reply(409,block('MCP_V2_PIN_ALREADY_PRESENT_OR_UNVERIFIED'));
      const token=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'';
      if(token.length<20||token.length>8192)return reply(503,block('MCP_V2_TOKEN_UNAVAILABLE'));
      const pin=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
      // Initial enrollment only: verify exact reviewed peer/workspace and
      // required discovery with current existing server credential.
      await createMcpV2Resolver({expectedFingerprint:pin})(token);
      const created=await db.unsafe('SELECT vault.create_secret($1,$2,$3) IS NOT NULL as created',
       [pin,PIN_NAME,'FWIOS MCP V2 initial credential continuity pin; not a provider ID']);
      if(created.length!==1||created[0].created!==true)return reply(409,block('MCP_V2_PIN_ENROLLMENT_UNCERTAIN'));
      const check=await db.unsafe('SELECT decrypted_secret = $1 AS matches FROM vault.decrypted_secrets WHERE name=$2',[pin,PIN_NAME]);
      if(check.length!==1||check[0].matches!==true)return reply(409,block('MCP_V2_PIN_READBACK_UNVERIFIED'));
      return reply(200,{status:'MCP_V2_PIN_ENROLLED_AND_VERIFIED',chart_mutation:false,automatic_drawing:false,auto_trade:false,portfolio_mutation:false});
    }catch{return reply(409,block('MCP_V2_PIN_ENROLLMENT_STOP_NO_RETRY'));}
  }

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

  // The same existing E820 service token and gateway JWT were authenticated.
  // A server-side kill switch, reviewed release and live provider resolver are
  // all required. The HTTP body supplies no credentials, actions or release.
  if(historicalPreflight){
    try{
      const pins=await db.unsafe('SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name=$1',[PIN_NAME]);
      if(pins.length!==1||typeof pins[0].decrypted_secret!=='string'||typeof engineSha!=='string')return reply(503,block('HISTORICAL_PREFLIGHT_CONFIG_UNAVAILABLE'));
      const out=await runHistoricalPreflight({sourceJwt:gatewayJwt,probeToken:Deno.env.get('FWIOS_TA_PROBE_TOKEN')||'',chartToken:Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'',pin:pins[0].decrypted_secret,engineSha,release:trustedRelease});
      return reply(out.status==='HISTORICAL_PREFLIGHT_VERIFIED'?200:409,out);
    }catch{return reply(409,block('HISTORICAL_PREFLIGHT_FAILED_NO_RETRY'))}
  }
  if(fullLoop){
    // Private Vault configuration is read only after the existing service
    // authentication. Explicit env false is an additional emergency stop.
    let verifyBinding=config.verifyBinding;
    try{
      const rows=await db.unsafe('SELECT name,decrypted_secret FROM vault.decrypted_secrets WHERE name IN ($1,$2)',[PIN_NAME,ENABLE_NAME]);
      const enable=rows.filter(x=>x.name===ENABLE_NAME),pins=rows.filter(x=>x.name===PIN_NAME);
      if(enable.length!==1||enable[0].decrypted_secret!=='true'||Deno.env.get('FWIOS_E841_MVP_ENABLED')==='false')
        return reply(503,block('MVP_AUTOMATIC_DRAWING_DISABLED'));
      if(pins.length!==1||typeof pins[0].decrypted_secret!=='string'||!/^[a-f0-9]{64}$/.test(pins[0].decrypted_secret))
        return reply(503,block('MCP_V2_REVIEWED_PIN_UNAVAILABLE'));
      verifyBinding=createMcpV2Resolver({expectedFingerprint:pins[0].decrypted_secret});
    }catch{return reply(503,block('MVP_PRIVATE_CONFIG_UNAVAILABLE'))}
    if(typeof verifyBinding!=='function'||typeof engineSha!=='string'||!/^[0-9a-f]{40}$/.test(engineSha)||trustedRelease.release_gate_passed!==true)
      return reply(503,block('REVIEWED_MVP_CONFIG_UNAVAILABLE'));
    const chartToken=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'';
    const probeToken=Deno.env.get('FWIOS_TA_PROBE_TOKEN')||'';
    if(chartToken.length<20||chartToken.length>8192||probeToken.length<32||probeToken.length>4096)
      return reply(503,block('MVP_EXISTING_SOURCE_OR_CHART_CREDENTIAL_UNAVAILABLE'));
    try{
      const raw=await runE841SingleRuntime({sourceJwt:gatewayJwt,probeToken,chartToken,
        release:trustedRelease,verifyBinding,engineSha});
      const out=raw as Record<string,unknown>;
      const statuses=['NOOP','DUPLICATE_NOOP','RECORDED_AND_VERIFIED','BLOCKED',
        'STOP_FOR_REVIEW','UNKNOWN_OUTCOME_REVIEW_REQUIRED'];
      const status=typeof out.status==='string'&&statuses.includes(out.status)?out.status:'STOP_FOR_REVIEW';
      const uncertain=status==='UNKNOWN_OUTCOME_REVIEW_REQUIRED'||status==='STOP_FOR_REVIEW';
      const reason=typeof out.reason==='string'&&/^[A-Z0-9_]{1,160}$/.test(out.reason)?out.reason:null;
      const drawingId=typeof out.drawing_id==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(out.drawing_id)?out.drawing_id:null;
      const eventKey=typeof out.idempotency_key==='string'&&/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):[HL]:[0-9]{13}:BREAK$/.test(out.idempotency_key)?out.idempotency_key:null;
      const confirmed=status==='RECORDED_AND_VERIFIED'&&drawingId!==null&&eventKey!==null;
      const finalStatus=status==='RECORDED_AND_VERIFIED'&&!confirmed?'STOP_FOR_REVIEW':status;
      const safe={status:finalStatus,reason,workspace_id:'Bff6ymmQ',drawing_id:confirmed?drawingId:null,
        idempotency_key:eventKey,chart_mutation:confirmed?true:uncertain||finalStatus==='STOP_FOR_REVIEW'?null:false,
        journal_review_required:uncertain||finalStatus==='STOP_FOR_REVIEW'||out.journal_review_required===true,
        auto_trade:false,portfolio_mutation:false,automatic_retry:false,shadow_automation:'OFF',
        capital_lineage_production_activation:'BLOCKED'};
      console.info('FWIOS_E841_MVP_RESULT',JSON.stringify(safe));
      return reply(['NOOP','DUPLICATE_NOOP','RECORDED_AND_VERIFIED'].includes(finalStatus)?200:409,safe);
    }catch{
      // An unexpected exception is NOT a proof of zero chart side effects.
      return reply(409,{status:'STOP_FOR_REVIEW',reason:'MVP_OUTCOME_UNCERTAIN_NO_RETRY',
        chart_mutation:null,journal_review_required:true,auto_trade:false,portfolio_mutation:false,
        automatic_retry:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'});
    }
  }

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
}
