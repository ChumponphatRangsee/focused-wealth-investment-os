// E8.20 — One-shot Production live-readonly runner contract.
// No fetch, Deno env, secrets, SQL, chart mutation, trading or scheduling.
export const RUNNER_VERSION='fwios-e820-one-shot-readonly-runner-v1';
export const UPSTREAM='https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/fwios-e819-live-first-readonly';
export const TOKEN_VAULT_NAME='fwios_e820_runner_token';
export const GATEWAY_VAULT_NAME='fwios_e820_gateway_legacy_anon_jwt';
export const ONE_SHOT_MODE='LIVE_READONLY_ONCE';
export const MAX_UPSTREAM_BYTES=128*1024;
const asObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const cleanWord=x=>typeof x==='string'&&/^[A-Z0-9_]{1,110}$/.test(x)?x:null;
const analysisId=x=>typeof x==='string'&&/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(x)?x:null;
export const validBody=x=>asObject(x)&&Object.keys(x).length===1&&x.mode===ONE_SHOT_MODE;
export const jwtShape=x=>typeof x==='string'&&x.length>=40&&x.length<=8192&&
  /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
export const safeToken=x=>typeof x==='string'&&x.length>=48&&x.length<=1024&&
  /^[A-Za-z0-9_-]+$/.test(x);
export function timingSafeEqual(a,b){
 if(!safeToken(a)||!safeToken(b)||a.length!==b.length)return false;
 let difference=0;
 for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
}
export const fixedSafety=Object.freeze({
 auto_trade:false,
 portfolio_mutation:false,
 chart_mutation:false,
 automatic_drawing:false,
 writer_enabled:false,
 cron_enabled:false,
 automatic_retry:false,
 shadow_automation:'OFF',
 capital_lineage_production_activation:'BLOCKED'
});
export const block=(reason,extra={})=>Object.freeze({
 version:RUNNER_VERSION,status:'BLOCKED',reason,...extra,...fixedSafety
});
// Sanitizes a response from the *fixed* verified E8.19. Even success cannot
// activate chart writer, mutate prices, or establish provider write scope.
export function summarizeUpstream(status,body){
 if(!Number.isSafeInteger(status)||!asObject(body))
   return block('UPSTREAM_BODY_INVALID');
 const upstreamStatus=cleanWord(body.status);
 const reason=cleanWord(body.reason);
 const fields={
  upstream_http_status:status,
  upstream_status:upstreamStatus,
  upstream_reason:reason,
  source_analysis_id:analysisId(body.source_analysis_id),
  chart_tab_required:false,
  producer_version:RUNNER_VERSION,
  proposals_count:Array.isArray(body.proposals)&&body.proposals.length<=10?
   body.proposals.length:null,
  skipped_count:Array.isArray(body.skipped)&&body.skipped.length<=10?
   body.skipped.length:null,
  provider_scope_certified:false,
  production_chart_writer_released:false
 };
 if(status===200&&['NOOP','READY_BUT_WRITER_DISABLED'].includes(upstreamStatus)
    &&body.auto_trade===false&&body.portfolio_mutation===false
    &&body.chart_mutation===false&&body.writer_enabled===false
    &&body.automatic_drawing===false&&body.cron_enabled===false)
   return Object.freeze({version:RUNNER_VERSION,
     status:'READONLY_LIVE_HTTP_VERIFIED',...fields,...fixedSafety});
 return block(status===401||status===403?'UPSTREAM_AUTH_BLOCKED':
   'UPSTREAM_BLOCKED_OR_UNVERIFIED',fields);
}
