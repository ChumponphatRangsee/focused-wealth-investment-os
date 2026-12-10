// Production historical preflight only. Actual authenticated market and chart
// evidence; no journal mutations, provider ADD, synthetic event or time override.
import {createPinnedSidecarSource} from './live_source_reader.mjs';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
import {runFullLoopCandidate} from './full_loop.mjs';
import {openNativeJournal} from './e840_native_writer_connection.ts';
import {preflightNativeVerifier} from './e841_native_verifier_connection.mjs';
import {createMcpV2Resolver,validBindingForRelease} from './mcp_v2_evidence.mjs';
const W='Bff6ymmQ';
const flags={test_mode:'HISTORICAL_PREFLIGHT_ONLY',chart_mutation:false,journal_mutation:false,
 auto_trade:false,portfolio_mutation:false,automatic_retry:false,shadow_automation:'OFF',
 capital_lineage_production_activation:'BLOCKED'};
const stop=(reason:string)=>({status:'HISTORICAL_PREFLIGHT_BLOCKED',reason,...flags});
type Inputs={sourceJwt:string;probeToken:string;chartToken:string;pin:string;engineSha:string;release:Readonly<Record<string,unknown>>};
export async function runHistoricalPreflight({sourceJwt,probeToken,chartToken,pin,engineSha,release}:Inputs){
 let native:Awaited<ReturnType<typeof openNativeJournal>>|undefined;
 try{
   if(!/^[a-f0-9]{40}$/.test(engineSha))return stop('ENGINE_PIN_INVALID');
   const verifyBinding=createMcpV2Resolver({expectedFingerprint:pin});
   const binding=await verifyBinding(chartToken);
   if(!validBindingForRelease(binding,release))return stop('MCP_BINDING_INVALID');
   const pinned=createPinnedSidecarSource({sourceJwt,probeToken});
   const actual=await pinned.call({assets:['BTC'],manual_context:'volume_atr_structure'});
   const chart=createCloudChartReadOnly({token:chartToken,mcpV2:true});
   await chart.observeIdentity();
   const [workspace,listing]=await Promise.all([chart.show(W),chart.list(W)]);
   // Original validator on the unchanged actual response. No write port supplied.
   const plan=await runFullLoopCandidate({source:{...pinned,call:async()=>actual},
     chart:{workspaceId:W,show:async()=>workspace,list:async()=>listing}});
   if(!['NOOP','READY_BUT_WRITER_DISABLED'].includes(plan.status))return stop('LIVE_SOURCE_OR_WORKSPACE_INVALID');
   const body=actual.body,preview=body.structure_preview;
   const now=Date.now();
   const candidates:any[]=[];
   for(const f of preview.frames){
     const tf=f.tf,period=tf==='4H'?14400000:tf==='1D'?86400000:0;
     if(!period||!Array.isArray(f.latest_confirmed_breaks))continue;
     const pane=tf==='4H'?0:1,last=Date.parse(f.last_close);
     for(const e of f.latest_confirmed_breaks){
       const t=Date.parse(e.confirmed_at),m=new RegExp('^'+tf+':([HL]):([0-9]{13}):BREAK$').exec(e.id??'');
       if(!m||!Number.isSafeInteger(t)||t%period||t<=Number(m[2])||t>=last||t>now||
          !['BOS','CHOCH'].includes(e.type)||e.level_id!==e.id.slice(0,-6)||
          e.confirmation_scope!=='CLOSED_CANDLE_HEURISTIC_ONLY'||
          !Number.isFinite(e.break_level)||e.break_level<=0||!Number.isFinite(e.close)||e.close<=0||
          !((m[1]==='H'&&e.direction==='UP'&&e.close>e.break_level)||(m[1]==='L'&&e.direction==='DOWN'&&e.close<e.break_level)))continue;
       const label='FWIOS '+e.type+' '+tf+' '+e.id;
       const lines=listing.marks.filter((x:any)=>x.chartIndex===pane&&x.tool==='HorizontalLine');
       const duplicate=listing.marks.some((x:any)=>x.text===label);
       const collision=lines.some((x:any)=>Number.isFinite(x.anchors?.[0]?.price)&&
         Math.abs(x.anchors[0].price-e.break_level)<=1e-9*Math.max(1,Math.abs(x.anchors[0].price),e.break_level));
       candidates.push({tf,type:e.type,direction:e.direction,event_id:e.id,
         event_key:W+'|BYBIT_SPOT|BTCUSDT|'+tf+'|'+e.id,confirmed_at:e.confirmed_at,
         current_last_close:f.last_close,break_level:e.break_level,close:e.close,label,
         pane,duplicate,collision,capacity_ok:lines.length<4,
         stale_for_native_reserve:now-t>period+600000});
     }
   }
   candidates.sort((a,b)=>Date.parse(b.confirmed_at)-Date.parse(a.confirmed_at));
   const selected=candidates.find(e=>!e.duplicate&&!e.collision&&e.capacity_ok)??null;
   if(!selected)return {...stop('NO_ELIGIBLE_HISTORICAL_EVENT'),historical_candidate_count:candidates.length};
   native=await openNativeJournal({agentId:binding.agentId,engineSha,analysisId:body.analysis_id});
   const journal=await native.journal.readStatus({scope:W});
   const verifier=await preflightNativeVerifier({verifyBinding,release});
   if(verifier.status!=='NATIVE_VERIFIER_READY'||verifier.agent_id!==binding.agentId||verifier.credential_id!==binding.credentialId||
      journal.status!=='CLEAR'||journal.lease_state!=='IDLE'||journal.unresolved_count!==0)
      return stop('NATIVE_PORT_PREFLIGHT_UNVERIFIED');
   return {status:'HISTORICAL_PREFLIGHT_VERIFIED',...flags,workspace_id:W,
     engine_sha:engineSha,source_analysis_id:body.analysis_id,live_plan_status:plan.status,
     workspace_version:workspace.version,existing_drawings:listing.marks.length,
     historical_candidate_count:candidates.length,selected,
     native_writer_ready:true,native_verifier_ready:true,journal_status:journal.status,
     reserve_executed:false,add_executed:false,commit_executed:false,
     reason:selected.stale_for_native_reserve?'EXISTING_NATIVE_RESERVE_REJECTS_STALE_CLOSE':'HISTORICAL_EVENT_NOT_LATEST_CLOSE'};
 }catch{return stop('HISTORICAL_PREFLIGHT_FAILED_NO_RETRY')}
 finally{if(native)await native.close().catch(()=>{})}
}
