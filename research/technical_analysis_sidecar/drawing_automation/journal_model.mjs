// E8.14 TEST REFERENCE MODEL — MEMORY ONLY. NEVER a Production Journal adapter.
// Documents the desired atomic unique-event and single-workspace fencing semantics.
// Real durability requires separately authorized PostgreSQL private schema + RPCs,
// restart/race tests and independently authenticated cloud writer validation.
export const JOURNAL_MODEL_VERSION='fwios-e814-offline-journal-state-contract-v1';
const WORKSPACE='Bff6ymmQ';
const KEY=/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(?:4H|1D):[HL]:[0-9]{13}:BREAK$/;
const goodKey=k=>typeof k==='string'&&KEY.test(k)&&k.split('|')[3]===k.split('|')[4].split(':')[0];
const freeze=o=>Object.freeze(o);
/** Test-only deterministic state machine. DO NOT mark durable or fenceEnforcedByWriter true. */
export function createOfflineJournalModel({nowMs=()=>Date.now()}={}){
 const events=new Map();let serial=0;
 const check=(key,fenceToken)=>{
  const row=events.get(key);
  if(!row||row.fenceToken!==fenceToken)return null;
  return row;
 };
 return freeze({
  kind:'OFFLINE_NON_DURABLE_JOURNAL_MODEL',durable:false,
  atomicUniqueClaim:false,fenceEnforcedByWriter:false,
  reserve:async({key,scope,expectedWorkspaceVersion})=>{
   if(scope!==WORKSPACE||!goodKey(key)||
    !Number.isSafeInteger(expectedWorkspaceVersion)||expectedWorkspaceVersion<1)
    return freeze({acquired:false,status:'INVALID'});
   const existing=events.get(key);
   if(existing)return freeze({acquired:false,status:existing.status});
   // The workspace is single-flight, including UNKNOWN and expired but unresolved.
   if([...events.values()].some(x=>x.status==='PENDING'||x.status==='UNKNOWN'))
    return freeze({acquired:false,status:'WORKSPACE_QUARANTINED_OR_LEASE_HELD'});
   serial++;
   const fenceToken='fence:'+String(serial).padStart(16,'0');
   const leaseUntilMs=nowMs()+120000;
   events.set(key,{key,scope,status:'PENDING',fenceToken,
    expectedWorkspaceVersion,leaseUntilMs,drawingId:null});
   return freeze({acquired:true,status:'PENDING',fenceToken,leaseUntilMs});
  },
  markUnknown:async({key,fenceToken})=>{
   const r=check(key,fenceToken);if(!r||r.status!=='PENDING')return freeze({ok:false});
   r.status='UNKNOWN';return freeze({ok:true});
  },
  markAborted:async({key,fenceToken})=>{
   const r=check(key,fenceToken);if(!r||r.status!=='PENDING')return freeze({ok:false});
   r.status='ABORTED';return freeze({ok:true});
  },
  markCommitted:async({key,fenceToken,drawingId,workspaceVersion})=>{
   const r=check(key,fenceToken);
   if(!r||r.status!=='PENDING'||nowMs()>=r.leaseUntilMs||
       typeof drawingId!=='string'||drawingId.length<8||
       !Number.isSafeInteger(workspaceVersion)||workspaceVersion<=r.expectedWorkspaceVersion)
    return freeze({ok:false});
   r.status='COMMITTED';r.drawingId=drawingId;return freeze({ok:true});
  },
  peek:async(key)=>events.has(key)?freeze({...events.get(key)}):null
 });
}
