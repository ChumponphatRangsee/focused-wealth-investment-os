// FWIOS E7.5 — pure, bounded, read-only OpenMarket evidence validator.
// Consumes caller-supplied snapshots. No connector, network, persistent journal or chart writes.
export const EVIDENCE_VERSION = 'fwios-e75-readonly-evidence-v1';
const TARGET = 'Bff6ymmQ';
const TRANSFORM = 'BYBIT_SPOT|BTCUSDT';
const SAFETY = Object.freeze({
  auto_trade:false, chart_annotations_allowed:false, portfolio_mutation:false,
  production_activation:false, shadow_automation:'OFF', capital_lineage_production_activation:'BLOCKED',
  write_authorized:false, automatic_retry:false, automatic_rollback:false
});
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const uniq=rows=>Array.isArray(rows)&&rows.every(x=>typeof x?.drawingId==='string'&&x.drawingId.length>0)&&new Set(rows.map(x=>x.drawingId)).size===rows.length;
const sortMarks=marks=>marks.map(m=>({
  drawingId:m.drawingId,chartIndex:m.chartIndex,tool:m.tool,text:m.text,
  anchors:m.anchors,style:m.style,authorKind:m.authorKind,authorId:m.authorId,transformation:m.transformation
})).sort((a,b)=>a.drawingId.localeCompare(b.drawingId));
const sortDrawings=ds=>ds.map(d=>({drawingId:d.drawingId,chartIndex:d.chartIndex,tool:d.tool,text:d.text,anchors:d.anchors})).sort((a,b)=>a.drawingId.localeCompare(b.drawingId));
const fixedWorkspace=w=>({
  workspaceId:w.workspaceId,name:w.name,scratch:w.scratch,temporary:w.temporary,
  layout:w.layout,panes:w.panes,indicators:w.indicators
});
const boundary=Object.freeze({
  document_membership_observation_only:true,
  endpoint_author_metadata_not_independently_authenticated:true,
  events_absence_is_not_proof_of_no_operations:true,
  pending_intents_zero_is_not_transaction_receipt:true,
  live_rendering_verified:false,timeout_execution_verified:false,operation_causality_verified:false,
  independent_server_commit_receipt_verified:false,atomic_cas_verified:false
});
function outcome(status,reason,details={}){
  return {version:EVIDENCE_VERSION,mode:'READ_ONLY_EVIDENCE',status,reason,
    ...SAFETY,evidence_limits:{...boundary},...details};
}
function validatePair(pair){
  if(!isObj(pair)||!isObj(pair.workspace)||!isObj(pair.drawingList))return 'MISSING_SNAPSHOT';
  const w=pair.workspace,d=pair.drawingList;
  if(w.workspaceId!==TARGET||d.workspaceId!==TARGET||w.name!=='FWIOS AI Analyst — BTC'||
     w.temporary!==false||w.scratch!==false||w.layout?.mode!=='2H'||
     !Number.isSafeInteger(w.version)||w.version<0)return 'WORKSPACE_IDENTITY_OR_VERSION';
  const panes=[{chartIndex:0,exchange:'BYBIT_SPOT',symbol:'BTCUSDT',interval:'4h'},
               {chartIndex:1,exchange:'BYBIT_SPOT',symbol:'BTCUSDT',interval:'1d'}];
  if(!Array.isArray(w.panes)||w.panes.length!==2||!panes.every((p,i)=>
      Object.entries(p).every(([k,v])=>w.panes[i]?.[k]===v))||!Array.isArray(w.indicators))
    return 'MARKET_PANE_OR_INDICATOR_SCHEMA';
  if(!uniq(w.drawings)||!uniq(d.marks)||w.drawings.length!==d.marks.length)
    return 'DRAWING_INVENTORY_INVALID';
  for(const doc of w.drawings){
    const m=d.marks.find(x=>x.drawingId===doc.drawingId);
    if(!m||m.chartIndex!==doc.chartIndex||m.tool!==doc.tool||m.text!==doc.text||
       !eq(m.anchors,doc.anchors)||m.workspaceId!==TARGET||m.presence!=='live')
      return 'DOCUMENT_LIST_MISMATCH';
    if(m.transformation!==TRANSFORM||![0,1].includes(m.chartIndex)||!Array.isArray(m.anchors)||
       m.anchors.length!==1||!isObj(m.anchors[0])||
       !Number.isSafeInteger(m.anchors[0].time)||!Number.isFinite(m.anchors[0].price)||
       m.anchors[0].price<=0)return 'DRAWING_ANCHOR_OR_MARKET_INVALID';
  }
  return null;
}
/**
 * @param {{before:{workspace:any,drawingList:any},after:{workspace:any,drawingList:any},
 *  events:any,connection:any}} input
 * Read-only caller-supplied evidence; no receipt, no proof of event completeness/freshness/authenticity.
 */
