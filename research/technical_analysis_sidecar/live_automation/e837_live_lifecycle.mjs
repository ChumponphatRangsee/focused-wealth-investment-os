// E8.37 real read-only drawing lifecycle integration. No chart or journal writes.
// Fixed workspace, fixed DB query, no caller-supplied SQL/URL/credentials.
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
import {reconcileDrawingLifecycle} from './e836_drawing_lifecycle.mjs';
const W='Bff6ymmQ';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(x);
const stop=reason=>({status:'STOP_FOR_REVIEW',reason,inventory:[],review:[reason],
 automatic_drawing:false,actions:[]});
/** @param {{db:any,chartToken:string,expectedVersion:unknown}} args */
export async function readProductionLifecycle({db,chartToken,expectedVersion}){
 if(!Number.isSafeInteger(expectedVersion)||Number(expectedVersion)<1)
  return stop('PROPOSAL_WORKSPACE_VERSION_UNVERIFIED');
 try{
  const chart=createCloudChartReadOnly({token:chartToken});
  // The authenticated E820 backend already has a DB connection for Vault.
  // Single read-only statement, scoped to this workspace, no new grants.
  // to_jsonb handles the current schema without action_bytes; never assume intent.
  const [w,listing,rows]=await Promise.all([
    chart.show(W),chart.list(W),db.unsafe(
    "select coalesce((select jsonb_agg(to_jsonb(x)) from (select event_key,workspace_id,is_test,status,chart_index,agent_id,drawing_id,to_jsonb(j)->>'action_bytes' as action_bytes from fwios_chart_internal.drawing_journal j where workspace_id=$1 and not is_test order by event_key limit 1001) x),'[]'::jsonb) as journal_rows, coalesce((select jsonb_agg(to_jsonb(y)) from (select workspace_id,is_test,lease_state,active_event_key from fwios_chart_internal.workspace_lease where workspace_id=$1 and not is_test limit 2) y),'[]'::jsonb) as leases",[W])
  ]);
  if(w?.version!==expectedVersion)return stop('WORKSPACE_CHANGED_SINCE_PROPOSAL');
  const record=rows?.[0],journalRows=record?.journal_rows,leases=record?.leases;
  if(!Array.isArray(journalRows)||journalRows.length>1000||
     !Array.isArray(leases)||leases.length>1||
     !Array.isArray(w.drawings)||w.drawings.length>100||
     !Array.isArray(listing.marks)||listing.marks.length>100||
     !listing.marks.every(m=>id(m?.drawingId)&&[0,1].includes(m.chartIndex)))
    return stop('LIFECYCLE_EVIDENCE_INVALID_OR_OVERSIZED');
  const result=reconcileDrawingLifecycle({workspace:w,listing,journalRows,lease:leases[0]});
  const inventory=Array.isArray(result.inventory)?result.inventory.map(m=>({
    drawing_id:m.drawing_id,chart_index:m.chart_index,
    tool:m.tool==='HorizontalLine'?'HorizontalLine':'OTHER',
    ownership:m.ownership,author_kind:m.author_kind
  })):[];
  // Output only known labels; no raw provider text, agent ID or journal payload.
  const review=Array.isArray(result.review)?[...new Set(result.review.map(x=>x.reason))]:
    typeof result.reason==='string'?[result.reason]:[];
  return {status:result.status,workspace_version:w.version,
    journal_count:journalRows.length,lease_state:leases.length===0?'UNINITIALIZED':
      ['IDLE','PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT'].includes(leases[0].lease_state)?
      leases[0].lease_state:'UNVERIFIED',
    inventory,review,automatic_drawing:false,actions:[]};
 }catch{return stop('LIFECYCLE_READ_UNAVAILABLE_NO_RETRY');}
}
