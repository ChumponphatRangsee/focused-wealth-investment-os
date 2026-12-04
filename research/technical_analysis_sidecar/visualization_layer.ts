// Phase 5.7.6: split analysis reproduction from a bounded chart diagnostic.
// No network in comparator, no persistent raw data, no annotations or trades.
import {TF,ASSETS,MIN,boundary,instrument,quality,datasetFingerprint,deterministicAnalysisId,indicatorsFromBars,INDICATOR_VERSION,INDICATOR_CONFIG,DATASET_SERIALIZATION_VERSION} from './engine.ts';
import type {Asset,Tf,Bar} from './engine.ts';
import {Client,analyzeAsset} from './sidecar.ts';
import type {ValidatedInput} from './sidecar.ts';
import type {verifyChartConsistency} from './openmarket_consistency.ts';
type Analysis=Awaited<ReturnType<typeof analyzeAsset>>;
type Workspace=Parameters<typeof verifyChartConsistency>[1];
type Evidence=Parameters<typeof verifyChartConsistency>[3][number];
type State='PASS'|'FAIL'|'NOT_VERIFIED';
type AnalysisFrame={tf:Tf;status:State;reason:string;bars:number};
type DisplayFrame={tf:Tf;status:'EXACT_WINDOW_MATCH'|'SAMPLE_MATCH_ONLY'|'FAIL'|'NOT_VERIFIED'|'NOT_DISPLAYED';reason:string;matched_bars:number;analysis_bars:number;first_matched_open:string|null;last_matched_open:string|null};
const frames=Object.keys(TF) as Tf[];
const displayFrames=['1D','4H'] as const;
const intervals:Record<Tf,string>={'1W':'1w','1D':'1d','4H':'4h'};
const utc=(s:string)=>{const t=Date.parse(s);return Number.isFinite(t)&&new Date(t).toISOString()===s?t:NaN};
const aggregate=(rows:AnalysisFrame[]):State=>rows.some(x=>x.status==='FAIL')?'FAIL':rows.every(x=>x.status==='PASS')?'PASS':'NOT_VERIFIED';
const result=(tf:Tf,status:State,reason:string,bars=0):AnalysisFrame=>({tf,status,reason,bars});
const display=(tf:Tf,status:DisplayFrame['status'],reason:string,n=0,total=0,first:number|null=null,last:number|null=null):DisplayFrame=>({tf,status,reason,matched_bars:n,analysis_bars:total,first_matched_open:first===null?null:new Date(first).toISOString(),last_matched_open:last===null?null:new Date(last).toISOString()});

// Explicit manual caller supplies transport and time. Never used by handler or CI with real network.
// Capture only the final selected provider's validated frames; discard abandoned attempts.
export async function collectManualAnalysisEvidence(asset:Asset,fetcher:typeof fetch,now:()=>number,delay:(ms:number)=>Promise<void>){
 const inputs:ValidatedInput[]=[];
 const analysis=await analyzeAsset(new Client(fetcher,now()+100000,now,delay,x=>inputs.push(x)),asset);
 return {analysis,inputs:inputs.filter(x=>analysis.quality_status==='PASS'&&x.provider===analysis.exchange&&x.asset===asset)};
}

