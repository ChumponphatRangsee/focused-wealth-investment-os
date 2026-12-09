// FWIOS E8.25 — CODE-ONLY COPY LAB Journal Adapter preparation.
// Not an authenticated Production database transport, not a Writer port.
// SQL is injected for offline tests only. NO Supabase/HTTP/OpenMarket imports.
// Must NEVER be promoted simply by changing the kind/capabilities booleans.
// The E8.17 Production private schema has no approved real Writer RPC.
export const E825_PORT_VERSION='fwios-e825-copy-only-journal-port-candidate-v1';
export const E825_TARGET='e824_lab_ci';
export const E825_AGENT='agent:e825-copy-test';
const KEY=/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):[HL]:[0-9]{13}:BREAK$/;
const kvalid=x=>typeof x==='string'&&KEY.test(x)&&
 x.split('|')[3]===x.split('|')[4].split(':')[0];
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const readFence=x=>{
 if(typeof x!=='string'||!/^fence:0*[1-9][0-9]*$/.test(x))return null;
 const v=x.slice(6);
 if(v.length>20)return null;
 try{
  const n=BigInt(v);
  return n>=1n&&n<=9223372036854775806n?n.toString():null;
 }catch{return null;}
};
const asFence=x=>{
 if(typeof x!=='number'&&!((typeof x==='string')&&/^[1-9][0-9]*$/.test(x)))return null;
 const n=String(x);
 if(!/^[1-9][0-9]*$/.test(n)||n.length>19)return null;
 try{
  const v=BigInt(n);
  if(v>9223372036854775806n)return null;
  return 'fence:'+n.padStart(16,'0');
 }catch{return null;}
};
const sameAction=(key,action)=>{
 if(!kvalid(key)||!obj(action)||action.tool!=='HorizontalLine'||
    ![0,1].includes(action.chartIndex)||typeof action.text!=='string'||
    !/^FWIOS (BOS|CHOCH) (4H|1D) (4H|1D):[HL]:[0-9]{13}:BREAK$/.test(action.text)||
    !Array.isArray(action.anchors)||action.anchors.length!==1||
    !obj(action.anchors[0])||!Number.isSafeInteger(action.anchors[0].time)||
    !Number.isFinite(action.anchors[0].price)||action.anchors[0].price<=0||
    !obj(action.style))return false;
 const parts=key.split('|'),tf=parts[3],ev=parts[4],texts=action.text.split(' ');
 return (tf==='4H'?0:1)===action.chartIndex&&texts[2]===tf&&texts[3]===ev&&
   Number(ev.split(':')[2])===action.anchors[0].time&&
   Object.keys(action.style).every(x=>[
     'color','fontColor','lineWidth','lineStyle','fontSize','textPosition',
     'textVerticalPosition','fontWeight','fontStyle'
   ].includes(x));
};
const notReady=reason=>Object.freeze({ok:false,status:'BLOCKED',reason});
const unopened=Object.freeze({
 version:E825_PORT_VERSION,status:'BLOCKED',reason:'E825_LAB_ONLY_NO_PRODUCTION_RPC',
 writer_ready:false,durable:false,atomicUniqueClaim:false,
 fenceEnforcedByWriter:false,
 auto_trade:false,portfolio_mutation:false
});

/** Injected transition must target the separate CI copy of E8.24, NOT Production.
 * This deliberately cannot satisfy E8.23 executeBoundedOnce journal.kind.
 * No tokens, credentials, arbitrary URLs or dynamic SQL in this module.
 */
export function createE825CopyOnlyJournalPort({database,agentId,transition}={}){
 if(database!==E825_TARGET||agentId!==E825_AGENT||typeof transition!=='function')
   return unopened;
 const call=async(operation,args)=>{
  try{
   const r=await transition(Object.freeze({p_action:operation,...args}));
   return obj(r)&&typeof r.status==='string'?r:null;
  }catch{return null;}
 };
 return Object.freeze({
  version:E825_PORT_VERSION,
  kind:'E825_COPY_ONLY_UNRELEASED_JOURNAL_PORT',
  database:E825_TARGET,
  writer_ready:false,durable:false,atomicUniqueClaim:false,
  fenceEnforcedByWriter:false,
  async reserve({key,scope,expectedWorkspaceVersion,action}={}){
   if(scope!=='Bff6ymmQ'||!sameAction(key,action)||
       !Number.isSafeInteger(expectedWorkspaceVersion)||expectedWorkspaceVersion<1)
    return {acquired:false,status:'BLOCKED',reason:'INVALID_ACTION'};
   const r=await call('RESERVE',{
    p_event_key:key,p_payload:action,p_expected_version:expectedWorkspaceVersion,
    p_chart_index:action.chartIndex,p_agent_id:E825_AGENT
   });
   if(!r)return {acquired:false,status:'STOP_FOR_REVIEW',reason:'RESERVE_RECEIPT_MISSING'};
   if(r.status==='RESERVED'){
    const token=asFence(r.fence),expires=Date.parse(r.lease_expires_at??'');
    if(!token||!Number.isSafeInteger(expires))
      return {acquired:false,status:'STOP_FOR_REVIEW',reason:'MALFORMED_RESERVE_ACK'};
    return {acquired:true,status:'PENDING',fenceToken:token,leaseUntilMs:expires};
   }
   if(r.status==='DUPLICATE_NOOP')return {acquired:false,status:'COMMITTED'};
   return {acquired:false,status:'STOP_FOR_REVIEW',reason:'RESERVE_REJECTED_OR_UNCERTAIN'};
  },
  async markDispatched({key,fenceToken,expectedWorkspaceVersion,action}={}){
   const fence=readFence(fenceToken);
   if(!fence||!sameAction(key,action)||!Number.isSafeInteger(expectedWorkspaceVersion)||
      expectedWorkspaceVersion<1)return notReady('INVALID_DISPATCH');
   const r=await call('DISPATCH',{
    p_event_key:key,p_payload:action,p_expected_version:expectedWorkspaceVersion,
    p_chart_index:action.chartIndex,p_agent_id:E825_AGENT,p_fence:fence
   });
   if(r?.status==='DISPATCHED'&&asFence(r.fence)===fenceToken)
    return {ok:true,status:'DISPATCHED',fenceToken};
   return notReady('DISPATCH_ACK_UNCERTAIN_NO_PROVIDER_CALL');
  },
  async markAborted({key,fenceToken}={}){
   const fence=readFence(fenceToken);
   if(!kvalid(key)||!fence)return notReady('INVALID_ABORT');
   const r=await call('ABORT',{p_event_key:key,p_fence:fence});
   return r?.status==='ABORTED_BEFORE_ADD'
    ?{ok:true,status:'ABORTED'}:notReady('ABORT_ACK_UNVERIFIED');
  },
  // Missing server-side independent holdPending() RPC is a release BLOCKER.
  // We cannot pretend a journal row was PENDING or incident-recorded.
  async holdPending(){return notReady('HOLD_PENDING_RPC_NOT_RELEASED');},
  // A lab adapter has never called OpenMarket; no method may fabricate
  // UNKNOWN/COMMITTED provider outcomes or even a test drawing receipt.
  async markUnknown(){return notReady('PROVIDER_OUTCOME_NOT_ATTESTED');},
  async markCommitted(){return notReady('PROVIDER_RECEIPT_NOT_ATTESTED');}
 });
}
