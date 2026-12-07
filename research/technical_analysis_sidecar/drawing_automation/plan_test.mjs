import test from 'node:test';
import assert from 'node:assert/strict';
import {planConfirmedStructureDrawings,PLAN_VERSION,WORKSPACE} from './plan.mjs';
export const NOW=Date.UTC(2026,11,7,6,30);
const iso=t=>new Date(t).toISOString();
const opts={'4H':{t:Date.UTC(2026,11,7,4),step:14400000,type:'BOS',price:47500,close:47600,direction:'UP'},
 '1D':{t:Date.UTC(2026,11,7,0),step:86400000,type:'CHOCH',price:46000,close:45800,direction:'DOWN'}};
export function fixtures(){
 const prior=[
  {drawingId:'existing_4h_support',chartIndex:0,tool:'HorizontalLine',
   anchors:[{time:1796414400000,price:41858}],text:'FWIOS 4H:L:1796414400000 SUPPORT ACTIVE',authorKind:'self'},
  {drawingId:'existing_4h_resistance',chartIndex:0,tool:'HorizontalLine',
   anchors:[{time:1796198400000,price:60745.8}],text:'FWIOS 4H:H:1796198400000 RESISTANCE ACTIVE',authorKind:'self'}
 ];
 const workspace={workspaceId:WORKSPACE,name:'FWIOS AI Analyst — BTC',version:40,scratch:false,temporary:false,
  layout:{mode:'2H',cols:2,rows:1},
  panes:[{chartIndex:0,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'4h'},
    {chartIndex:1,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'1d'}],
  drawings:prior.map(x=>({drawingId:x.drawingId,chartIndex:x.chartIndex,tool:x.tool}))};
 const drawingList={workspaceId:WORKSPACE,marks:prior};
 const preview={version:'fwios-e86-btc-structure-readonly-candidate-v1',
  mode:'MANUAL_READ_ONLY_STRUCTURE_RESEARCH',status:'PREVIEW_READY',
  source:'V7_VERIFIED_SELECTED_BYBIT_SPOT_CLOSED_BARS',
  source_authenticity:'V7_SELECTED_PROVIDER_NOT_INDEPENDENTLY_ATTESTED',
  provider:'bybit',asset:'BTC',market:'BYBIT_SPOT:BTCUSDT',
  analysis_id:'ta-analysis-sha256-v1:'+'a'.repeat(64),
  auto_trade:false,portfolio_mutation:false,chart_annotations_allowed:false,
  write_authorized:false,production_activation:false,shadow_automation:'OFF',
  capital_lineage_production_activation:'BLOCKED',
  frames:['4H','1D'].map(tf=>{
   const x=opts[tf],id=tf+':H:'+(x.t-4*x.step)+':BREAK';
   return {tf,status:'PREVIEW_READY',closed_bars:999,last_close:iso(x.t),
    latest_confirmed_breaks:[{id,level_id:id.slice(0,-6),type:x.type,
      direction:x.direction,break_level:x.price,close:x.close,
      confirmed_at:iso(x.t),confirmation_scope:'CLOSED_CANDLE_HEURISTIC_ONLY'}]};
  })
 };
 return {workspace,drawingList,preview,nowMs:NOW};
}
test('verified latest-only Bybit structure produces 2 bounded add-only proposals',()=>{
 const input=fixtures(),snapshot=JSON.stringify(input);
 const p=planConfirmedStructureDrawings(input);
 assert.equal(p.version,PLAN_VERSION);assert.equal(p.status,'PROPOSALS_READY');
 assert.equal(p.write_authorized,false);assert.equal(p.chart_annotations_allowed,false);
 assert.equal(p.actions.length,2);
 assert.deepEqual(p.actions.map(x=>x.chartIndex),[0,1]);
 assert.deepEqual(p.actions.map(x=>x.style.color),['#2EAB64','#E49A34']);
 assert.ok(p.actions.every(x=>x.tool==='HorizontalLine'&&x.kind==='ADD_ONLY'&&x.anchors.length===1));
 assert.ok(p.actions.every(x=>x.idempotency_key.startsWith(WORKSPACE+'|BYBIT_SPOT|BTCUSDT|')));
 assert.equal(JSON.stringify(input),snapshot);
});
test('missing, stale or future current time fail closed',()=>{
 for(const change of [x=>delete x.nowMs,x=>x.nowMs=NOW-1e11,
  x=>x.nowMs=NOW+3*86400000,x=>x.nowMs=Date.UTC(2026,11,6,20)]){
  const x=fixtures();change(x);const p=planConfirmedStructureDrawings(x);
  assert.equal(p.status,'BLOCKED');assert.equal(p.actions.length,0);
 }
});
test('wrong market, provider, role, analysis fingerprint and untrusted source are blocked',()=>{
 for(const mut of [x=>x.preview.provider='okx',x=>x.preview.market='BYBIT:BTCUSDT',
  x=>x.preview.analysis_id='fake',x=>x.preview.source='OPENMARKET_UNVERIFIED',
  x=>x.preview.status='BLOCKED',x=>x.preview.auto_trade=true,
  x=>x.preview.chart_annotations_allowed=true,x=>x.preview.frames.pop()]){
  const x=fixtures();mut(x);
  assert.equal(planConfirmedStructureDrawings(x).status,'BLOCKED');
 }
});
test('wrong workspace and panes, version, or drawing membership are blocked',()=>{
 for(const mut of [x=>x.workspace.workspaceId='bad',
   x=>x.workspace.panes[0].exchange='BINANCE',
   x=>x.workspace.panes[1].interval='4h',
   x=>x.workspace.version=-1,
   x=>x.workspace.scratch=true,
   x=>x.drawingList.marks.pop(),
   x=>x.drawingList.marks[1].drawingId=x.drawingList.marks[0].drawingId]){
  const x=fixtures();mut(x);
  assert.equal(planConfirmedStructureDrawings(x).status,'BLOCKED');
 }
});
test('unconfirmed/future/ambiguous breaks never draw',()=>{
 for(const mut of [x=>x.preview.frames[0].latest_confirmed_breaks[0].confirmed_at=iso(Date.UTC(2026,11,7,8)),
 x=>x.preview.frames[0].latest_confirmed_breaks[0].direction='DOWN',
 x=>x.preview.frames[0].latest_confirmed_breaks[0].close=47300,
 x=>x.preview.frames[0].latest_confirmed_breaks[0].confirmation_scope='INTRABAR',
 x=>x.preview.frames[0].latest_confirmed_breaks[0].break_level=Infinity,
 x=>x.preview.frames[0].latest_confirmed_breaks.push({...x.preview.frames[0].latest_confirmed_breaks[0],id:'4H:L:1790000000000:BREAK',level_id:'4H:L:1790000000000'})]){
  const x=fixtures();mut(x);
  const p=planConfirmedStructureDrawings(x);
  assert.ok(p.status==='BLOCKED'||p.actions.every(a=>a.chartIndex!==0));
 }
});
test('older historical BOS events ignored, no backfill',()=>{
 const x=fixtures();x.preview.frames[0].latest_confirmed_breaks[0].confirmed_at=iso(Date.UTC(2026,11,6,20));
 const p=planConfirmedStructureDrawings(x);
 assert.equal(p.status,'PROPOSALS_READY');assert.equal(p.actions.length,1);
 assert.equal(p.actions[0].chartIndex,1);
});
test('idempotent replay with same identity and anchors becomes NOOP',()=>{
 const x=fixtures(),p=planConfirmedStructureDrawings(x),a=p.actions[0];
 const m={drawingId:'already_on_chart',chartIndex:0,tool:'HorizontalLine',
  anchors:[{time:a.anchors[0].time,price:a.anchors[0].price}],text:a.text,authorKind:'unknown'};
 x.drawingList.marks.push(m);
 x.workspace.drawings.push({drawingId:m.drawingId,chartIndex:0,tool:'HorizontalLine'});
 const next=planConfirmedStructureDrawings(x);
 assert.equal(next.status,'PROPOSALS_READY');assert.equal(next.actions.length,1);
 assert.equal(next.actions[0].chartIndex,1);
 assert.ok(next.skipped.some(s=>s.reason==='ALREADY_EXISTS_NOOP'));
});
test('conflicting identical label with different price blocks all operations',()=>{
 const x=fixtures(),a=planConfirmedStructureDrawings(x).actions[0],m={drawingId:'collision',chartIndex:0,
  tool:'HorizontalLine',text:a.text,anchors:[{time:a.anchors[0].time,price:a.anchors[0].price+2}],authorKind:'human'};
 x.drawingList.marks.push(m);x.workspace.drawings.push({drawingId:m.drawingId,chartIndex:0,tool:m.tool});
 assert.equal(planConfirmedStructureDrawings(x).status,'BLOCKED');
});
test('existing human same-level price stays protected; no auto overwrite',()=>{
 const x=fixtures(),m={drawingId:'human_line',chartIndex:0,tool:'HorizontalLine',
  text:'my support',anchors:[{time:NOW,price:47500}],authorKind:'human'};
 x.drawingList.marks.push(m);x.workspace.drawings.push({drawingId:m.drawingId,chartIndex:0,tool:m.tool});
 const p=planConfirmedStructureDrawings(x);assert.equal(p.status,'REVIEW_REQUIRED');
 assert.equal(p.actions.length,0);
});
test('4-line cap blocks add and never deletes',()=>{
 const x=fixtures();
 for(let k=0;k<2;k++){const m={drawingId:'extra'+k,chartIndex:0,tool:'HorizontalLine',
 text:'historic line '+k,anchors:[{time:NOW,price:90000+k}],authorKind:'unknown'};
 x.drawingList.marks.push(m);x.workspace.drawings.push({drawingId:m.drawingId,chartIndex:0,tool:m.tool});}
 const p=planConfirmedStructureDrawings(x);assert.equal(p.status,'REVIEW_REQUIRED');assert.equal(p.actions.length,0);
});
test('missing malformed inputs produce blocked but no thrown errors',()=>{
 for(const x of [null,undefined,{},[],42,{preview:{},workspace:{},drawingList:{},nowMs:NOW}]){
  const p=planConfirmedStructureDrawings(x);assert.equal(p.status,'BLOCKED');assert.deepEqual(p.actions,[]);
 }
});
