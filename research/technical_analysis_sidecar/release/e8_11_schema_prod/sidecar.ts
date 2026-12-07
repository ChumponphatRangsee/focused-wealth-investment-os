import {summarizeValidatedSidecarV6} from './v6_bridge.mjs';
import {summarizeVerifiedStructure} from './structure_bridge.mjs';
import {ASSETS,TF,TARGET,iso,fail,parseClock,parsePage,quality,indicatorsFromBars,INDICATOR_VERSION,instrument,validateInstrument,boundary,marketIdentity,datasetFingerprint,deterministicAnalysisId,DATASET_SERIALIZATION_VERSION,INDICATOR_CONFIG} from './engine.ts';
import type {Asset,Provider,Tf,Bar} from './engine.ts';
import {classifyContext,CONTEXT_SCHEMA} from './mtf_classifier.ts';
const HOST={bybit:'https://api.bybit.com',okx:'https://www.okx.com'};
const CANDLE_PATH={bybit:'/v5/market/kline',okx:'/api/v5/market/history-candles'};
const marketSource=(p:Provider,a:Asset)=>({...marketIdentity(p,a),provider_hostname:new URL(HOST[p]).hostname,source_api_endpoint:HOST[p]+CANDLE_PATH[p]});
const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const error=(e:unknown)=>e instanceof Error?e.message:'UNKNOWN_ERROR';
const SAFETY={auto_trade:false,portfolio_mutation:false,database_mutation:false,cron_mutation:false,production_activation:false,chart_annotations_allowed:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'};
const tfs=Object.keys(TF) as Tf[];
// Optional manual-only in-memory capture; never passed by the HTTP handler.
export type ValidatedInput={provider:Provider;asset:Asset;tf:Tf;snapshotAt:string;bars:readonly Readonly<Bar>[]};
export type InputObserver=(input:ValidatedInput)=>void;
export class Client{
 private next=0;
 constructor(private f:typeof fetch,private deadline:number,private now:()=>number=Date.now,private delay:typeof sleep=sleep,private observeInput?:InputObserver){}
 async request(p:Provider,path:string,params:Record<string,string>={}){
 const url=new URL(path,HOST[p]);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 for(let attempt=0;attempt<2;attempt++){
 const slot=Math.max(this.now(),this.next);this.next=slot+180;if(slot+8000>this.deadline)fail('REQUEST_DEADLINE');await this.delay(Math.max(0,slot-this.now()));
 let r:Response;try{r=await this.f(url,{method:'GET',redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(Math.min(8000,Math.max(1,this.deadline-this.now())))})}catch{fail('NETWORK_OR_TIMEOUT')}
 if(r.status===429||r.status>=500){if(attempt===0){await this.delay(1000);continue}fail('HTTP_'+r.status)}
 if(!r.ok)fail('HTTP_'+r.status);const body=await r.text();if(body.length>2_000_000)fail('PAYLOAD_TOO_LARGE');const x=JSON.parse(body);
 if((p==='bybit'&&[10006,10429].includes(x?.retCode))||(p==='okx'&&['50011','50040','50061'].includes(x?.code))){if(attempt===0){await this.delay(1000);continue}fail('PROVIDER_RATE_LIMIT')}return x;
 }return fail('RETRY_EXHAUSTED');}
 currentTime(){return this.now()}
 async clock(p:Provider){const before=this.now();const x=await this.request(p,p==='bybit'?'/v5/market/time':'/api/v5/public/time');return parseClock(p,x,before,this.now())}
 async identity(p:Provider,a:Asset){const x=await this.request(p,p==='bybit'?'/v5/market/instruments-info':'/api/v5/public/instruments',p==='bybit'?{category:'spot',symbol:instrument(p,a)}:{instType:'SPOT',instId:instrument(p,a)});validateInstrument(p,a,x)}
 async collect(p:Provider,a:Asset,tf:Tf,asof:number){
 const [,,by,ok]=TF[tf],limit=p==='bybit'?1000:300;const seen=new Set<number>(),bars:Bar[]=[];let cursor:number|undefined,pages=0,exhausted=false;
 for(;pages<4&&bars.length<TARGET;){const params:Record<string,string>=p==='bybit'?{category:'spot',symbol:instrument(p,a),interval:by,limit:String(limit)}:{instId:instrument(p,a),bar:ok,limit:String(limit)};if(cursor!==undefined)params[p==='bybit'?'end':'after']=String(p==='bybit'?cursor-1:cursor);
 const x=await this.request(p,CANDLE_PATH[p],params);pages++;const page=parsePage(p,a,tf,x,asof,limit,cursor);if(!page.length){exhausted=true;break}for(const b of page){if(seen.has(b.t))fail('DUPLICATE_TIMESTAMP');seen.add(b.t);if(b.closed)bars.push(b)}cursor=page.at(-1)!.t;}
 bars.sort((a,b)=>a.t-b.t);const q=quality(bars,tf,asof);if(boundary(tf,this.now())!==boundary(tf,asof)){q.reasons.push('BOUNDARY_CHANGED_OR_CLOCK_MISMATCH');q.status='DATA_INCOMPLETE'}
 const collectedAt=this.now();
 const fingerprint=q.status==='PASS'?await datasetFingerprint(p,a,tf,bars):null;
 const output=q.status==='PASS'?indicatorsFromBars(bars):null;
 if(output&&this.observeInput)this.observeInput(Object.freeze({provider:p,asset:a,tf,snapshotAt:iso(asof),bars:Object.freeze(bars.map(b=>Object.freeze({...b})))}));
 return {tf,...q,pages,history_exhausted:exhausted,history_limit_reached:!exhausted&&bars.length<TARGET,indicators:output,
 provenance:{market_source:{...marketSource(p,a),timeframe:tf},
  dataset_fingerprint:fingerprint,serialization_version:DATASET_SERIALIZATION_VERSION,hash_algorithm:'SHA-256',
  temporal:{exchange_snapshot_at:iso(asof),collected_at:iso(collectedAt),last_open:bars.length?iso(bars.at(-1)!.t):null,
   timeframe_duration_ms:TF[tf][0],utc_alignment:tf==='1W'?'MONDAY_00:00_UTC':'UTC_EPOCH_MULTIPLE',
   freshness_status:q.reasons.some(x=>x==='STALE_OR_MISSING_LATEST'||x==='BOUNDARY_CHANGED_OR_CLOCK_MISMATCH')?'NOT_FRESH':'LATEST_CLOSED_PRESENT'},
  minimum_history_met:bars.length>=INDICATOR_CONFIG.minimum_closed_bars,
  indicator_engine_version:output?INDICATOR_VERSION:null,
  indicator_config_version:output?INDICATOR_CONFIG.version:null}};}
}
async function analyzeProvider(client:Client,p:Provider,a:Asset){try{const clock=await client.clock(p);await client.identity(p,a);const frames=[];for(const tf of tfs){try{frames.push(await client.collect(p,a,tf,clock))}catch(e){frames.push({tf,status:'DATA_INCOMPLETE',reasons:[error(e)],indicators:null,provenance:null})}}const changed=tfs.some(tf=>boundary(tf,clock)!==boundary(tf,client.currentTime()));return {exchange:p,instrument:instrument(p,a),exchange_asof:iso(clock),status:!changed&&frames.every(x=>x.status==='PASS')?'PASS':'DATA_INCOMPLETE',...(changed?{error:'SNAPSHOT_BOUNDARY_CHANGED'}:{}),frames};}catch(e){return {exchange:p,instrument:instrument(p,a),status:'DATA_INCOMPLETE',error:error(e),frames:[]}}}
export async function analyzeAsset(client:Client,a:Asset){
 const attempts=[];let selected=await analyzeProvider(client,'bybit',a);attempts.push(selected);
 if(selected.status!=='PASS'){selected=await analyzeProvider(client,'okx',a);attempts.push(selected)}
 const collected=selected.status==='PASS';
 const fingerprints=selected.frames.flatMap(f=>f.provenance?.dataset_fingerprint?[{tf:f.tf,dataset_fingerprint:f.provenance.dataset_fingerprint}]:[]);
 const candidateId=collected?await deterministicAnalysisId(selected.exchange,a,fingerprints):null;
 const {frames:contexts,warnings,...market_context}=classifyContext(a,selected,candidateId);
 const ok=collected&&market_context.status==='CLASSIFIED';
 // Preserve selected numerical frames for diagnostics, never duplicate them in attempts.
 const frames=ok?selected.frames.map(f=>({...f,context:contexts.find(c=>c.tf===f.tf)!})):[];
 const provider_attempts=attempts.map(x=>({exchange:x.exchange,instrument:x.instrument,status:x.status,
   error:'error'in x?x.error:null,exchange_asof:'exchange_asof'in x?x.exchange_asof:null,
   frame_status:x.frames.map(f=>({tf:f.tf,status:f.status,reasons:f.reasons}))}));
 return {schema_version:CONTEXT_SCHEMA,asset:a,analysis_id:ok?candidateId:null,quote_currency:'USDT',
   exchange:ok?selected.exchange:null,instrument:ok?selected.instrument:null,quality_status:ok?'PASS':'DATA_INCOMPLETE',
   history_quality:ok?(frames.some(f=>f.context.ema200_quality==='LIMITED')?'LIMITED':'TARGET_MET'):null,
   market_context,frames,provider_attempts,
   provider_provenance:ok?{market:'SPOT',host:HOST[selected.exchange],source:'PUBLIC_REST_CANDLES',same_exchange_across_timeframes:true,...marketSource(selected.exchange,a),selected_provider:selected.exchange,fallback_used:selected.exchange!=='bybit'}:null,
   selection_provenance:{selected_provider:ok?selected.exchange:null,fallback_attempted:attempts.length>1,fallback_used:ok&&selected.exchange==='okx'},warnings};
}
export async function handler(req:Request,secret:string|undefined,f:typeof fetch=fetch,now:()=>number=Date.now,delay:typeof sleep=sleep,diagnostic?:(f:typeof fetch,now:()=>number,delay:typeof sleep,asset:Asset)=>Promise<unknown>,manualContextEnabled:boolean=false,structurePreviewEnabled:boolean=false){const start=now(),reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 if(req.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);if(!secret||secret.length<32)return reply({error:'PROBE_AUTH_NOT_CONFIGURED'},503);const token=req.headers.get('x-fwios-probe-token')||'';if(token.length>4096)return reply({error:'UNAUTHORIZED'},401);
 const enc=new TextEncoder(),[a,b]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(secret)),crypto.subtle.digest('SHA-256',enc.encode(token))]);let diff=0;const aa=new Uint8Array(a),bb=new Uint8Array(b);for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];if(diff)return reply({error:'UNAUTHORIZED'},401);
 let body:any;try{const raw=await req.text();if(raw.length>4096)return reply({error:'PAYLOAD_TOO_LARGE'},413);body=raw.trim()?JSON.parse(raw):{assets:['BTC']}}catch{return reply({error:'BAD_JSON'},400)}
 if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.hasOwn(body,'diagnostic')){
  if(Object.keys(body).length!==2||body.diagnostic!=='integrity'||!Array.isArray(body.assets)||body.assets.length!==1||!ASSETS.includes(body.assets[0] as Asset))return reply({error:'INVALID_DIAGNOSTIC_REQUEST'},400);
  if(!diagnostic)return reply({error:'DIAGNOSTIC_NOT_CONFIGURED'},503);
  try{return reply(await diagnostic(f,now,delay,body.assets[0] as Asset))}catch{return reply({error:'DIAGNOSTIC_EXECUTION_FAILED'},500)}
 }

 // E8.2 prospective manual-only diagnostics, AFTER existing JWT gateway and
 // constant-time probe-token check. Disabled by default, including index.ts.
 // Never accepts user-supplied bars or writes any chart/DB/portfolio state.
 if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.hasOwn(body,'manual_context')){
  if(Object.keys(body).length!==2||!['volume_atr','volume_atr_structure'].includes(body.manual_context)||
     !Array.isArray(body.assets)||body.assets.length!==1||body.assets[0]!=='BTC')
   return reply({error:'INVALID_MANUAL_CONTEXT_REQUEST',...SAFETY},400);
  if(manualContextEnabled!==true)return reply({error:'MANUAL_CONTEXT_NOT_RELEASED',...SAFETY},503);
  if(body.manual_context==='volume_atr_structure'&&structurePreviewEnabled!==true)
   return reply({error:'STRUCTURE_PREVIEW_NOT_RELEASED',...SAFETY},503);
  const observed:ValidatedInput[]=[];
  const observer:InputObserver=(input)=>{
   if(input.asset==='BTC'&&observed.length<7)observed.push(input);
  };
  try{
   const manualClient=new Client(f,start+100000,now,delay,observer);
   const analysis=await analyzeAsset(manualClient,'BTC');
   const result=await summarizeValidatedSidecarV6({analysis,validatedInputs:observed});
   if(body.manual_context==='volume_atr_structure'){
    const structure_preview=summarizeVerifiedStructure({analysis,validatedInputs:observed,validatedSummary:result});
    const previewReady=result.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW'&&structure_preview.status==='PREVIEW_READY';
    return reply({...result,
       structure_deployment:previewReady?'MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE':'MANUAL_READ_ONLY_PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE',
       structure_native_engine_status:'UNAVAILABLE_V6_NATIVE_ENGINE',
       structure_preview,...SAFETY,mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE'},
       previewReady?200:422);
   }
   return reply({...result,...SAFETY,mode:'MANUAL_READ_ONLY_CONTEXT_CANDIDATE'},
     result.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW'?200:422);
  }catch{
   return reply({error:'MANUAL_CONTEXT_EXECUTION_FAILED',...SAFETY},500);
  }
 }
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='assets')||!Array.isArray(body.assets)||body.assets.length<1||body.assets.length>6||new Set(body.assets).size!==body.assets.length||body.assets.some((x:unknown)=>!ASSETS.includes(x as Asset)))return reply({error:'INVALID_ASSET_LIST'},400);
 const assets=body.assets as Asset[],results:Awaited<ReturnType<typeof analyzeAsset>>[]=new Array(assets.length),client=new Client(f,start+100000,now,delay);let i=0;await Promise.all(Array.from({length:Math.min(2,assets.length)},async()=>{while(i<assets.length){const k=i++;results[k]=await analyzeAsset(client,assets[k])}}));return reply({mode:'MANUAL_TECHNICAL_ANALYSIS_DRAFT',schema_version:CONTEXT_SCHEMA,analysis_timestamp:iso(start),execution_duration_ms:now()-start,indicator_version:INDICATOR_VERSION,indicator_configuration:INDICATOR_CONFIG,provenance_contract_version:'ta-provenance-v1',reproducibility:'CONDITIONAL_ON_ORIGINAL_NORMALIZED_DATASET',...SAFETY,results});}
