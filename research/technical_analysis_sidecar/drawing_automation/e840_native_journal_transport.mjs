// E8.40 native Production journal transport for the deployed E839 API.
// Server-owned connection only. No administrator fallback, SQL interpolation,
// token exposure, automatic retries or unsupported COMMIT. Not released.
const W='Bff6ymmQ';
const unavailable=reason=>Object.freeze({ok:false,status:'STOP_FOR_REVIEW',reason});
const fencePattern=/^[1-9][0-9]{0,18}$/;
const keyPattern=/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):([HL]):([0-9]{13}):BREAK$/;
const idPattern=/^[A-Za-z0-9_.:@-]{8,128}$/;
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>a?.chartIndex===b?.chartIndex&&a?.tool==='HorizontalLine'&&b?.tool==='HorizontalLine'&&
 a?.text===b?.text&&a?.anchors?.length===1&&b?.anchors?.length===1&&
 a.anchors[0].role==='point'&&b.anchors[0].role==='point'&&
 a.anchors[0].time===b.anchors[0].time&&a.anchors[0].price===b.anchors[0].price&&
 ['color','lineStyle','lineWidth'].every(k=>a.style?.[k]===b.style?.[k]);
const safeInt=x=>Number.isSafeInteger(x)&&x>0;
async function encode({key,action,agentId,engineSha,analysisId}){
 const m=typeof key==='string'&&keyPattern.exec(key);
 if(!m||m[1]!==m[2]||!idPattern.test(agentId??'')||
    !/^[0-9a-f]{40}$/.test(engineSha??'')||!/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(analysisId??''))
   throw Error('INTENT_PROVENANCE_INVALID');
 const tf=m[1],ev=key.split('|')[4],a=action?.anchors?.[0],period=tf==='4H'?14400000:86400000;
 const bos=action?.text==='FWIOS BOS '+tf+' '+ev,choch=action?.text==='FWIOS CHOCH '+tf+' '+ev;
 const color=choch?'#E49A34':m[3]==='H'?'#2EAB64':'#D95763';
 const lineStyle=choch?'dashed':'solid';
 if(action?.chartIndex!==(tf==='4H'?0:1)||action?.tool!=='HorizontalLine'||(!bos&&!choch)||
    action?.anchors?.length!==1||a?.role!=='point'||!safeInt(a.time)||a.time<=Number(m[4])||
    a.time%period!==0||a.time>Date.now()||Date.now()-a.time>period+600000||
    !Number.isFinite(a.price)||a.price<=0||action.style?.color!==color||
    action.style?.lineStyle!==lineStyle||action.style?.lineWidth!==2)
   throw Error('INTENT_ACTION_INVALID');
 const intent={event_key:key,agent_id:agentId,chartIndex:action.chartIndex,tool:'HorizontalLine',
   text:action.text,anchors:[{role:'point',time:a.time,price:a.price}],
   style:{color,lineStyle,lineWidth:2},engine_sha:engineSha,analysis_id:analysisId,closed_at_ms:a.time};
 const raw=JSON.stringify(intent);
 const hash=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)));
 return {intent,raw,hash};
}
// sql must be a dedicated postgres.js client opened outside any transaction.
// Its awaited single statement is the transaction boundary. No generic SQL
// or role switching is exported by this port.
export function createNativeJournalTransport({sql,agentId,engineSha,analysisId}={}){
 if(typeof sql?.unsafe!=='function')throw Error('NATIVE_WRITER_CONNECTION_REQUIRED');
 let claim=null,busy=false,dispatchPermit=null;
 async function identity(){
   const r=await sql.unsafe("select current_user::text as role,session_user::text as login,current_database() as db");
   if(r?.length!==1||r[0].role!=='fwios_chart_writer'||r[0].login!=='fwios_chart_writer'||r[0].db!=='postgres')
     throw Error('NATIVE_WRITER_IDENTITY_MISMATCH');
 }
 async function readStatus({scope}={}){
   if(scope!==W)return unavailable('WRONG_WORKSPACE');
   await identity();
   const r=await sql.unsafe('select fwios_chart_internal.e839_read_status() as result');
   const v=r?.[0]?.result;
   if(r?.length!==1||v?.workspace_id!==W||!Number.isSafeInteger(v.unresolved_count))
     return unavailable('JOURNAL_STATUS_UNVERIFIED');
   return v;
 }
 async function transition(op,c,fence){
   await identity();
   const r=await sql.unsafe('select fwios_chart_internal.e839_transition($1::text,$2::text,$3::text,$4::bigint,$5::bigint) as result',
      [op,c.key,c.raw,String(c.version),fence??null]);
   const v=r?.[0]?.result;
   if(r?.length!==1||!v||typeof v.status!=='string')throw Error('TRANSITION_ACK_MISSING');
   return v;
 }
 const verified=(v,c,status,fence)=>v?.status===status&&v.workspace_id===W&&v.event_key===c.key&&
    v.hash===c.hash&&fencePattern.test(v.fence??'')&&BigInt(v.fence)<=9223372036854775806n&&
    (fence===undefined||v.fence===fence)&&safeInt(v.lease_until_ms);
 const token=f=>'fence:'+f.padStart(16,'0');
 const locked=async(fn)=>{if(busy)return unavailable('NATIVE_CALL_IN_PROGRESS');busy=true;
   try{return await fn()}catch{return unavailable('NATIVE_ACK_UNCERTAIN_NO_RETRY')}finally{busy=false;}};
 async function reserve({key,scope,expectedWorkspaceVersion,action}={}){
   return locked(async()=>{
     if(claim||scope!==W||!safeInt(expectedWorkspaceVersion))return unavailable('INVALID_OR_USED_INTENT');
     const p=await encode({key,action,agentId,engineSha,analysisId});
     const c={...p,key,version:expectedWorkspaceVersion};
     // Keep the local intent even if ACK is lost. Never retry RESERVE in this instance.
     claim=c;
     const v=await transition('RESERVE',c,null);
     if(!verified(v,c,'PENDING')||v.lease_until_ms<=Date.now()+15000)
       return unavailable('RESERVE_ACK_NOT_VERIFIED');
     c.fence=v.fence;c.phase='PENDING';
     return {acquired:true,status:'PENDING',fenceToken:token(v.fence),leaseUntilMs:v.lease_until_ms};
   });
 }
 async function step(op,{key,fenceToken,expectedWorkspaceVersion,action}={}){
   return locked(async()=>{
     const c=claim;
     if(!c?.fence||key!==c.key||fenceToken!==token(c.fence)||
        (op==='UNKNOWN'?c.phase!=='ADD_DISPATCHED':c.phase!=='PENDING')||
        (op==='DISPATCH'&&(expectedWorkspaceVersion!==c.version||!same(action,c.intent))))
       return unavailable('FENCE_OR_INTENT_MISMATCH');
     // No second transition if the first response is ambiguous.
     c.phase='UNCERTAIN';dispatchPermit=null;
     const v=await transition(op,c,c.fence);
     const target={HOLD:'PENDING',DISPATCH:'ADD_DISPATCHED',ABORT:'ABORTED',UNKNOWN:'UNKNOWN'}[op];
     if(!verified(v,c,target,c.fence))return unavailable('TRANSITION_ACK_UNVERIFIED');
     c.phase=op==='HOLD'?'HELD':target;
     if(op==='DISPATCH'){
       if(v.lease_until_ms<=Date.now()+15000)return unavailable('DISPATCH_LEASE_TOO_SHORT');
       dispatchPermit={status:'ADD_DISPATCHED',workspaceId:W,eventKey:c.key,
         fence:c.fence,leaseUntilMs:v.lease_until_ms,hash:c.hash,expectedWorkspaceVersion:c.version};
     }
     return {ok:true,status:op==='DISPATCH'?'DISPATCHED':target,fenceToken:token(c.fence)};
   });
 }
 // E836 transport may consume only this exact acknowledged dispatch once.
 // Actual deployment must also independently verify provider binding and COMMIT.
 function consumeDispatch({action,agentId:boundAgent,credentialId}={}){
   const p=dispatchPermit,c=claim;dispatchPermit=null;
   if(!p||c?.phase!=='ADD_DISPATCHED'||p.leaseUntilMs<=Date.now()+15000||
      boundAgent!==agentId||typeof credentialId!=='string'||credentialId.length<8||
      action?.workspaceId!==W||action?.eventKey!==c.key||!same(action,c.intent))
     throw Error('DURABLE_DISPATCH_PERMIT_UNAVAILABLE');
   return Object.freeze(p);
 }
 return Object.freeze({kind:'E840_NATIVE_JOURNAL_PARTIAL_UNRELEASED',readStatus,reserve,
   holdPending:a=>step('HOLD',a),markDispatched:a=>step('DISPATCH',a),
   markAborted:a=>step('ABORT',a),markUnknown:a=>step('UNKNOWN',a),
   consumeDispatch,markCommitted:async()=>unavailable('PROVIDER_COMMIT_API_NOT_DEPLOYED'),
   production_commit_allowed:false,automatic_drawing:false});
}