export async function verifyAnalysisInputs(a:Analysis,inputs:readonly ValidatedInput[]){
 const rows:AnalysisFrame[]=[];
 const verified=new Map<Tf,ValidatedInput>();
 const finish=(status:State,reason:string)=>({status,reason,frames:rows,verified});
 if(a.quality_status!=='PASS'||!a.analysis_id||!a.exchange)return finish('NOT_VERIFIED','NO_VALID_SELECTED_ANALYSIS');
 const p=a.exchange;
 if(!['bybit','okx'].includes(p)||!ASSETS.includes(a.asset)||a.instrument!==instrument(p,a.asset)||a.quote_currency!=='USDT'||
 a.selection_provenance.selected_provider!==p||a.provider_provenance?.same_exchange_across_timeframes!==true||a.frames.length!==3)
 return finish('FAIL','ANALYSIS_IDENTITY_MISMATCH');
 if(inputs.some(x=>x.provider!==p||x.asset!==a.asset||!frames.includes(x.tf)))return finish('FAIL','FOREIGN_INPUT');
 const fingerprints:{tf:Tf;dataset_fingerprint:string}[]=[];
 const snapshots=new Set<string>();
 for(const tf of frames){
  const fs=a.frames.filter(f=>f.tf===tf),f=fs[0],pr=f?.provenance;
  if(fs.length!==1||!f||f.status!=='PASS'||!pr?.dataset_fingerprint||!f.indicators||!('first_open' in f)||
   pr.serialization_version!==DATASET_SERIALIZATION_VERSION||pr.indicator_engine_version!==INDICATOR_VERSION||
   pr.indicator_config_version!==INDICATOR_CONFIG.version||pr.market_source.provider!==p||pr.market_source.instrument!==a.instrument||
   pr.market_source.base_currency!==a.asset||pr.market_source.quote_currency!=='USDT'||pr.market_source.market_type!=='SPOT'||pr.market_source.timeframe!==tf){
   rows.push(result(tf,'FAIL','INVALID_ANALYSIS_PROVENANCE'));continue;
  }
  const matches=inputs.filter(x=>x.tf===tf);
  if(matches.length!==1){rows.push(result(tf,matches.length?'FAIL':'NOT_VERIFIED',matches.length?'AMBIGUOUS_INPUT':'MISSING_ORIGINAL_INPUT'));continue}
  const x=matches[0],snap=utc(x.snapshotAt),step=TF[tf][0],bars=x.bars.map(b=>({...b}));
  snapshots.add(x.snapshotAt);
  if(!Number.isFinite(snap)||x.snapshotAt!==pr.temporal.exchange_snapshot_at||bars.length<MIN||bars.length!==f.closed_bars||
   bars[0]?.t!==utc(f.first_open??'')||bars.at(-1)?.t!==utc(f.last_close??'')-step||
   bars.some((b,i)=>b.closed!==true||(i>0&&b.t-bars[i-1].t!==step))||quality(bars,tf,snap).status!=='PASS'){
   rows.push(result(tf,'FAIL','INVALID_ORIGINAL_WINDOW'));continue;
  }
  try{
   const hash=await datasetFingerprint(p,a.asset,tf,bars);
   const computed=indicatorsFromBars(bars),expected=f.indicators;
   if(hash!==pr.dataset_fingerprint||Object.keys(computed).length!==Object.keys(expected).length||
    !Object.entries(computed).every(([k,v])=>Number.isFinite(v)&&v===(expected as Record<string,number>)[k])){
    rows.push(result(tf,'FAIL','FINGERPRINT_OR_INDICATOR_MISMATCH',bars.length));continue;
   }
   fingerprints.push({tf,dataset_fingerprint:hash});
   verified.set(tf,x);rows.push(result(tf,'PASS','ORIGINAL_INPUT_AND_INDICATORS_REPRODUCED',bars.length));
  }catch{rows.push(result(tf,'FAIL','INVALID_ORIGINAL_DATASET'))}
 }
 const state=aggregate(rows);
 if(state!=='PASS')return finish(state,'ORIGINAL_INPUT_VERIFICATION_INCOMPLETE');
 if(snapshots.size!==1||await deterministicAnalysisId(p,a.asset,fingerprints)!==a.analysis_id){
  verified.clear();return finish('FAIL','ANALYSIS_ID_OR_SNAPSHOT_MISMATCH');
 }
 return finish('PASS','ALL_THREE_INPUT_WINDOWS_REPRODUCED');
}

