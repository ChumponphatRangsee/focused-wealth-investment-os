// FWIOS E7.4 Recovery-only candidate — isolated, read-only, NO IO or mutation adapter.
// Based on pinned market_structure.mjs @ 5fd1213a453a948585c1eee7bc9f6bec3e2f9e51.
// This code reconciles evidence; it NEVER retries, undoes, edits or removes a drawing.
export const RECOVERY_VERSION = 'fwios-e74-recovery-preview-v1';
const TARGET = 'Bff6ymmQ';
const MARKET = 'BYBIT_SPOT|BTCUSDT';
const SAFETY = Object.freeze({
  auto_trade:false, chart_annotations_allowed:false,
  production_activation:false, portfolio_mutation:false,
  shadow_automation:'OFF', capital_lineage_production_activation:'BLOCKED'
});
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const object = x => x!==null && typeof x==='object' && !Array.isArray(x);
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const idsUnique = items => Array.isArray(items) && items.every(x => typeof x.drawingId==='string' && x.drawingId.length>0) && new Set(items.map(x=>x.drawingId)).size===items.length;
const matchPoint = (mark,point) => mark?.anchors?.length===1 && mark.anchors[0].time===point?.time && mark.anchors[0].price===point?.price;
const sameOwner = (mark,author) => ['self','peer'].includes(mark?.authorKind) && mark.authorId===author;
function result(status,reason,extra={}) {
  return {version:RECOVERY_VERSION,mode:'READ_ONLY_RECOVERY',status,reason,
    write_authorized:false,automatic_retry:false,automatic_rollback:false,
    ...SAFETY,...extra};
}
function validateEvidence(bundle) {
  if (!object(bundle)||!object(bundle.workspace)||!object(bundle.drawingList)) return false;
  const w=bundle.workspace,d=bundle.drawingList;
  if (w.workspaceId!==TARGET || d.workspaceId!==TARGET || !Number.isSafeInteger(w.version)||w.version<0 ||
      w.name!=='FWIOS AI Analyst — BTC' || w.scratch!==false || w.temporary!==false || w.layout?.mode!=='2H') return false;
  const panes=[{chartIndex:0,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'4h'},
               {chartIndex:1,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'1d'}];
  if (!Array.isArray(w.panes)||w.panes.length!==2||!panes.every((p,i)=>Object.entries(p).every(([k,v])=>w.panes[i]?.[k]===v))) return false;
  const marks=d.marks,doc=w.drawings;
  if (!idsUnique(marks)||!idsUnique(doc)||marks.length!==doc.length) return false;
  if (!doc.every(x=>{
      const m=marks.find(y=>y.drawingId===x.drawingId);
      return m&&m.chartIndex===x.chartIndex&&m.tool===x.tool&&equal(m.anchors,x.anchors)&&m.text===x.text;
  })) return false;
  return true;
}
function unmodifiedExcept(before,after,drawingId) {
  const clean=w=>({name:w.name,scratch:w.scratch,temporary:w.temporary,layout:w.layout,
    panes:w.panes,indicators:w.indicators});
  if (!equal(clean(before.workspace),clean(after.workspace))) return false;
  if (after.workspace.version<before.workspace.version) return false;
  const marks=lst=>lst.drawingList.marks.filter(m=>m.drawingId!==drawingId).map(m=>({
    drawingId:m.drawingId,chartIndex:m.chartIndex,tool:m.tool,text:m.text,
    anchors:m.anchors,style:m.style,authorKind:m.authorKind,authorId:m.authorId,
    transformation:m.transformation
  })).sort((a,b)=>a.drawingId.localeCompare(b.drawingId));
  return equal(marks(before),marks(after));
}
function candidate(mark,proposal) {
  return mark.chartIndex===proposal.pane && mark.tool==='HorizontalLine' && (
    (typeof mark.text==='string' && mark.text.startsWith('FWIOS '+proposal.level_id+' ')) ||
    (mark.anchors?.length===1 && mark.anchors[0].price===proposal.anchors?.[0]?.price)
  );
}
/**
 * @param {{operation:any,before:any,after:any,receipt:any,registry?:any[],expectedAuthorId:string}} input
 * Receipt is a normalized hypothetical adapter outcome; it is NOT proof of a server transaction.
 * For ADD require receipt.status='ACKNOWLEDGED', drawingId equal to observed mark for VERIFIED_APPLIED.
 * If a timeout occurs, presence alone cannot prove causality: REVIEW_OBSERVED_NO_RECEIPT.
 */
