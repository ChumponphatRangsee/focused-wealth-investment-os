// FWIOS E8.4: explicit, manual-only authenticated read-only LIVE smoke gate.
// CLI will NOT run without two exact opt-in flags + locally available credentials.
// No deployment, retry, trading, database mutation, chart write, persistence or cron.
export const LIVE_SMOKE_VERSION='fwios-e84-authenticated-readonly-smoke-v1';
export const EXPECTED_URL='https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/technical-analysis-sidecar-v1';
const PROHIBITED = Object.freeze({
  auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
  production_activation:false,write_authorized:false,automatic_retry:false,
  automatic_rollback:false,shadow_automation:'OFF',
  capital_lineage_production_activation:'BLOCKED'
});
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const status=(ok,reason,details={})=>Object.freeze({
  version:LIVE_SMOKE_VERSION,status:ok?'LIVE_READONLY_SMOKE_PASS':'BLOCKED',
  reason:ok?null:reason, ...PROHIBITED, ...details,
  release_approval:false,production_deployment_performed:false
});
const fail=reason=>status(false,reason);
function safeties(o){
  return ['auto_trade','portfolio_mutation','chart_annotations_allowed','production_activation']
    .every(k=>o?.[k]===false)&&o?.shadow_automation==='OFF'&&
    o?.capital_lineage_production_activation==='BLOCKED';
}
function jwtValid(s){
 return typeof s==='string'&&s.length>30&&s.length<8192&&
   /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s);
}
function exactUrl(u){
  if(u!==EXPECTED_URL)return false;
  try{
    const x=new URL(u);
    return x.protocol==='https:'&&x.username===''&&x.password===''&&
      x.search===''&&x.hash===''&&x.port===''&&
      x.pathname==='/functions/v1/technical-analysis-sidecar-v1';
  }catch{return false;}
}
const allowedFrames=['1D','4H'];
function validLegacy(v){
 if(!obj(v)||v.mode!=='MANUAL_TECHNICAL_ANALYSIS_DRAFT'||
     v.schema_version!=='ta-context-v2'||!safeties(v)||
     !Array.isArray(v.results)||v.results.length!==1)return null;
 const a=v.results[0];
 if(!obj(a)||a.asset!=='BTC'||a.quality_status!=='PASS'||
   !['bybit','okx'].includes(a.exchange)||a.quote_currency!=='USDT'||
   a.instrument!==(a.exchange==='bybit'?'BTCUSDT':'BTC-USDT')||
   !/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(a.analysis_id)||
   !obj(a.provider_provenance)||a.provider_provenance.market!=='SPOT'||
   a.provider_provenance.selected_provider!==a.exchange||
   !Array.isArray(a.frames)||a.frames.length!==3||
   !['1W','1D','4H'].every(tf=>a.frames.some(f=>f?.tf===tf&&f.status==='PASS'&&
       Number.isSafeInteger(f.closed_bars)&&f.closed_bars>=200))||
   a.market_context?.status!=='CLASSIFIED')return null;
 return {provider:a.exchange,analysis_id:a.analysis_id};
}
function validManual(v,legacy){
 if(!obj(v)||v.mode!=='MANUAL_READ_ONLY_CONTEXT_CANDIDATE'||
   v.status!=='READY_FOR_MANUAL_READ_ONLY_REVIEW'||!safeties(v)||
   v.write_authorized!==false||v.automatic_retry!==false||
   v.automatic_rollback!==false||v.source!=='SIDECAR_V6_VALIDATED_CLOSED_BARS'||
   v.provider!==legacy.provider||v.asset!=='BTC'||v.analysis_id!==legacy.analysis_id||
   v.request_authentication!=='REQUIRES_EXISTING_V6_AUTH_BOUNDARY'||
   v.structure_deployment!=='BLOCKED_UNMERGED_ENGINE'||
   !Array.isArray(v.frames)||v.frames.length!==2||
   v.frames.some(f=>!allowedFrames.includes(f?.tf))||
   new Set(v.frames.map(f=>f.tf)).size!==2)return false;
 return v.frames.every(f=>f.closed_bars>=200&&
   f.source_provider===legacy.provider&&
   f.source_instrument===(legacy.provider==='bybit'?'BTCUSDT':'BTC-USDT')&&
   typeof f.last_close==='string'&&Number.isFinite(Date.parse(f.last_close))&&
   finite(f.last_price)&&f.last_price>0&&finite(f.atr14)&&f.atr14>=0&&
   near(f.atr_pct,100*f.atr14/f.last_price)&&
   finite(f.latest_closed_volume)&&f.latest_closed_volume>=0&&
   finite(f.previous_20_closed_volume_mean)&&f.previous_20_closed_volume_mean>=0&&
   (f.previous_20_closed_volume_mean===0
      ? f.volume_ratio===null&&f.volume_status==='ZERO_DENOMINATOR'
      : near(f.volume_ratio,f.latest_closed_volume/f.previous_20_closed_volume_mean)&&
        f.volume_status==='AVAILABLE')&&
   f.structure?.status==='UNAVAILABLE'&&f.structure?.bos===null&&
   f.structure?.choch===null&&f.structure?.confirmation===false);
}
async function request(fetchImpl,url,headers,body,timeoutMs){
  let res;
  try{res=await fetchImpl(url,{
     method:'POST',headers,body:JSON.stringify(body),
     redirect:'error',signal:AbortSignal.timeout(timeoutMs)
  });}catch{return {ok:false,why:'LIVE_HTTP_NETWORK_OR_TIMEOUT'};}
  if(!res||res.type==='opaqueredirect'||!Number.isInteger(res.status))
    return {ok:false,why:'INVALID_HTTP_RESPONSE'};
  if(res.status!==200){
    return {ok:false,why:res.status===401||res.status===403?
      'AUTH_NOT_VERIFIED':res.status===503?
      'MANUAL_NOT_RELEASED_OR_UNAVAILABLE':res.status===400?
      'REQUEST_NOT_SUPPORTED_BY_DEPLOYED_VERSION':'LIVE_HTTP_NON_200'};
  }
  try{
    const responseText=await res.text();
    if(responseText.length>512000)return {ok:false,why:'RESPONSE_TOO_LARGE'};
    const x=JSON.parse(responseText);
    return {ok:true,data:x};
  }catch{return {ok:false,why:'INVALID_RESPONSE_JSON'};}
}
/**
 * Inject fetch in offline tests. Real calls require an explicit CLI with
 * credentials supplied by the operator's protected environment.
 * Do not store/log response bodies, JWTs or probe tokens.
 */
