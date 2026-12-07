import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileDrawingOutcome as rec} from './recovery_preview.mjs';
const WS='Bff6ymmQ',AUTHOR='agent:a89071a4-c5d7-46c0-aeec-a711b424126e';
const reg=[{workspace_id:WS,level_id:'4H:L:1796414400000',drawing_id:'existing',author_id:AUTHOR}];
const cp=x=>structuredClone(x);
const initial=()=>({workspace:{workspaceId:WS,name:'FWIOS AI Analyst — BTC',version:39,
  scratch:false,temporary:false,layout:{mode:'2H',cols:2,rows:1},
  panes:[{chartIndex:0,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'4h'},
         {chartIndex:1,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'1d'}],indicators:[],
  drawings:[{drawingId:'existing',chartIndex:0,tool:'HorizontalLine',
    anchors:[{time:1796414400000,price:41858}],text:'FWIOS 4H:L:1796414400000 SUPPORT ACTIVE'}]},
  drawingList:{workspaceId:WS,marks:[{drawingId:'existing',chartIndex:0,tool:'HorizontalLine',
    authorKind:'self',authorId:AUTHOR,transformation:'BYBIT_SPOT|BTCUSDT',
    anchors:[{time:1796414400000,price:41858}],text:'FWIOS 4H:L:1796414400000 SUPPORT ACTIVE',
    style:{color:'#6489b5',lineStyle:'solid'}}]}});
const add={action:'ADD_PREVIEW',pane:0,tool:'HorizontalLine',level_id:'4H:L:1796472000000',
  anchors:[{time:1796472000000,price:40850}],text:'FWIOS 4H:L:1796472000000 SUPPORT ACTIVE',
  style:{color:'#6489b5',lineStyle:'solid'}};
const update={action:'UPDATE_PREVIEW',pane:0,tool:'HorizontalLine',drawing_id:'existing',
  level_id:'4H:L:1796414400000',anchors:[{time:1796414400000,price:41858}],
  text:'FWIOS 4H:L:1796414400000 RESISTANCE ROLE_REVERSAL',style:{color:'#d97706',lineStyle:'solid'}};
function newMark(p=add,author=AUTHOR,id='new') {return {drawingId:id,chartIndex:p.pane,tool:'HorizontalLine',
  authorKind:'peer',authorId:author,transformation:'BYBIT_SPOT|BTCUSDT',
  anchors:p.anchors.map(({time,price})=>({time,price})),text:p.text,style:p.style};}
function withAdded(before,marks=[newMark()]){const after=cp(before);after.workspace.version++;
  for(const m of marks){after.workspace.drawings.push({drawingId:m.drawingId,chartIndex:m.chartIndex,tool:m.tool,
    text:m.text,anchors:cp(m.anchors)});after.drawingList.marks.push(m);}return after;}
const run=(before,after,operation=add,receipt={status:'TIMEOUT'},other={})=>rec({before,after,operation,receipt,registry:reg,expectedAuthorId:AUTHOR,...other});
test('timeout and no observed line: UNKNOWN_OUTCOME, no blind retry',()=>{const b=initial(),r=run(b,cp(b));
  assert.equal(r.status,'UNKNOWN_OUTCOME');assert.equal(r.automatic_retry,false);});
test('acknowledged add with matching document and author: verified document only',()=>{
  const b=initial(),r=run(b,withAdded(b),add,{status:'ACKNOWLEDGED',drawingId:'new'});
  assert.equal(r.status,'VERIFIED_DOCUMENT_STATE');assert.equal(r.live_rendering_verified,false);});
test('timeout but matching new line: review, NOT claimed success',()=>{
  const b=initial(),r=run(b,withAdded(b));assert.equal(r.status,'REVIEW_REQUIRED');});
test('wrong receipt drawing id: review',()=>{
  const b=initial(),r=run(b,withAdded(b),add,{status:'ACKNOWLEDGED',drawingId:'other'});
  assert.equal(r.status,'REVIEW_REQUIRED');});
