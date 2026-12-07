// Independent calculation: explicit finite weighted sums, not the engine's recursive updates.
import type {Bar} from './engine.ts';
export const REFERENCE_VERSION='finite-weighted-sum-sma-v1';
export const ABS_TOLERANCE=1e-9;
function sum(xs:Iterable<number>){let s=0,c=0;for(const x of xs){const y=x-c,t=s+y;c=(t-s)-y;s=t}return s}
function smooth(values:number[],period:number,alpha:number,all=false){
 if(values.length<period)throw Error('REFERENCE_INSUFFICIENT');
 const seed=sum(values.slice(0,period))/period,beta=1-alpha;
 const powers=[1];for(let i=1;i<=values.length-period;i++)powers.push(powers[i-1]*beta);
 function at(end:number){const count=end-period+1;let s=seed*powers[count],correction=0;
  for(let j=0;j<count;j++){const y=alpha*powers[j]*values[end-j]-correction,t=s+y;correction=(t-s)-y;s=t}return s;
 }
 return all?Array.from({length:values.length-period+1},(_,i)=>at(i+period-1)):[at(values.length-1)];
}
export function independentIndicators(bars:readonly Readonly<Bar>[]){
 if(bars.length<200||bars.length>4000||bars.some(b=>!b.closed||![b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)||b.c<=0))throw Error('REFERENCE_INVALID_INPUT');
 const c=bars.map(b=>b.c),last=(xs:number[])=>xs[xs.length-1],ema=(n:number)=>last(smooth(c,n,2/(n+1)));
 const changes=c.slice(1).map((v,i)=>v-c[i]),gain=last(smooth(changes.map(v=>Math.max(0,v)),14,1/14)),loss=last(smooth(changes.map(v=>Math.max(0,-v)),14,1/14));
 const fast=smooth(c,12,2/13,true),slow=smooth(c,26,2/27,true),line=slow.map((v,i)=>fast[i+14]-v),macd=last(line),signal=last(smooth(line,9,2/10));
 const tr=bars.map((b,i)=>i?Math.max(b.h-b.l,Math.abs(b.h-bars[i-1].c),Math.abs(b.l-bars[i-1].c)):b.h-b.l);
 return {close:last(c),ema20:ema(20),ema50:ema(50),ema200:ema(200),rsi14:gain===0&&loss===0?50:loss===0?100:gain===0?0:100*gain/(gain+loss),macd,macd_signal:signal,macd_histogram:macd-signal,atr14:last(smooth(tr,14,1/14))};
}
export function compareNumerical(actual:Record<string,number>,expected:ReturnType<typeof independentIndicators>){
 const checks=Object.entries(expected).map(([indicator,reference])=>{const candidate=actual[indicator],delta=Math.abs(candidate-reference);return {indicator,candidate:Number.isFinite(candidate)?candidate:null,reference:Number.isFinite(reference)?reference:null,absolute_error:Number.isFinite(delta)?delta:null,status:Number.isFinite(delta)&&delta<=ABS_TOLERANCE?'PASS':'FAIL'}});
 return {status:Object.keys(actual).length===checks.length&&checks.every(c=>c.status==='PASS')?'PASS':'FAIL',checks};
}