export async function runAuthenticatedReadOnlySmoke({
 url=EXPECTED_URL,jwt,probeToken,publicKey,fetchImpl=fetch,timeoutMs=120000
}={}){
 if(!exactUrl(url))return fail('WRONG_PRODUCTION_ENDPOINT');
 if(!jwtValid(jwt)||typeof probeToken!=='string'||probeToken.length<32||
    probeToken.length>4096||typeof publicKey==='string'&&
    (publicKey.startsWith('sb_secret_')||publicKey.startsWith('service_role')))
   return fail('PRIVATE_OPERATOR_CREDENTIALS_NOT_VERIFIED');
 if(publicKey!==undefined&&(typeof publicKey!=='string'||publicKey.length>1024||
    !publicKey.startsWith('sb_publishable_')))return fail('INVALID_OPTIONAL_PUBLIC_KEY');
 if(!Number.isInteger(timeoutMs)||timeoutMs<10000||timeoutMs>125000||
    typeof fetchImpl!=='function')return fail('INVALID_RUN_OPTIONS');
 const headers={'content-type':'application/json',
   'authorization':'Bearer '+jwt,'x-fwios-probe-token':probeToken};
 if(publicKey)headers.apikey=publicKey;
 const legacyResponse=await request(fetchImpl,url,headers,{assets:['BTC']},timeoutMs);
 if(!legacyResponse.ok)return fail('LEGACY_'+legacyResponse.why);
 const legacy=validLegacy(legacyResponse.data);
 if(!legacy)return fail('LEGACY_DATA_OR_PROVENANCE_GATE_FAILED');
 const manualResponse=await request(fetchImpl,url,headers,
   {assets:['BTC'],manual_context:'volume_atr'},timeoutMs);
 if(!manualResponse.ok)return fail('MANUAL_'+manualResponse.why);
 if(!validManual(manualResponse.data,legacy))
   return fail('MANUAL_DATA_OR_AUTH_BOUNDARY_NOT_VERIFIED');
 return status(true,null,{
   verified_venue:legacy.provider,frames_checked:Object.freeze(['1D','4H']),
   source_identity_binding:'MATCHED_LIVE_LEGACY_ANALYSIS_ID',
   raw_candle_data_logged:false,auth_token_logged:false,
   bos_choch:'UNAVAILABLE_NO_CERTIFIED_PROVIDER_NATIVE_ENGINE'
 });
}

// CLI has TWO explicit flags to prevent accidental live endpoint calls.
const invokedDirectly=typeof process!=='undefined'&&Array.isArray(process.argv)&&
  process.argv[1]&&new URL('file://'+process.argv[1]).pathname===new URL(import.meta.url).pathname;
if(invokedDirectly){
  const flags=process.argv.slice(2);
  if(flags.length!==2||!flags.includes('--run-readonly-live-smoke')||
    !flags.includes('--ack-existing-production-sidecar')){
    console.error('BLOCKED: explicit operator flags required (no request made).');
    process.exitCode=2;
  }else{
    const output=await runAuthenticatedReadOnlySmoke({
      jwt:process.env.FWIOS_TA_USER_JWT,
      probeToken:process.env.FWIOS_TA_PROBE_TOKEN,
      publicKey:process.env.FWIOS_TA_PUBLISHABLE_KEY||undefined
    });
    console.log(JSON.stringify(output));
    if(output.status!=='LIVE_READONLY_SMOKE_PASS')process.exitCode=1;
  }
}