export async function assessVisualization(a:Analysis,inputs:readonly ValidatedInput[],before:Workspace,after:Workspace,evidence:readonly Evidence[],verifiedAt:string){
 const v=await verifyAnalysisInputs(a,inputs);
 const ds:DisplayFrame[]=[display('1W','NOT_DISPLAYED','FREE_TWO_PANE_PROFILE')];
 const configurationErrors:string[]=[];
 const expectedVenue=a.exchange==='bybit'?'BYBIT_SPOT':a.exchange==='okx'?'OKEX':null;
 const sameWorkspace=!!before.workspaceId&&before.workspaceId===after.workspaceId&&Number.isSafeInteger(before.version)&&before.version===after.version&&JSON.stringify(before.panes)===JSON.stringify(after.panes);
 if(!sameWorkspace)configurationErrors.push('WORKSPACE_CHANGED_OR_UNBOUND');
 if(before.panes.length!==2||new Set(before.panes.map(p=>p.chartIndex)).size!==2||before.panes.some(p=>!Number.isSafeInteger(p.chartIndex)||p.chartIndex<0))configurationErrors.push('WRONG_TWO_PANE_PROFILE');
 for(const tf of displayFrames){
  const ps=before.panes.filter(p=>p.interval===intervals[tf]);
  if(ps.length!==1||!expectedVenue||ps[0].exchange!==expectedVenue||ps[0].symbol!==a.instrument)configurationErrors.push(tf+':MARKET_OR_TIMEFRAME_MISMATCH');
 }
 const configuration=configurationErrors.length?'FAIL':'MATCH';
 const verifyTime=utc(verifiedAt);
 for(const tf of displayFrames){
  if(configuration==='FAIL'){ds.push(display(tf,'FAIL','WORKSPACE_CONFIGURATION_MISMATCH'));continue}
  if(v.status!=='PASS'){ds.push(display(tf,'NOT_VERIFIED','ANALYSIS_INPUTS_NOT_REPRODUCED'));continue}
  const pane=before.panes.find(p=>p.interval===intervals[tf])!,x=v.verified.get(tf)!,bars=x.bars,total=bars.length;
  const es=evidence.filter(e=>e.chartIndex===pane.chartIndex);
  if(es.length!==1){ds.push(display(tf,es.length?'FAIL':'NOT_VERIFIED',es.length?'AMBIGUOUS_CHART_EVIDENCE':'NO_LIVE_CHART_EVIDENCE',0,total));continue}
  const e=es[0],snap=utc(x.snapshotAt),captured=utc(e.capturedAt),step=TF[tf][0];
  if(e.workspaceId!==before.workspaceId||e.workspaceVersion!==before.version||e.exchange!==pane.exchange||e.symbol!==pane.symbol||e.interval!==pane.interval||
   e.source!=='LIVE_CHART_READ'||e.replay!==false||!Array.isArray(e.transformations)||e.transformations.length!==0){
   ds.push(display(tf,'FAIL','CHART_IDENTITY_OR_SOURCE_MISMATCH',0,total));continue;
  }
  if(e.volumeUnit!=='BASE'){ds.push(display(tf,'NOT_VERIFIED','VOLUME_UNIT_UNVERIFIED',0,total));continue}
  if(![snap,captured,verifyTime].every(Number.isFinite)||captured<snap||verifyTime<captured||frames.some(f=>boundary(f,snap)!==boundary(f,captured)||boundary(f,snap)!==boundary(f,verifyTime))){
   ds.push(display(tf,'FAIL','SNAPSHOT_BOUNDARY_MISMATCH',0,total));continue;
  }
  const map=new Map(bars.map(b=>[b.t,b])),overlap:number[]=[];
  let prev=-Infinity,invalid=false,mismatch=false;
  for(const row of e.candles){
   if(!Array.isArray(row)||row.length!==6||!row.every(Number.isFinite)){invalid=true;break}
   const [t,o,h,l,c,vol]=row;
   if(!Number.isSafeInteger(t)||t<0||t!==boundary(tf,t)||t<=prev||t>boundary(tf,captured)||Math.min(o,h,l,c)<=0||vol<0||h<Math.max(o,l,c)||l>Math.min(o,c)){invalid=true;break}
   prev=t;
   if(t+step>snap||t<bars[0].t)continue;
   const b=map.get(t);
   if(!b||b.o!==o||b.h!==h||b.l!==l||b.c!==c||b.v!==vol){mismatch=true;break}
   overlap.push(t);
  }
  if(invalid||mismatch||overlap.some((t,i)=>i>0&&t-overlap[i-1]!==step)){ds.push(display(tf,'FAIL',mismatch?'OHLCV_MISMATCH':'INVALID_OR_GAPPED_CHART_DATA',0,total));continue}
  if(!overlap.length||overlap.at(-1)!==bars.at(-1)?.t){ds.push(display(tf,'NOT_VERIFIED','LATEST_CLOSED_SUFFIX_UNAVAILABLE',0,total));continue}
  ds.push(display(tf,overlap.length===total?'EXACT_WINDOW_MATCH':'SAMPLE_MATCH_ONLY','CONTIGUOUS_LATEST_CLOSED_SUFFIX',overlap.length,total,overlap[0],overlap.at(-1)!));
 }
 const displayed=ds.filter(d=>d.tf!=='1W');
 const visualizationStatus=displayed.some(d=>d.status==='FAIL')?'FAIL':displayed.every(d=>d.status==='EXACT_WINDOW_MATCH')?'DISPLAYED_WINDOWS_MATCH':displayed.every(d=>d.status==='EXACT_WINDOW_MATCH'||d.status==='SAMPLE_MATCH_ONLY')?'SAMPLE_MATCH_ONLY':'NOT_VERIFIED';
 return {contract_version:'ta-visualization-layer-v1',profile:'FREE_TWO_PANE_1D_4H',analysis_id:a.analysis_id,
  analysis_integrity:{status:v.status,reason:v.reason,frames:v.frames,source_quality:a.quality_status,canonical_market_state:a.market_state,provisional_market_state:a.provisional_market_state},
  visualization:{status:visualizationStatus,configuration_status:configuration,configuration_errors:configurationErrors,workspace_id:before.workspaceId,workspace_version:before.version,frames:ds,indicator_display_parity:'NOT_VERIFIED'},
  full_mtf_chart_parity:'NOT_VERIFIED',chart_annotations_allowed:false,production_activation:false,auto_trade:false,portfolio_mutation:false};
}
