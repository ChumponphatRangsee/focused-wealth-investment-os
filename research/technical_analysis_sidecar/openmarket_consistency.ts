// Manual read-only evidence comparison. No chart connector, credentials, network or writes.
import {TF,boundary,datasetFingerprint,DATASET_SERIALIZATION_VERSION,instrument,ASSETS} from './engine.ts';
import type {Asset,Provider,Tf,Bar} from './engine.ts';
import type {analyzeAsset} from './sidecar.ts';
type Analysis=Awaited<ReturnType<typeof analyzeAsset>>;
type Pane={chartIndex:number;exchange:string;symbol:string;interval:string};
type Workspace={workspaceId:string;version:number;panes:readonly Pane[]};
type ChartEvidence={workspaceId:string;workspaceVersion:number;chartIndex:number;exchange:string;symbol:string;interval:string;
 capturedAt:string;source:'LIVE_CHART_READ';replay:boolean;transformations:readonly unknown[];volumeUnit:'BASE'|'UNKNOWN';
 candles:readonly (readonly number[])[]};
const venues:Record<Provider,string>={bybit:'BYBIT_SPOT',okx:'OKEX'};
const intervals:Record<Tf,string>={'1W':'1w','1D':'1d','4H':'4h'};
const frames=Object.keys(TF) as Tf[];
const utc=(s:string)=>{const t=Date.parse(s);return Number.isFinite(t)&&new Date(t).toISOString()===s?t:NaN};
type FrameResult={tf:Tf;status:'PASS'|'FAIL'|'NOT_VERIFIED';reason:string;matched_bars:number;chart_fingerprint:string|null};
const result=(tf:Tf,status:FrameResult['status'],reason:string,matched_bars=0,chart_fingerprint:string|null=null):FrameResult=>({tf,status,reason,matched_bars,chart_fingerprint});
export async function verifyChartConsistency(a:Analysis,before:Workspace,after:Workspace,evidence:readonly ChartEvidence[],verifiedAt:string){
 const finish=(rows:FrameResult[],reason?:string)=>{
  const status=rows.some(r=>r.status==='FAIL')?'FAIL':rows.every(r=>r.status==='PASS')?'PASS':'NOT_VERIFIED';
  return {contract_version:'ta-openmarket-consistency-v1',workspace_id:before.workspaceId,workspace_version:before.version,
   analysis_id:a.analysis_id,status,chart_annotations_allowed:status==='PASS',reason:reason??null,frames:rows,
   scope:'EXACT_SELECTED_INPUT_WINDOW_ONLY',indicator_display_parity:'NOT_VERIFIED',production_activation:false};
 };
 const all=(status:FrameResult['status'],reason:string)=>finish(frames.map(tf=>result(tf,status,reason)),reason);
 if(a.quality_status!=='PASS'||!a.exchange||!a.analysis_id||!ASSETS.includes(a.asset as Asset)||a.instrument!==instrument(a.exchange,a.asset)||a.quote_currency!=='USDT')return all('NOT_VERIFIED','NO_VALID_SELECTED_ANALYSIS');
 if(!before.workspaceId||before.workspaceId!==after.workspaceId||!Number.isSafeInteger(before.version)||before.version!==after.version||
  JSON.stringify(before.panes)!==JSON.stringify(after.panes))return all('FAIL','WORKSPACE_CHANGED_OR_UNBOUND');
 const p=a.exchange,expectedVenue=venues[p],verifyTime=utc(verifiedAt);
 const out:FrameResult[]=[];
 for(const tf of frames){
  const ps=before.panes.filter(x=>x.interval===intervals[tf]);
  if(ps.length!==1){out.push(result(tf,'FAIL',ps.length?'AMBIGUOUS_TIMEFRAME':'MISSING_TIMEFRAME'));continue}
  const pane=ps[0];
  if(pane.exchange!==expectedVenue||pane.symbol!==a.instrument){out.push(result(tf,'FAIL','MARKET_IDENTITY_MISMATCH'));continue}
  const fs=a.frames.filter(f=>f.tf===tf),f=fs[0],pr=f?.provenance;
  if(fs.length!==1||!f||f.status!=='PASS'||!pr?.dataset_fingerprint||pr.serialization_version!==DATASET_SERIALIZATION_VERSION||
   pr.market_source.provider!==p||pr.market_source.instrument!==a.instrument||pr.market_source.market_type!=='SPOT'||pr.market_source.base_currency!==a.asset||pr.market_source.quote_currency!=='USDT'||pr.market_source.timeframe!==tf||
   !('first_open' in f)||!f.first_open||!f.last_close){out.push(result(tf,'NOT_VERIFIED','MISSING_VALID_ANALYSIS_PROVENANCE'));continue}
  const matches=evidence.filter(e=>e.chartIndex===pane.chartIndex);
  if(matches.length!==1){out.push(result(tf,'NOT_VERIFIED',matches.length?'AMBIGUOUS_CHART_EVIDENCE':'NO_LIVE_CHART_EVIDENCE'));continue}
  const e=matches[0];
  if(e.workspaceId!==before.workspaceId||e.workspaceVersion!==before.version||e.exchange!==pane.exchange||e.symbol!==pane.symbol||e.interval!==pane.interval){out.push(result(tf,'FAIL','CHART_EVIDENCE_IDENTITY_MISMATCH'));continue}
  if(e.source!=='LIVE_CHART_READ'||e.replay!==false||!Array.isArray(e.transformations)||e.transformations.length!==0){out.push(result(tf,'FAIL','REPLAY_TRANSFORM_OR_NON_CHART_SOURCE'));continue}
  if(e.volumeUnit!=='BASE'){out.push(result(tf,'NOT_VERIFIED','VOLUME_UNIT_UNVERIFIED'));continue}
  const snap=utc(pr.temporal.exchange_snapshot_at),captured=utc(e.capturedAt),first=utc(f.first_open),last=utc(f.last_close),step=TF[tf][0];
  if(![snap,captured,verifyTime,first,last].every(Number.isFinite)||captured<snap||verifyTime<captured||
    boundary(tf,snap)!==boundary(tf,captured)||boundary(tf,snap)!==boundary(tf,verifyTime)||last!==boundary(tf,snap)||
    (last-first)/step!==f.closed_bars){out.push(result(tf,'FAIL','SNAPSHOT_WINDOW_MISMATCH'));continue}
  const bars:Bar[]=[];let prev=-Infinity,invalid=false;
  for(const row of e.candles){
   if(!Array.isArray(row)||row.length!==6||!row.every(Number.isFinite)){invalid=true;break}
   const [t,o,h,l,c,v]=row;
   if(!Number.isSafeInteger(t)||t<0||t!==boundary(tf,t)||t<=prev||t>boundary(tf,captured)||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,c)){invalid=true;break}
   prev=t;
   if(t>=first&&t+step<=last)bars.push({t,o,h,l,c,v,closed:true});
  }
  if(invalid||bars.some((x,i)=>i>0&&x.t-bars[i-1].t!==step)){out.push(result(tf,'FAIL','INVALID_CHART_CANDLES'));continue}
  if(bars.length!==f.closed_bars||bars[0]?.t!==first||bars.at(-1)?.t!==last-step){out.push(result(tf,'NOT_VERIFIED','INCOMPLETE_EXACT_INPUT_WINDOW',bars.length));continue}
  const hash=await datasetFingerprint(p,a.asset,tf,bars);
  out.push(hash===pr.dataset_fingerprint?result(tf,'PASS','EXACT_FINGERPRINT_MATCH',bars.length,hash):result(tf,'FAIL','DATASET_FINGERPRINT_MISMATCH',bars.length,hash));
 }
 return finish(out);
}
