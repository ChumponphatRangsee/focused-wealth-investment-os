import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLiveRecoveryEvidence as check} from './live_evidence.mjs';
const WS='Bff6ymmQ',id='level-a',cp=x=>structuredClone(x);
const mark=()=>({drawingId:id,workspaceId:WS,chartIndex:0,tool:'HorizontalLine',
  authorKind:'self',authorId:'agent:expected',presence:'live',transformation:'BYBIT_SPOT|BTCUSDT',
  anchors:[{time:1796414400000,price:41858}],text:'FWIOS 4H:L:1796414400000 SUPPORT ACTIVE',
  style:{color:'#6489b5',lineStyle:'solid'}});
const pair=()=>{
 const m=mark();
 return {workspace:{workspaceId:WS,name:'FWIOS AI Analyst — BTC',version:40,scratch:false,
  temporary:false,layout:{mode:'2H',cols:2,rows:1},
  panes:[{chartIndex:0,exchange:'BYBIT_SPOT',symbol:'BTCUSDT',interval:'4h'},
         {chartIndex:1,exchange:'BYBIT_SPOT',symbol:'BTCUSDT',interval:'1d'}],
  indicators:[{id:'ema',settings:{period:20}}],
  drawings:[{drawingId:id,chartIndex:0,tool:'HorizontalLine',text:m.text,anchors:cp(m.anchors)}]},
  drawingList:{workspaceId:WS,marks:[m],source:'live'}};
};
const fixture=()=>{
 const b=pair();return {before:b,after:cp(b),events:{workspaceId:WS,events:[],peerEvents:[],interruptions:[]},
  connection:{activeWorkspaceId:WS,workspaces:[{workspaceId:WS,state:'open',pendingIntents:0,
    stateStale:false,hasStateSync:true,panes:[{chartIndex:1,loadState:'loaded',rowCount:500}]}]}};
};
test('stable document evidence: bounded scope, no transaction proof',()=>{
 const r=check(fixture());assert.equal(r.status,'CONSISTENT_SNAPSHOT_ONLY');
 assert.equal(r.observed.drawing_count,1);assert.equal(r.observed.ownership.agent_attributed,1);
 assert.equal(r.evidence_limits.live_rendering_verified,false);
 assert.equal(r.evidence_limits.timeout_execution_verified,false);
 assert.equal(r.evidence_limits.events_absence_is_not_proof_of_no_operations,true);
 assert.equal(r.write_authorized,false);assert.equal(r.automatic_retry,false);
});
test('workspaces named target not active workspace still supported',()=>{
 const x=fixture();x.connection.activeWorkspaceId='another';assert.equal(check(x).status,'CONSISTENT_SNAPSHOT_ONLY');
});
test('only pane one in connection status does not imply pane zero loaded',()=>{
 const x=fixture();assert.equal(check(x).observed.drawing_count,1);
});
test('version changed with stable drawings needs attribution',()=>{
 const x=fixture();x.after.workspace.version++;assert.equal(check(x).reason,'VERSION_CHANGED_WITHOUT_ATTRIBUTED_CAUSE');
});
test('new version and configuration change needs review',()=>{
 const x=fixture();x.after.workspace.indicators.push({id:'rsi'});x.after.workspace.version++;
 assert.equal(check(x).reason,'WORKSPACE_CONFIGURATION_CHANGED');
});
test('same version drawing text change is review, not accepted',()=>{
 const x=fixture();x.after.workspace.drawings[0].text='changed';x.after.drawingList.marks[0].text='changed';
 assert.equal(check(x).reason,'DRAWING_STATE_CHANGED_OR_OWNER_UNSTABLE');
});
test('same version changed ownership metadata requires review',()=>{
 const x=fixture();x.after.drawingList.marks[0].authorKind='human';
 assert.equal(check(x).reason,'DRAWING_STATE_CHANGED_OR_OWNER_UNSTABLE');
});
test('human drawing protected not certified as agent',()=>{
 const x=fixture();x.before.drawingList.marks[0].authorKind='human';
 x.after.drawingList.marks[0].authorKind='human';
 const r=check(x);assert.equal(r.status,'CONSISTENT_SNAPSHOT_ONLY');assert.equal(r.observed.ownership.protected_or_unknown,1);
});
test('document/list divergence blocks',()=>{
 const x=fixture();x.after.drawingList.marks[0].anchors[0].price=500;
 assert.equal(check(x).reason,'DOCUMENT_LIST_MISMATCH');
});
test('missing workspace event coverage blocks',()=>{
 const x=fixture();delete x.events.interruptions;assert.equal(check(x).reason,'MISSING_OR_MISMATCHED_SESSION_EVENTS');
});
test('session events are not attributed to any operation',()=>{
 const x=fixture();x.events.events.push({type:'draw'});assert.equal(check(x).reason,'SESSION_ACTIVITY_REQUIRES_ATTRIBUTION');
});
test('peer events trigger review even with stable document',()=>{
 const x=fixture();x.events.peerEvents.push({type:'peer-change'});assert.equal(check(x).status,'REVIEW_REQUIRED');
});
test('active peer run blocks stable conclusion',()=>{
 const x=fixture();x.events.activePeerRun={peerId:'peer'};assert.equal(check(x).reason,'IN_FLIGHT_OPERATION_NOT_EXCLUDED');
});
test('pending intents blocks stable conclusion',()=>{
 const x=fixture();x.connection.workspaces[0].pendingIntents=1;assert.equal(check(x).reason,'IN_FLIGHT_OPERATION_NOT_EXCLUDED');
});
test('stale state sync never accepted',()=>{
 const x=fixture();x.connection.workspaces[0].stateStale=true;assert.equal(check(x).reason,'LIVE_CONNECTION_NOT_CURRENT');
});
test('missing state sync never accepted',()=>{
 const x=fixture();x.connection.workspaces[0].hasStateSync=false;assert.equal(check(x).status,'REVIEW_REQUIRED');
});
test('wrong market/timeframe blocks before comparison',()=>{
 const x=fixture();x.after.workspace.panes[0].exchange='BINANCE';assert.equal(check(x).reason,'MARKET_PANE_OR_INDICATOR_SCHEMA');
});
test('mismatched workspace connection is blocked',()=>{
 const x=fixture();x.connection.workspaces[0].workspaceId='other';
 assert.equal(check(x).reason,'UNBOUND_OR_INVALID_CONNECTION_STATUS');
});
test('duplicate drawing ID cannot pass inventory',()=>{
 const x=fixture();x.after.workspace.drawings.push(cp(x.after.workspace.drawings[0]));
 x.after.drawingList.marks.push(cp(x.after.drawingList.marks[0]));
 assert.equal(check(x).reason,'DRAWING_INVENTORY_INVALID');
});
test('unknown metadata lacks proof but not a write authorization',()=>{
 const x=fixture();x.before.drawingList.marks[0].authorKind='unknown';
 x.after.drawingList.marks[0].authorKind='unknown';
 const r=check(x);assert.equal(r.observed.ownership.protected_or_unknown,1);assert.equal(r.write_authorized,false);
});