export function validateLiveRecoveryEvidence(input){
  if(!isObj(input))return outcome('BLOCKED','INVALID_INPUT');
  const {before,after,events,connection}=input;
  const first=validatePair(before),second=validatePair(after);
  if(first||second)return outcome('BLOCKED',first||second,{failed_snapshot:first?'before':'after'});
  if(!isObj(events)||events.workspaceId!==TARGET||!Array.isArray(events.events)||
     !Array.isArray(events.peerEvents)||!Array.isArray(events.interruptions))
    return outcome('BLOCKED','MISSING_OR_MISMATCHED_SESSION_EVENTS');
  if(!isObj(connection)||!Array.isArray(connection.workspaces))
    return outcome('BLOCKED','MISSING_WORKSPACE_CONNECTION_STATUS');
  const live=connection.workspaces.filter(x=>x.workspaceId===TARGET);
  if(live.length!==1||!Number.isSafeInteger(live[0].pendingIntents)||live[0].pendingIntents<0)
    return outcome('BLOCKED','UNBOUND_OR_INVALID_CONNECTION_STATUS');
  const b=before.workspace,a=after.workspace;
  const ownership=after.drawingList.marks.reduce((out,m)=>{
    const agent=['self','peer'].includes(m.authorKind)&&typeof m.authorId==='string'&&m.authorId.startsWith('agent:');
    out[agent?'agent_attributed':'protected_or_unknown']++;return out;
  },{agent_attributed:0,protected_or_unknown:0});
  const seen={workspace_id:TARGET,before_version:b.version,after_version:a.version,
    drawing_count:a.drawings.length,ownership,events_reported:events.events.length,
    peer_events_reported:events.peerEvents.length,interruptions_reported:events.interruptions.length,
    pending_intents_reported:live[0].pendingIntents,connection_state:live[0].state,
    connection_state_stale:live[0].stateStale,has_state_sync:live[0].hasStateSync};
  const review=(reason)=>outcome('REVIEW_REQUIRED',reason,{observed:seen});
  if(!eq(fixedWorkspace(b),fixedWorkspace(a)))
    return review('WORKSPACE_CONFIGURATION_CHANGED');
  if(!eq(sortDrawings(b.drawings),sortDrawings(a.drawings))||
     !eq(sortMarks(before.drawingList.marks),sortMarks(after.drawingList.marks)))
    return review('DRAWING_STATE_CHANGED_OR_OWNER_UNSTABLE');
  if(a.version!==b.version)return review('VERSION_CHANGED_WITHOUT_ATTRIBUTED_CAUSE');
  if(live[0].state!=='open'||live[0].stateStale!==false||live[0].hasStateSync!==true)
    return review('LIVE_CONNECTION_NOT_CURRENT');
  if(live[0].pendingIntents!==0||events.activePeerRun)
    return review('IN_FLIGHT_OPERATION_NOT_EXCLUDED');
  if(events.events.length||events.peerEvents.length||events.interruptions.length)
    return review('SESSION_ACTIVITY_REQUIRES_ATTRIBUTION');
  return outcome('CONSISTENT_SNAPSHOT_ONLY','SAVED_DRAWING_DOCUMENT_STABLE_NOT_OPERATION_PROOF',{observed:seen});
}
