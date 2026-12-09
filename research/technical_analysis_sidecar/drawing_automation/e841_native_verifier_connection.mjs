// E8.41 native verifier port for the already deployed E841 private COMMIT API.
// Run only in a released server runtime. The MVP uses a separate native DB
// role and independent provider readback within the same invocation.
// No public endpoint, writer-role fallback, provider-scope fabrication or retry.
// The supplied binding resolver MUST be provider-authoritative server code.
// Observed ACK evidence must come from the trusted authenticated ADD path,
// never from an arbitrary caller. Provider readback is independently fetched
// here, but is not a provider-signed ACK or a substitute for identity attestation.
import postgres from 'npm:postgres@3.4.3';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
import {releaseVerificationAllowed} from './writer.mjs';
const W='Bff6ymmQ';
const ROLE='fwios_chart_receipt_verifier';
const fields=['kind','workspace_id','event_key','action_sha256','fence','credential_id','agent_id',
 'drawing_id','expected_version','acknowledged_version','observed_version','chart_index','tool',
 'text','anchors','style','author_kind','observed_at_ms'];
const id=/^[A-Za-z0-9_.:@-]{8,128}$/;
const key=/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):[HL]:[0-9]{13}:BREAK$/;
const stop=reason=>Object.freeze({ok:false,status:'STOP_FOR_REVIEW',reason});
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,ks)=>object(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const safe=x=>Number.isSafeInteger(x)&&x>0;
const fresh=r=>safe(r.observed_at_ms)&&r.observed_at_ms<=Date.now()&&Date.now()-r.observed_at_ms<=30000;
function releaseOk(r){
 return r?.writer_enabled===true&&r.user_chart_write_approval===true&&
 r.release_gate_passed===true&&r.scope==='FWIOS_BTC_BOS_CHOCH_ADD_ONLY'&&r.workspace_id===W&&
 releaseVerificationAllowed(r)&&r.provider_scope_binding_verified===true&&
 r.cloud_agent_identity_verified===true&&r.trade_scope_excluded_verified===true&&
 r.durable_dispatch_barrier_verified===true&&r.single_writer_release_approved===true;
}
function bindingOk(b,r){
 return id.test(b?.agentId??'')&&id.test(b?.credentialId??'')&&b.agentId===r.agent_id&&
 b.credentialId===r.credential_id&&Array.isArray(b.scopes)&&b.scopes.includes('mcp:read')&&
 b.scopes.includes('mcp:chart')&&!b.scopes.includes('mcp:trade')&&safe(b.expiresAtMs)&&
 b.expiresAtMs>Date.now()+30000;
}
function receiptOk(r){
 if(!shape(r,fields)||r.kind!=='OPENMARKET_AUTHENTICATED_ACK_READBACK_V1'||r.workspace_id!==W||
 !key.test(r.event_key??'')||!id.test(r.credential_id??'')||!id.test(r.agent_id??'')||
 !/^[A-Za-z0-9_-]{8,128}$/.test(r.drawing_id??'')||!/^[a-f0-9]{64}$/.test(r.action_sha256??'')||
 typeof r.fence!=='string'||!/^[1-9][0-9]{0,18}$/.test(r.fence)||BigInt(r.fence)>9223372036854775807n||
 !safe(r.expected_version)||!safe(r.acknowledged_version)||r.acknowledged_version<=r.expected_version||
 r.observed_version!==r.acknowledged_version||r.tool!=='HorizontalLine'||!['self','peer'].includes(r.author_kind)||
 !fresh(r)||!Array.isArray(r.anchors)||r.anchors.length!==1||
 !shape(r.anchors[0],['role','time','price'])||r.anchors[0].role!=='point'||
 !safe(r.anchors[0].time)||!Number.isFinite(r.anchors[0].price)||r.anchors[0].price<=0||
 !shape(r.style,['color','lineWidth','lineStyle'])||r.style.lineWidth!==2)return false;
 const tf=r.event_key.split('|')[3],ev=r.event_key.split('|')[4];
 const m=/^FWIOS (BOS|CHOCH) (4H|1D) ((4H|1D):([HL]):([0-9]{13}):BREAK)$/.exec(r.text??'');
 if(!m||m[2]!==tf||m[3]!==ev||m[4]!==tf||r.chart_index!==(tf==='4H'?0:1))return false;
 const color=m[1]==='CHOCH'?'#E49A34':m[5]==='H'?'#2EAB64':'#D95763';
 return r.style.color===color&&r.style.lineStyle===(m[1]==='CHOCH'?'dashed':'solid');
}
function inventoryIds(items){
 if(!Array.isArray(items)||items.length>1000)return null;
 const ids=items.map(x=>x?.drawingId);
 return ids.every(x=>typeof x==='string'&&x.length>=8)&&new Set(ids).size===ids.length?ids:null;
}
function readbackOk(w,l,r){
 if(w?.workspaceId!==W||l?.workspaceId!==W||w.version!==r.acknowledged_version)return false;
 const a=inventoryIds(w.drawings),b=inventoryIds(l.marks);
 if(!a||!b||a.length!==b.length||!a.every(x=>b.includes(x)))return false;
 const matches=l.marks.filter(x=>x?.text===r.text);
 const same=x=>x?.drawingId===r.drawing_id&&x.chartIndex===r.chart_index&&x.tool===r.tool&&
 x.text===r.text&&x.anchors?.length===1&&x.anchors[0].time===r.anchors[0].time&&
 x.anchors[0].price===r.anchors[0].price;
 return matches.length===1&&same(matches[0])&&same(w.drawings.find(x=>x.drawingId===r.drawing_id))&&
 matches[0].authorId===r.agent_id&&matches[0].authorKind===r.author_kind&&
 ['color','lineWidth','lineStyle'].every(k=>matches[0].style?.[k]===r.style[k]);
}
async function nativeIdentity(sql){
 const a=await sql.unsafe('select current_user::text as role,session_user::text as login,current_database() as db');
 return a?.length===1&&a[0].role===ROLE&&a[0].login===ROLE&&a[0].db==='postgres';
}
function readVerifierDsn(){
 const dsn=Deno.env.get('FWIOS_E841_NATIVE_VERIFIER_DSN');
 if(!dsn)throw Error('NATIVE_VERIFIER_DSN_UNPROVISIONED');
 let u;try{u=new URL(dsn)}catch{throw Error('NATIVE_VERIFIER_DSN_INVALID')}
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='db.ysjbmeukwbfnxnwqchuq.supabase.co'||
   u.port!=='5432'||u.username!==ROLE||u.pathname!=='/postgres'||!u.password||u.search||u.hash)
  throw Error('NATIVE_VERIFIER_DSN_SCOPE_INVALID');
 return dsn;
}
function openVerifierSql(dsn){
 return postgres(dsn,{max:1,prepare:false,connect_timeout:5,idle_timeout:10,
    ssl:{rejectUnauthorized:true},connection:{statement_timeout:'5000',lock_timeout:'2000'}});
}
// Preflight using the verifier's own restricted native connection before the
// writer reserves or dispatches. No writes; never return credential values.
export async function preflightNativeVerifier({verifyBinding,release}={}){
 if(!releaseOk(release)||typeof verifyBinding!=='function')return stop('VERIFIER_RELEASE_OR_BINDING_UNAVAILABLE');
 let sql;
 try{
  const token=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'';
  if(token.length<20||token.length>8192)return stop('PROVIDER_TOKEN_UNAVAILABLE');
  const b=await verifyBinding(token);
  if(!b||!bindingOk(b,{agent_id:b.agentId,credential_id:b.credentialId}))return stop('PROVIDER_BINDING_UNVERIFIED');
  sql=openVerifierSql(readVerifierDsn());
  if(!await nativeIdentity(sql))return stop('NATIVE_VERIFIER_IDENTITY_MISMATCH');
  const p=await sql.unsafe("select has_function_privilege(current_user,'fwios_chart_internal.e841_commit_observed_receipt(text,bigint,text)','EXECUTE') as can_commit, has_function_privilege(current_user,'fwios_chart_internal.e839_transition(text,text,text,bigint,bigint)','EXECUTE') as can_dispatch");
  if(p?.length!==1||p[0].can_commit!==true||p[0].can_dispatch!==false)return stop('NATIVE_VERIFIER_PRIVILEGE_MISMATCH');
  return Object.freeze({status:'NATIVE_VERIFIER_READY',role:ROLE,workspace_id:W,
    agent_id:b.agentId,credential_id:b.credentialId});
 }catch{return stop('NATIVE_VERIFIER_PREFLIGHT_FAILED_NO_RETRY')}
 finally{if(sql)await sql.end({timeout:5}).catch(()=>{})}
}
// Server-only verifier function, not an HTTP endpoint. No connection
// before the independent release record and actual provider binding exist.
export async function commitObservedReceipt({observed,verifyBinding,release}={}){
 if(!releaseOk(release)||typeof verifyBinding!=='function')return stop('VERIFIER_RELEASE_OR_BINDING_UNAVAILABLE');
 let sql;
 try{
  if(observed?.status!=='PROVIDER_ACK_AND_READBACK_OBSERVED'||observed.provider_readback_verified!==true||
     observed.production_commit_allowed!==false||!receiptOk(observed.receipt))return stop('ACK_EVIDENCE_INVALID');
  // Snapshot the exact receipt bytes. SQL also validates immutable intent,
  // fence, expected version, lease, fresh timestamp and byte integrity.
  const raw=JSON.stringify(observed.receipt),r=JSON.parse(raw);
  if(!receiptOk(r)||observed.drawingId!==r.drawing_id||observed.version!==r.acknowledged_version)
   return stop('ACK_EVIDENCE_MISMATCH');
  const token=Deno.env.get('FWIOS_E815_OPENMARKET_AGENT_TOKEN')||'';
  if(token.length<20||token.length>8192||!bindingOk(await verifyBinding(token),r))
   return stop('PROVIDER_BINDING_UNVERIFIED');
  const dsn=readVerifierDsn();
  const chart=createCloudChartReadOnly({token});
  const [w,l]=await Promise.all([chart.show(W),chart.list(W)]);
  if(!readbackOk(w,l,r)||!fresh(r))return stop('INDEPENDENT_PROVIDER_READBACK_UNVERIFIED');
  if(!bindingOk(await verifyBinding(token),r)||!fresh(r))return stop('PROVIDER_BINDING_CHANGED_OR_EXPIRED');
  sql=openVerifierSql(dsn);
  if(!await nativeIdentity(sql)||!fresh(r))return stop('NATIVE_VERIFIER_IDENTITY_OR_RECEIPT_STALE');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),
    b=>b.toString(16).padStart(2,'0')).join('');
  const a=await sql.unsafe('select fwios_chart_internal.e841_commit_observed_receipt($1::text,$2::bigint,$3::text) as result',
    [r.event_key,r.fence,raw]);
  const ack=a?.[0]?.result;
  if(a?.length!==1||ack?.status!=='COMMITTED'||ack.workspace_id!==W||ack.event_key!==r.event_key||
     ack.fence!==r.fence||ack.drawing_id!==r.drawing_id||ack.confirmed_workspace_version!==r.acknowledged_version||
     ack.receipt_sha256!==hash)return stop('DURABLE_COMMIT_ACK_UNVERIFIED_NO_RETRY');
  return Object.freeze({ok:true,status:'COMMITTED',event_key:r.event_key,drawing_id:r.drawing_id,
    confirmed_workspace_version:r.acknowledged_version,receipt_sha256:hash});
 }catch{return stop('VERIFIER_OR_COMMIT_UNCERTAIN_NO_RETRY')}
 finally{if(sql)await sql.end({timeout:5}).catch(()=>{})}
}