export function reconcileDrawingOutcome(input) {
  if (!object(input)) return result('BLOCKED','INVALID_INPUT');
  const {operation:p,before,after,receipt,registry=[],expectedAuthorId}=input;
  if (!validateEvidence(before)||!validateEvidence(after)) return result('BLOCKED','INCOMPLETE_OR_INCONSISTENT_EVIDENCE');
  if (!object(p)||!['ADD_PREVIEW','UPDATE_PREVIEW'].includes(p.action)||
      ![0,1].includes(p.pane)||typeof p.level_id!=='string'||
      !/^((4H)|(1D)):[HL]:\d{13}$/.test(p.level_id)||
      (p.pane===0)!==p.level_id.startsWith('4H:') ||
      !Array.isArray(p.anchors)||p.anchors.length!==1||!object(p.anchors[0])||
      !Number.isSafeInteger(p.anchors[0].time)||!Number.isFinite(p.anchors[0].price)||
      p.anchors[0].price<=0 || typeof p.text!=='string'||
      !p.text.startsWith('FWIOS '+p.level_id+' ') ||
      typeof expectedAuthorId!=='string'||!expectedAuthorId.startsWith('agent:')||
      !Array.isArray(registry) || !registry.every(r=>object(r))) return result('BLOCKED','INVALID_OPERATION_OR_REGISTRY');
  // A duplicated registry binding is not an authoritative ownership record.
  const keys=registry.map(r=>[r.workspace_id,r.level_id,r.drawing_id].join('|'));
  if(new Set(keys).size!==keys.length) return result('BLOCKED','DUPLICATE_REGISTRY_BINDING');
  if (!object(receipt)||!['ACKNOWLEDGED','TIMEOUT','UNKNOWN','REJECTED'].includes(receipt.status))
    return result('BLOCKED','MISSING_OR_INVALID_RECEIPT');
  if (before.workspace.version>after.workspace.version) return result('BLOCKED','REGRESSED_VERSION');
  const beforeMarks=before.drawingList.marks,afterMarks=after.drawingList.marks;
  const beforeMatches=beforeMarks.filter(m=>candidate(m,p));
  const afterMatches=afterMarks.filter(m=>candidate(m,p));
  if (p.action==='ADD_PREVIEW') {
    if(beforeMatches.length) return result('PROTECTED','LEVEL_ALREADY_PRESENT_BEFORE_OPERATION',
      {matching_ids:beforeMatches.map(m=>m.drawingId)});
    if(afterMatches.length>1) return result('REVIEW_REQUIRED','AMBIGUOUS_DUPLICATE_LEVEL',
      {matching_ids:afterMatches.map(m=>m.drawingId)});
    const mark=afterMatches[0];
    if(!mark) return result('UNKNOWN_OUTCOME','NO_MATCH_OBSERVED_NEVER_BLIND_RETRY');
    if(!unmodifiedExcept(before,after,mark.drawingId))
      return result('REVIEW_REQUIRED','UNRELATED_WORKSPACE_OR_DRAWING_CHANGE');
    if(!sameOwner(mark,expectedAuthorId)||mark.transformation!==MARKET||
       mark.text!==p.text||!matchPoint(mark,p.anchors[0]))
      return result('PROTECTED','DRAWING_EVIDENCE_OR_AUTHOR_MISMATCH',{drawing_id:mark.drawingId});
    if(receipt.status!=='ACKNOWLEDGED'||receipt.drawingId!==mark.drawingId)
      return result('REVIEW_REQUIRED','OBSERVED_WITHOUT_MATCHING_ACKNOWLEDGEMENT',{drawing_id:mark.drawingId});
    if(after.workspace.version===before.workspace.version)
      return result('REVIEW_REQUIRED','DOCUMENT_VERSION_NOT_ADVANCED');
    return result('VERIFIED_DOCUMENT_STATE','ACKNOWLEDGED_DRAWING_PRESENT',{drawing_id:mark.drawingId,
      live_rendering_verified:false,causal_attribution:'RECEIPT_AND_DOCUMENT_ONLY'});
  }
  // UPDATE: only registry-bound existing drawings can be reconciled. Never restore original values.
  if(typeof p.drawing_id!=='string'||!p.drawing_id||!Array.isArray(registry))
    return result('BLOCKED','UPDATE_ID_REQUIRED');
  const binding=registry.find(r=>r.workspace_id===TARGET && r.level_id===p.level_id && r.drawing_id===p.drawing_id);
  const orig=beforeMarks.find(m=>m.drawingId===p.drawing_id);
  if(!binding||binding.author_id!==expectedAuthorId || !orig || !sameOwner(orig,expectedAuthorId) ||
     orig.chartIndex!==p.pane||orig.tool!=='HorizontalLine'||orig.transformation!==MARKET||
     !matchPoint(orig,p.anchors[0]) || !orig.text?.startsWith('FWIOS '+p.level_id+' '))
    return result('PROTECTED','ORIGINAL_OWNER_OR_ANCHOR_NOT_VERIFIED');
  const now=afterMarks.find(m=>m.drawingId===p.drawing_id);
  if(!now) return result('REVIEW_REQUIRED','REGISTERED_DRAWING_MISSING_DO_NOT_RECREATE');
  if(!unmodifiedExcept(before,after,p.drawing_id))
    return result('REVIEW_REQUIRED','UNRELATED_WORKSPACE_OR_DRAWING_CHANGE');
  if(!sameOwner(now,expectedAuthorId)||now.transformation!==MARKET||now.chartIndex!==p.pane||
     now.tool!=='HorizontalLine'||!matchPoint(now,p.anchors[0]))
    return result('PROTECTED','AUTHOR_OR_ANCHOR_CHANGED_NO_ROLLBACK');
  const changed=now.text===p.text && Object.entries(p.style??{}).every(([k,v])=>own(now.style||{},k)&&equal(now.style[k],v));
  if(!changed) return result('UNKNOWN_OUTCOME','UPDATE_NOT_OBSERVED_NO_AUTOMATIC_RETRY');
  if(receipt.status!=='ACKNOWLEDGED'||receipt.drawingId!==p.drawing_id)
    return result('REVIEW_REQUIRED','UPDATE_OBSERVED_WITHOUT_MATCHING_ACKNOWLEDGEMENT');
  if(after.workspace.version===before.workspace.version)
    return result('REVIEW_REQUIRED','DOCUMENT_VERSION_NOT_ADVANCED');
  return result('VERIFIED_DOCUMENT_STATE','ACKNOWLEDGED_UPDATE_PRESENT',{drawing_id:p.drawing_id,
    live_rendering_verified:false,causal_attribution:'RECEIPT_AND_DOCUMENT_ONLY'});
}