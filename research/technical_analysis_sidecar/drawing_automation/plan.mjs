// FWIOS E8.8 — PURE decision engine. No network, imports, database,
// chart mutation, auto-trading or scheduler. Non-executable candidates only.
export const PLAN_VERSION='fwios-e88-bos-choch-drawing-plan-v1';
export const WORKSPACE='Bff6ymmQ';
const frames=Object.freeze({'4H':{pane:0,interval:'4h',ms:14400000},'1D':{pane:1,interval:'1d',ms:86400000}});
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const millis=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isSafeInteger(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x?Date.parse(x):null;
const safe=x=>x?.auto_trade===false&&x?.portfolio_mutation===false&&
 x?.chart_annotations_allowed===false&&x?.write_authorized===false&&
 x?.production_activation===false&&x?.shadow_automation==='OFF'&&
 x?.capital_lineage_production_activation==='BLOCKED';
const blocked=(reason,details={})=>Object.freeze({
 version:PLAN_VERSION,status:'BLOCKED',reason,workspace_id:WORKSPACE,
 write_authorized:false,automatic_retry:false,automatic_rollback:false,
 auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
 actions:[],...details
});
const near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
/**
 * @param {any} input
 * Evidence from authenticated Sidecar v8 (E8.7), fresh chart_show and chart_drawing_list.
 * Read-only proposal. One new line per pane maximum; never modify an existing drawing.
 */
export function planConfirmedStructureDrawings(input){
 try{
  const {preview,workspace,drawingList,nowMs}=obj(input)?input:{};
  if(!Number.isSafeInteger(nowMs)||nowMs<0)return blocked('CANNOT_VERIFY_CURRENT_WALL_CLOCK');
  if(!obj(preview)||preview.version!=='fwios-e86-btc-structure-readonly-candidate-v1'||
   preview.mode!=='MANUAL_READ_ONLY_STRUCTURE_RESEARCH'||preview.status!=='PREVIEW_READY'||
   preview.source!=='V7_VERIFIED_SELECTED_BYBIT_SPOT_CLOSED_BARS'||
   preview.source_authenticity!=='V7_SELECTED_PROVIDER_NOT_INDEPENDENTLY_ATTESTED'||
   preview.provider!=='bybit'||preview.asset!=='BTC'||preview.market!=='BYBIT_SPOT:BTCUSDT'||
   !safe(preview)||!/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(preview.analysis_id??'')||
   !Array.isArray(preview.frames)||preview.frames.length!==2||
   new Set(preview.frames.map(f=>f?.tf)).size!==2||
   !Object.keys(frames).every(tf=>preview.frames.some(f=>f?.tf===tf)))
    return blocked('BOS_CHOCH_VERIFIED_READONLY_EVIDENCE_REQUIRED');
  if(!obj(workspace)||workspace.workspaceId!==WORKSPACE||
    workspace.name!=='FWIOS AI Analyst — BTC'||workspace.scratch!==false||
    workspace.temporary!==false||!Number.isSafeInteger(workspace.version)||
    workspace.version<1||workspace.layout?.mode!=='2H'||
    !Array.isArray(workspace.panes)||workspace.panes.length!==2||
    !Object.entries(frames).every(([tf,meta])=>{
      const pane=workspace.panes[meta.pane];
      return pane?.chartIndex===meta.pane&&pane.exchange==='BYBIT_SPOT'&&
       pane.symbol==='BTCUSDT'&&pane.interval===meta.interval;
    })||!Array.isArray(workspace.drawings))
    return blocked('WORKSPACE_OR_PANE_IDENTITY_CHANGED');
  if(!obj(drawingList)||drawingList.workspaceId!==WORKSPACE||
     !Array.isArray(drawingList.marks)||drawingList.marks.length!==workspace.drawings.length)
    return blocked('DRAWING_LIST_UNAVAILABLE');
  const marks=drawingList.marks,ids=marks.map(m=>m?.drawingId);
  if(new Set(ids).size!==ids.length||ids.some(i=>typeof i!=='string'||i.length===0)||
   !workspace.drawings.every(w=>marks.some(m=>m.drawingId===w.drawingId&&m.chartIndex===w.chartIndex&&m.tool===w.tool)))
   return blocked('DRAWING_SNAPSHOT_MEMBERSHIP_MISMATCH');
  const actions=[],review=[],skipped=[];
  for(const [tf,meta] of Object.entries(frames)){
   const f=preview.frames.find(x=>x.tf===tf),t=millis(f?.last_close);
   if(f?.status!=='PREVIEW_READY'||!Number.isSafeInteger(f?.closed_bars)||
      f.closed_bars<200||!t||t%meta.ms!==0||
      !Array.isArray(f.latest_confirmed_breaks)||f.latest_confirmed_breaks.length>5)
    return blocked('INVALID_OR_UNCLOSED_STRUCTURE_FRAME');
   if(t>nowMs||nowMs-t>meta.ms+600000)
    return blocked('STALE_OR_FUTURE_LAST_CLOSED_CANDLE');
   // Auto writer uses ONLY the latest closed candle; no historical backfill.
   const latest=f.latest_confirmed_breaks.filter(e=>millis(e?.confirmed_at)===t&&
     ['BOS','CHOCH'].includes(e?.type));
   if(latest.length===0){skipped.push({tf,reason:'NO_NEW_CONFIRMED_BREAK'});continue;}
   if(latest.length!==1)return blocked('AMBIGUOUS_SAME_CANDLE_BREAKS');
   const e=latest[0],idOk=new RegExp('^'+tf+':[HL]:[0-9]{13}:BREAK$').test(e.id??'');
   if(!idOk||e.level_id!==e.id.slice(0,-6)||e.confirmation_scope!=='CLOSED_CANDLE_HEURISTIC_ONLY'||
      !['UP','DOWN'].includes(e.direction)||!Number.isFinite(e.break_level)||e.break_level<=0||
      !Number.isFinite(e.close)||e.close<=0||
      !(e.direction==='UP'?e.close>e.break_level:e.close<e.break_level))
     return blocked('UNVERIFIED_BREAK_LEVEL_OR_DIRECTION');
   const label='FWIOS '+e.type+' '+tf+' '+e.id;
   const existing=marks.filter(m=>m.text===label);
   if(existing.length>1)return blocked('DUPLICATE_ALREADY_ON_CHART_REVIEW');
   if(existing.length===1){
     const x=existing[0],a=x.anchors?.[0];
     if(x.chartIndex!==meta.pane||x.tool!=='HorizontalLine'||x.anchors?.length!==1||
        a?.price!==e.break_level||a?.time!==t)
      return blocked('COLLIDING_DRAWING_IDENTITY_REVIEW');
     skipped.push({tf,reason:'ALREADY_EXISTS_NOOP',drawing_id:x.drawingId});continue;
   }
   // Preserve manually drawn lines at identical level, even with different text.
   if(marks.some(m=>m.chartIndex===meta.pane&&m.tool==='HorizontalLine'&&
      Number.isFinite(m.anchors?.[0]?.price)&&near(m.anchors[0].price,e.break_level))){
     review.push({tf,reason:'EXISTING_LEVEL_PRICE_COLLISION_PROTECTED'});continue;
   }
   if(marks.filter(m=>m.chartIndex===meta.pane&&m.tool==='HorizontalLine').length>=4){
     review.push({tf,reason:'MAX_4_HORIZONTAL_LINES_PER_PANE'});continue;
   }
   const color=e.type==='CHOCH'?'#E49A34':e.direction==='UP'?'#2EAB64':'#D95763';
   actions.push(Object.freeze({
     kind:'ADD_ONLY',idempotency_key:WORKSPACE+'|BYBIT_SPOT|BTCUSDT|'+tf+'|'+e.id,
     workspaceId:WORKSPACE,expected_workspace_version:workspace.version,
     chartIndex:meta.pane,tool:'HorizontalLine',
     anchors:[{role:'point',time:t,price:e.break_level}],text:label,
     style:{color,lineStyle:e.type==='CHOCH'?'dashed':'solid',lineWidth:2},
     evidence:{analysis_id:preview.analysis_id,tf,type:e.type,event_id:e.id,
       confirmed_at:e.confirmed_at,closed_bar_count:f.closed_bars}
   }));
  }
  return Object.freeze({version:PLAN_VERSION,status:review.length?'REVIEW_REQUIRED':actions.length?'PROPOSALS_READY':'NOOP',
   reason:review.length?'CONFLICTING_EXISTING_DRAWING_OR_CAPACITY':null,
   workspace_id:WORKSPACE,expected_workspace_version:workspace.version,
   write_authorized:false,automatic_retry:false,automatic_rollback:false,
   auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
   actions:review.length?[]:actions,review,skipped,
   manual_review_not_trading_signal:true});
 }catch{return blocked('UNEXPECTED_INPUT_FAIL_CLOSED');}
}
