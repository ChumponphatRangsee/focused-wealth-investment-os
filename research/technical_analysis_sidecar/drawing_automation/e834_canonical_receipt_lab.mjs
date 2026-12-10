// E8.34 COPY-only action bytes and synthetic receipt verifier. No I/O or provider calls.
// This is deliberately not a production adapter or a journal port.
import {createHash} from 'node:crypto';
export const ENCODING='E834_ASCII_CANONICAL_ACTION_V1';
export const LAB_AGENT='agent:e829-copy-test';
export const LAB_ENGINE='c9389300541f66e973b6ecd1d9be986c768162a7'; // prior E830 fixture pin, not real engine attestation
const WORKSPACE='Bff6ymmQ', CREDENTIAL='lab_only_credential_e834';
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|')&&
 Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const int=n=>Number.isSafeInteger(n)&&n>=0&&!Object.is(n,-0);
const ms=n=>int(n)&&n>=1e12&&n<1e13;
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const fail=()=>{throw Error('INVALID_E834_CANONICAL_ACTION');};
const numberText=n=>{
 if(!Number.isFinite(n)||Object.is(n,-0)||n<0||n>Number.MAX_SAFE_INTEGER)fail();
 if(Number.isSafeInteger(n))return String(n);
 if(n>1e7||Number(n.toFixed(8))!==n)fail();
 return n.toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
};
function canonical(o){
 if(typeof o==='string'){
  if(!/^[\x20-\x7e]+$/.test(o))fail();
  return JSON.stringify(o);
 }
 if(typeof o==='number')return numberText(o);
 if(Array.isArray(o))return '['+o.map(canonical).join(',')+']';
 if(o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype)
  return '{'+Object.keys(o).sort().map(k=>canonical(k)+':'+canonical(o[k])).join(',')+'}';
 fail();
}
export function encodeAction(a){
 if(!exact(a,['event_key','agent_id','chartIndex','tool','text','anchors','style','engine_sha','analysis_id','closed_at_ms']))fail();
 const m=typeof a.event_key==='string'&&/^Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):([HL]):([0-9]{13}):BREAK$/.exec(a.event_key);
 if(!m||m[1]!==m[2]||a.agent_id!==LAB_AGENT||a.engine_sha!==LAB_ENGINE||
  typeof a.analysis_id!=='string'||!/^ta-analysis-sha256-v1:[0-9a-f]{64}$/.test(a.analysis_id)||
  !int(a.chartIndex)||a.chartIndex!==(m[1]==='4H'?0:1)||a.tool!=='HorizontalLine'||
  !ms(a.closed_at_ms)||!ms(Number(m[4])))fail();
 const period=m[1]==='4H'?14400000:86400000;
 if(a.closed_at_ms%period!==0||Number(m[4])>=a.closed_at_ms)fail();
 const e=m[2]+':'+m[3]+':'+m[4]+':BREAK';
 const type=a.text==='FWIOS BOS '+m[1]+' '+e?'BOS':a.text==='FWIOS CHOCH '+m[1]+' '+e?'CHOCH':null;
 if(!type||!Array.isArray(a.anchors)||a.anchors.length!==1||
  !exact(a.anchors[0],['role','time','price'])||a.anchors[0].role!=='point'||
  a.anchors[0].time!==a.closed_at_ms||typeof a.anchors[0].price!=='number'||
  !Number.isFinite(a.anchors[0].price)||a.anchors[0].price<=0||a.anchors[0].price>1e7)fail();
 if(!exact(a.style,['color','lineStyle','lineWidth'])||a.style.lineWidth!==2||
  a.style.lineStyle!==(type==='CHOCH'?'dashed':'solid')||
  a.style.color!==(type==='CHOCH'?'#E49A34':m[3]==='H'?'#2EAB64':'#D95763'))fail();
 const bytes=canonical(a);
 return Object.freeze({encoding:ENCODING,bytes,sha256:hash(bytes)});
}
// Strict wire ingress. Equality against the only valid encoding rejects all
// duplicate keys (including escaped aliases/nested keys), whitespace, exponent,
// rounding aliases, noncanonical key order and Unicode escapes BEFORE any SQL.
export function parseCanonicalAction(raw){
 if(typeof raw!=='string'||raw.length>16384||!/^[\x20-\x7e]+$/.test(raw))fail();
 let a;try{a=JSON.parse(raw);}catch{fail();}
 const encoded=encodeAction(a);
 if(raw!==encoded.bytes)fail();
 return encoded;
}
const id=s=>typeof s==='string'&&/^lab_only_[a-z0-9]{8,64}$/.test(s);
const fence=s=>typeof s==='string'&&/^[1-9][0-9]{0,18}$/.test(s)&&BigInt(s)<=9223372036854775806n;
const result=(status,reason)=>Object.freeze({status,reason,lab_only:true,provider_verified:false,
 production_commit_allowed:false,automatic_retry:false,auto_trade:false,portfolio_mutation:false,automatic_drawing:false});
