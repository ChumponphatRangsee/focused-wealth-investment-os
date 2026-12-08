// FWIOS E8.19 isolated one-shot READ-ONLY Cloud live preflight.
// Production deployment MUST require verify_jwt=true. NO chart mutation.
// No web tab, no Cron, no DB writes, no broker calls or order endpoints.
// Requires existing E8.15 operator secret in addition to JWT gateway check.
// Never exposes or accepts caller-supplied source tokens, URLs, tool names.
import {runLiveFirstReadOnly} from './live_source_reader.mjs';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';

const VERSION='fwios-e819-live-first-readonly-cloud-v1';
const respond=(httpStatus:number,result:Record<string,unknown>)=>{
 const safe:Record<string,unknown>={...result};
 // Reassert every invariant regardless of upstream data.
 Object.assign(safe,{
   version:VERSION,auto_trade:false,portfolio_mutation:false,
   chart_mutation:false,writer_enabled:false,automatic_drawing:false,
   automatic_retry:false,cron_enabled:false,shadow_automation:'OFF',
   capital_lineage_production_activation:'BLOCKED'
 });
 return new Response(JSON.stringify(safe),{status:httpStatus,headers:{
   'content-type':'application/json; charset=utf-8','cache-control':'no-store',
   'x-content-type-options':'nosniff'
 }});
};
const deny=(code:number,reason:string)=>respond(code,{status:'BLOCKED',reason});
const safeEqual=(a:string,b:string)=>{
 if(a.length!==b.length||a.length<24||a.length>4096)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
};
Deno.serve(async (req:Request)=>{
 if(req.method!=='POST')return deny(405,'POST_ONLY');
 // This endpoint is never an unauthenticated browser-hosted chart agent.
 // Gateway must enforce verify_jwt=true on the Edge deployment.
 const shared=Deno.env.get('FWIOS_E815_PROBE_ACCESS_SECRET')||'';
 if(!safeEqual(req.headers.get('x-fwios-e815-probe-secret')||'',shared))
   return deny(403,'OPERATOR_AUTH_REQUIRED');
 let body:unknown;
 try{body=await req.json()}catch{return deny(400,'EMPTY_OBJECT_BODY_REQUIRED')}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)
   return deny(400,'EMPTY_OBJECT_BODY_REQUIRED');

 const auth=req.headers.get('authorization')||'';
 const match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(auth);
 if(!match)return deny(401,'VALID_GATEWAY_JWT_REQUIRED');

 const sourceToken=Deno.env.get('FWIOS_TA_PROBE_TOKEN');
 const chartToken=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN');
 if(!sourceToken||sourceToken.length<32||!chartToken||chartToken.length<20)
   return deny(503,'CLOUD_SOURCE_OR_CHART_CREDENTIAL_NOT_CONFIGURED');
 let chart;
 try{chart=createCloudChartReadOnly({token:chartToken})}
 catch{return deny(503,'CLOUD_CHART_READER_NOT_CONFIGURED')}
 try{
   const decision=await runLiveFirstReadOnly({
      sourceJwt:match[1],probeToken:sourceToken,chartReadOnly:chart
   });
   // Use a narrow Record view because the fail-closed result union contains
   // fewer fields than successful preflight. No raw token/header is serialized.
   const fields:Record<string,unknown>=decision;
   const status=typeof fields.status==='string'?fields.status:'BLOCKED';
   // Only return allowlisted operational status data and non-secret prices.
   // Full source JSON, response headers, credentials never emitted.
   const verdict=status==='NOOP'||status==='READY_BUT_WRITER_DISABLED'?200:503;
   return respond(verdict,{
     status,reason:fields.reason??null,
     workspace_id:'Bff6ymmQ',
     workspace_version:fields.workspace_version??null,
     source_analysis_id:fields.source_analysis_id??null,
     preflight_status:fields.preflight_status??null,
     preflight_reason:fields.preflight_reason??null,
     proposals:fields.proposals??[],
     skipped:fields.skipped??[],review:fields.review??[],
     chart_tab_required:false,
     provider_scope_certified:false,
     production_chart_writer_released:false
   });
 }catch{
   return deny(503,'CLOUD_LIVE_READ_FAILED_NO_RETRY');
 }
});
