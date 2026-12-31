// E8.36 read-only reconciliation of real workspace inventory with journal rows.
// Never infer ownership from the label alone; no update/remove/recreate.
const W='Bff6ymmQ';
export function reconcileDrawingLifecycle({workspace,listing,journalRows,lease}={}){
 const stop=reason=>({status:'STOP_FOR_REVIEW',reason,automatic_drawing:false,actions:[]});
 if(workspace?.workspaceId!==W||listing?.workspaceId!==W||!Number.isSafeInteger(workspace.version)||
    !Array.isArray(workspace.drawings)||!Array.isArray(listing.marks)||!Array.isArray(journalRows))
   return stop('LIVE_EVIDENCE_MISSING');
 const ids=workspace.drawings.map(d=>d?.drawingId), marks=listing.marks;
 if(ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length||
    new Set(marks.map(x=>x?.drawingId)).size!==marks.length||
    ids.length!==marks.length||!workspace.drawings.every(d=>marks.some(m=>m.drawingId===d.drawingId&&m.chartIndex===d.chartIndex&&m.tool===d.tool)))
   return stop('MEMBERSHIP_MISMATCH');
 if(journalRows.some(r=>r?.workspace_id!==W||r.is_test!==false))return stop('JOURNAL_SCOPE_MISMATCH');
 const known=new Map(),review=[];
 for(const j of journalRows){
   if(['PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT'].includes(j.status))review.push({event_key:j.event_key,reason:'UNRESOLVED_JOURNAL'});
   if(j.status!=='COMMITTED')continue;
   if(typeof j.drawing_id!=='string'||known.has(j.drawing_id)){review.push({event_key:j.event_key,reason:'INVALID_COMMITTED_ID'});continue;}
   known.set(j.drawing_id,j);
   const m=marks.find(x=>x.drawingId===j.drawing_id);
   if(!m)review.push({event_key:j.event_key,reason:'COMMITTED_DRAWING_MISSING'});
   else if(m.chartIndex!==j.chart_index||m.tool!=='HorizontalLine'||m.authorId!==j.agent_id||
       !['peer','self'].includes(m.authorKind)||!j.action_bytes)
     review.push({event_key:j.event_key,reason:'COMMITTED_IDENTITY_OR_INTENT_UNVERIFIED'});
   else{
     try{
       const a=JSON.parse(j.action_bytes);
       if(m.text!==a.text||m.anchors?.length!==1||m.anchors[0].time!==a.anchors?.[0]?.time||
         m.anchors[0].price!==a.anchors?.[0]?.price||
         !['color','lineStyle','lineWidth'].every(k=>m.style?.[k]===a.style?.[k]))
         review.push({event_key:j.event_key,reason:'COMMITTED_DRAWING_CHANGED'});
     }catch{review.push({event_key:j.event_key,reason:'COMMITTED_INTENT_INVALID'});}
   }
 }
 if(lease?.workspace_id!==W||lease.is_test!==false||lease.lease_state!=='IDLE'||lease.active_event_key!==null)
   review.push({reason:'LEASE_NOT_CLEAR_OR_UNINITIALIZED'});
 const inventory=marks.map(m=>({drawing_id:m.drawingId,chart_index:m.chartIndex,
   tool:m.tool,ownership:known.has(m.drawingId)?'JOURNAL_LINKED':'UNMANAGED_PRESERVE',
   author_kind:['self','peer','human','unknown'].includes(m.authorKind)?m.authorKind:'unknown'}));
 return {status:review.length?'STOP_FOR_REVIEW':'INVENTORY_RECONCILED',workspace_version:workspace.version,
   inventory,review,automatic_drawing:false,actions:[]};
}