// All ports are explicit synthetic inputs. No ability to attest actual provider
// identity or commit; no accepted result is named RECORDED_AND_VERIFIED/COMMITTED.
export function validateLabReceipt({rawAction,dispatch,receipt,readback,nowMs}={}){
 try{
  const e=parseCanonicalAction(rawAction),a=JSON.parse(e.bytes);
  if(!exact(dispatch,['kind','status','workspace_id','event_key','action_hash','fence','expected_version','dispatched_at_ms','lease_until_ms'])||
   dispatch.kind!=='SYNTHETIC_DURABLE_ACK'||dispatch.status!=='ADD_DISPATCHED'||
   dispatch.workspace_id!==WORKSPACE||dispatch.event_key!==a.event_key||dispatch.action_hash!==e.sha256||
   !fence(dispatch.fence)||!int(dispatch.expected_version)||dispatch.expected_version<1||
   !ms(dispatch.dispatched_at_ms)||!ms(dispatch.lease_until_ms)||!ms(nowMs)||
   dispatch.dispatched_at_ms<a.closed_at_ms||dispatch.lease_until_ms<=nowMs||nowMs<dispatch.dispatched_at_ms)
   return result('STOP_FOR_REVIEW','LAB_DISPATCH_NOT_VERIFIED');
  if(!exact(receipt,['kind','credential_id','agent_id','workspace_id','event_key','action_hash','fence','expected_version','version','drawing_id','receipt_id','issued_at_ms'])||
   receipt.kind!=='SYNTHETIC_LAB_ONLY'||receipt.credential_id!==CREDENTIAL||receipt.agent_id!==LAB_AGENT||
   receipt.workspace_id!==WORKSPACE||receipt.event_key!==a.event_key||receipt.action_hash!==e.sha256||
   receipt.fence!==dispatch.fence||receipt.expected_version!==dispatch.expected_version||
   !int(receipt.version)||receipt.version!==dispatch.expected_version+1||
   !id(receipt.drawing_id)||!id(receipt.receipt_id)||!ms(receipt.issued_at_ms)||
   receipt.issued_at_ms<dispatch.dispatched_at_ms||receipt.issued_at_ms>nowMs)
   return result('STOP_FOR_REVIEW','LAB_RECEIPT_MISMATCH');
  if(!exact(readback,['kind','workspace_id','version','observed_at_ms','marks'])||
   readback.kind!=='SYNTHETIC_INDEPENDENT_READBACK'||readback.workspace_id!==WORKSPACE||
   readback.version!==receipt.version||!ms(readback.observed_at_ms)||
   readback.observed_at_ms<receipt.issued_at_ms||readback.observed_at_ms>nowMs||
   !Array.isArray(readback.marks)||readback.marks.length>1000||
   readback.marks.some(m=>!m||typeof m.drawing_id!=='string')||
   new Set(readback.marks.map(m=>m.drawing_id)).size!==readback.marks.length)
   return result('STOP_FOR_REVIEW','LAB_READBACK_NOT_VERIFIED');
  const matches=readback.marks.filter(m=>m.drawing_id===receipt.drawing_id||m.text===a.text);
  const m=matches[0];
  if(matches.length!==1||!exact(m,['drawing_id','agent_id','chartIndex','tool','text','anchors','style'])||
   m.drawing_id!==receipt.drawing_id||m.agent_id!==LAB_AGENT||
   m.chartIndex!==a.chartIndex||m.tool!==a.tool||m.text!==a.text||
   canonical(m.anchors)!==canonical(a.anchors)||canonical(m.style)!==canonical(a.style))
   return result('STOP_FOR_REVIEW','LAB_DRAWING_MISMATCH');
  return result('LAB_RECEIPT_VALIDATED','SYNTHETIC_ONLY');
 }catch{return result('STOP_FOR_REVIEW','INVALID_OR_MISSING_LAB_EVIDENCE');}
}
