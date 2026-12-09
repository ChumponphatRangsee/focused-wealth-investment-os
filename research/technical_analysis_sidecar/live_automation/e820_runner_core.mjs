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
// E8.35: retain a narrow, actionable read-only proposal for an operator.
// The existing authenticated runner and scheduled mode stay unchanged.
// No arbitrary text, raw upstream object, credentials, or chart mutation.
function proposalDetails(body,upstreamStatus){
 const unavailable={proposal_details_status:'UNAVAILABLE',workspace_version:null,proposals:[]};
 if(body.workspace_id!=='Bff6ymmQ'||!Number.isSafeInteger(body.workspace_version)||
    body.workspace_version<1||!analysisId(body.source_analysis_id)||
    !Array.isArray(body.proposals)||body.proposals.length>2)return unavailable;
 if(upstreamStatus==='NOOP'&&body.proposals.length===0)
    return {proposal_details_status:'NOOP',workspace_version:body.workspace_version,proposals:[]};
 if(upstreamStatus!=='READY_BUT_WRITER_DISABLED'||body.proposals.length===0)return unavailable;
 const out=[],panes=new Set();
 for(const a of body.proposals){
  const m=typeof a?.idempotency_key==='string'&&/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):([HL]):([0-9]{13}):BREAK$/.exec(a.idempotency_key);
  if(!m||m[1]!==m[2])return unavailable;
  const pane=m[1]==='4H'?0:1,period=m[1]==='4H'?14400000:86400000;
  if(a.chartIndex!==pane||panes.has(pane)||a.tool!=='HorizontalLine'||
     !Array.isArray(a.anchors)||a.anchors.length!==1)return unavailable;
  const anchor=a.anchors[0],event=m[2]+':'+m[3]+':'+m[4]+':BREAK';
  const bos=a.text==='FWIOS BOS '+m[1]+' '+event;
  const choch=a.text==='FWIOS CHOCH '+m[1]+' '+event;
  const color=choch?'#E49A34':m[3]==='H'?'#2EAB64':'#D95763';
  if((!bos&&!choch)||anchor?.role!=='point'||!Number.isSafeInteger(anchor.time)||
     anchor.time<=Number(m[4])||anchor.time>=1e13||anchor.time%period!==0||
     typeof anchor.price!=='number'||!Number.isFinite(anchor.price)||anchor.price<=0||
     a.style?.color!==color||a.style?.lineWidth!==2||
     a.style?.lineStyle!==(choch?'dashed':'solid'))return unavailable;
  panes.add(pane);
  out.push({idempotency_key:a.idempotency_key,chartIndex:pane,tool:'HorizontalLine',
   anchors:[{role:'point',time:anchor.time,price:anchor.price}],text:a.text,
   style:{color,lineWidth:2,lineStyle:choch?'dashed':'solid'}});
 }
 return {proposal_details_status:'READY_FOR_OPERATOR_REVIEW',workspace_version:body.workspace_version,proposals:out};
}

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
     status:'READONLY_LIVE_HTTP_VERIFIED',...fields,...proposalDetails(body,upstreamStatus),...fixedSafety});
 return block(status===401||status===403?'UPSTREAM_AUTH_BLOCKED':
   'UPSTREAM_BLOCKED_OR_UNVERIFIED',fields);
}