test('duplicate level after: review, no removal',()=>{
  const b=initial(),r=run(b,withAdded(b,[newMark(),newMark(add,AUTHOR,'new2')]));
  assert.equal(r.reason,'AMBIGUOUS_DUPLICATE_LEVEL');assert.equal(r.automatic_rollback,false);});
test('human or unknown owner: protect',()=>{
  for(const kind of ['human','unknown']){const b=initial(),a=withAdded(b),m=a.drawingList.marks.at(-1);
    m.authorKind=kind;assert.equal(run(b,a).status,'PROTECTED');}});
test('pre-existing same level: protect, no replay',()=>{
  const b=withAdded(initial());assert.equal(run(b,cp(b)).reason,'LEVEL_ALREADY_PRESENT_BEFORE_OPERATION');});
test('unrelated human edit: review',()=>{
  const b=initial(),a=withAdded(b);a.workspace.indicators=[{id:'human-edit'}];
  assert.equal(run(b,a).reason,'UNRELATED_WORKSPACE_OR_DRAWING_CHANGE');});
test('inconsistent live/document membership: block',()=>{
  const b=initial(),a=withAdded(b);a.workspace.drawings[0].anchors[0].price=999;
  assert.equal(run(b,a).reason,'INCOMPLETE_OR_INCONSISTENT_EVIDENCE');});
test('registered update acknowledged: verified only when exact author and anchors',()=>{
  const b=initial(),a=cp(b);a.workspace.version++;
  a.workspace.drawings[0].text=update.text;a.drawingList.marks[0].text=update.text;
  a.drawingList.marks[0].style={color:'#d97706',lineStyle:'solid'};
  const r=run(b,a,update,{status:'ACKNOWLEDGED',drawingId:'existing'});
  assert.equal(r.status,'VERIFIED_DOCUMENT_STATE');});
test('update wrong owner: protect',()=>{
  const b=initial();b.drawingList.marks[0].authorId='agent:other';const a=cp(b);
  assert.equal(run(b,a,update).status,'PROTECTED');});
test('update absent: review, never auto recreate',()=>{
  const b=initial(),a=cp(b);a.workspace.drawings=[];a.drawingList.marks=[];
  assert.equal(run(b,a,update).reason,'REGISTERED_DRAWING_MISSING_DO_NOT_RECREATE');});
test('update timeout with changed text: needs review, not verified',()=>{
  const b=initial(),a=cp(b);a.workspace.drawings[0].text=update.text;
  a.drawingList.marks[0].text=update.text;a.drawingList.marks[0].style={color:'#d97706',lineStyle:'solid'};
  assert.equal(run(b,a,update).status,'REVIEW_REQUIRED');});
test('invalid workspace timeframe: block',()=>{
  const b=initial(),a=cp(b);a.workspace.panes[0].interval='1w';
  assert.equal(run(b,a).status,'BLOCKED');});
test('malformed null anchor is BLOCKED without throwing',()=>{
  const b=initial();assert.equal(run(b,cp(b),{...add,anchors:[null]}).status,'BLOCKED');
});
test('duplicate registry binding is BLOCKED',()=>{
  const b=initial();assert.equal(run(b,cp(b),update,{status:'TIMEOUT'}, {registry:[...reg,...reg]}).reason,'DUPLICATE_REGISTRY_BINDING');
});
test('acknowledged addition without document version advance is not verified',()=>{
  const b=initial(),a=withAdded(b);a.workspace.version=b.workspace.version;
  assert.equal(run(b,a,add,{status:'ACKNOWLEDGED',drawingId:'new'}).reason,'DOCUMENT_VERSION_NOT_ADVANCED');
});
test('acknowledged update without document version advance is not verified',()=>{
  const b=initial(),a=cp(b);
  a.workspace.drawings[0].text=update.text;a.drawingList.marks[0].text=update.text;
  a.drawingList.marks[0].style={color:'#d97706',lineStyle:'solid'};
  assert.equal(run(b,a,update,{status:'ACKNOWLEDGED',drawingId:'existing'}).reason,'DOCUMENT_VERSION_NOT_ADVANCED');
});
