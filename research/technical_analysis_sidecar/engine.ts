export const TF={'1W':[604800000,345600000,'W','1Wutc'],'1D':[86400000,0,'D','1Dutc'],'4H':[14400000,0,'240','4H']} as const;
export type Tf=keyof typeof TF; export type Provider='bybit'|'okx';
export const ASSETS=['BTC','ETH','XRP','SOL','DOGE','HBAR'] as const;
export type Asset=typeof ASSETS[number]; export type Bar={t:number;o:number;h:number;l:number;c:number;v:number;closed:boolean};
export const TARGET=600, MIN=200;
export const iso=(t:number)=>new Date(t).toISOString();
export function fail(s:string):never{throw new Error(s)}
export const instrument=(p:Provider,a:Asset)=>p==='bybit'?a+'USDT':a+'-USDT';
export function boundary(tf:Tf,t:number){const [s,a]=TF[tf];return Math.floor((t-a)/s)*s+a}
export function parseClock(p:Provider,x:any,before:number,after:number){
 if(p==='bybit'?x?.retCode!==0:x?.code!=='0')fail('CLOCK_API_ERROR');
 const raw=p==='bybit'?x?.result?.timeNano:x?.data?.[0]?.ts;
 if(typeof raw!=='string'||!/^\d+$/.test(raw))fail('BAD_CLOCK');
 const t=p==='bybit'?Number(BigInt(raw)/1000000n):Number(raw);
 if(!Number.isSafeInteger(t)||after<before||after-before>10000||Math.abs(t-(before+after)/2)>30000)fail('CLOCK_SKEW_OR_LATENCY');return t;
}
export function validateInstrument(p:Provider,a:Asset,x:any){
 if(p==='bybit'?x?.retCode!==0:x?.code!=='0')fail('INSTRUMENT_API_ERROR');const rows=p==='bybit'?x?.result?.list:x?.data;
 if(!Array.isArray(rows)||rows.length!==1)fail('WRONG_MARKET_IDENTITY');const r=rows[0];
 if(p==='bybit'?(x.result.category!=='spot'||r.symbol!==instrument(p,a)||r.baseCoin!==a||r.quoteCoin!=='USDT'||r.status!=='Trading'):(r.instType!=='SPOT'||r.instId!==instrument(p,a)||r.baseCcy!==a||r.quoteCcy!=='USDT'||r.state!=='live'))fail('WRONG_MARKET_IDENTITY');
}
function number(s:unknown){if(typeof s!=='string'||!/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s))fail('BAD_NUMBER');const n=Number(s);if(!Number.isFinite(n))fail('BAD_NUMBER');return n}
export function parsePage(p:Provider,a:Asset,tf:Tf,x:any,asof:number,limit:number,cursor?:number):Bar[]{
 if(p==='bybit'?x?.retCode!==0:x?.code!=='0')fail('EXCHANGE_API_ERROR');
 if(p==='bybit'&&(x?.result?.category!=='spot'||x?.result?.symbol!==instrument(p,a)))fail('WRONG_MARKET_IDENTITY');
 const rows=p==='bybit'?x?.result?.list:x?.data;if(!Array.isArray(rows)||rows.length>limit)fail('BAD_ROWS');
 const [step,anchor]=TF[tf],b=boundary(tf,asof);let prev=Infinity;
 return rows.map((r:any)=>{
 if(!Array.isArray(r)||r.length!==(p==='bybit'?7:9)||typeof r[0]!=='string'||!/^\d+$/.test(r[0]))fail('BAD_ROW');
 const t=Number(r[0]),[o,h,l,c,v]=r.slice(1,6).map(number);r.slice(6,p==='bybit'?7:8).forEach(number);
 if(!Number.isSafeInteger(t)||t<0||(t-anchor)%step!==0||t>b)fail('TIMEFRAME_ALIGNMENT_OR_FUTURE');
 if(t>=prev)fail(t===prev?'DUPLICATE_TIMESTAMP':'PAGE_ORDER');prev=t;if(cursor!==undefined&&t>=cursor)fail('CURSOR_NOT_EXCLUSIVE');
 if(Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,c))fail('BAD_OHLCV');
 if(p==='okx'&&(!['0','1'].includes(r[8])||(r[8]==='1')!==(t+step<=asof)))fail('BAD_CANDLE_CONFIRMATION');
 return {t,o,h,l,c,v,closed:t+step<=asof};});
}
export function quality(bars:Bar[],tf:Tf,asof:number){const [s]=TF[tf],reasons:string[]=[];const last=bars.at(-1);
 if(!last||last.t!==boundary(tf,asof)-s)reasons.push('STALE_OR_MISSING_LATEST');
 if(bars.some((x,i)=>!x.closed||x.t+s>asof||(i>0&&x.t-bars[i-1].t!==s)))reasons.push('GAP_DUPLICATE_OR_UNCLOSED');
 if(bars.length<MIN)reasons.push('MINIMUM_HISTORY_INSUFFICIENT');
 return {status:reasons.length?'DATA_INCOMPLETE':'PASS',reasons,closed_bars:bars.length,first_open:bars.length?iso(bars[0].t):null,last_close:last?iso(last.t+s):null,target_600_met:bars.length>=TARGET,warmup_status:bars.length<MIN?'INSUFFICIENT':bars.length<TARGET?'LIMITED':'TARGET_MET',ema200_seed_weight:bars.length>=MIN?Math.pow(199/201,bars.length-MIN):null};}
export function emaSeries(v:number[],n:number){if(!Number.isInteger(n)||n<1||v.length<n||!v.every(Number.isFinite))fail('INVALID_EMA_INPUT');let y=v.slice(0,n).reduce((a,b)=>a+b,0)/n;const out=[y],a=2/(n+1);for(const x of v.slice(n)){y+=(x-y)*a;out.push(y)}return out}
export function rsi(v:number[],n=14){if(!Number.isInteger(n)||n<1||v.length<=n||!v.every(Number.isFinite))fail('INVALID_RSI_INPUT');let g=0,l=0;for(let i=1;i<=n;i++){const d=v[i]-v[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}g/=n;l/=n;for(let i=n+1;i<v.length;i++){const d=v[i]-v[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n}return g===0&&l===0?50:l===0?100:g===0?0:100-100/(1+g/l)}
export function indicators(v:number[]){if(v.length<MIN||v.some(x=>!Number.isFinite(x)||x<=0))fail('INVALID_INDICATOR_INPUT');const fast=emaSeries(v,12),slow=emaSeries(v,26),line=slow.map((x,i)=>fast[i+14]-x),signal=emaSeries(line,9).at(-1)!,macd=line.at(-1)!;const out={close:v.at(-1)!,ema20:emaSeries(v,20).at(-1)!,ema50:emaSeries(v,50).at(-1)!,ema200:emaSeries(v,200).at(-1)!,rsi14:rsi(v),macd,macd_signal:signal,macd_histogram:macd-signal};if(!Object.values(out).every(Number.isFinite))fail('NONFINITE_INDICATOR');return out}
// Phase 5.7.4: Wilder ATR, in quote-currency units, on ascending closed bars.
export const INDICATOR_VERSION='sma-seeded-ema-wilder-rsi-macd-atr-0.2';
export function atr(bars:readonly Bar[],n=14):number{
 if(!Number.isInteger(n)||n<1||bars.length<n)fail('INVALID_ATR_INPUT');
 let previousClose:number|undefined,previousTime:number|undefined,seed=0,value=0;
 for(let i=0;i<bars.length;i++){
  const {t,o,h,l,c,v,closed}=bars[i];
  if(!closed||!Number.isSafeInteger(t)||t<0||(previousTime!==undefined&&t<=previousTime)||![o,h,l,c,v].every(Number.isFinite)||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,c))fail('INVALID_ATR_INPUT');
  const tr=previousClose===undefined?h-l:Math.max(h-l,Math.abs(h-previousClose),Math.abs(l-previousClose));
  if(!Number.isFinite(tr))fail('NONFINITE_ATR');
  if(i<n){seed+=tr;if(i===n-1)value=seed/n;}
  else value=(value*(n-1)+tr)/n;
  previousClose=c;previousTime=t;
 }
 if(!Number.isFinite(value)||value<0)fail('NONFINITE_ATR');
 return value;
}
export function indicatorsFromBars(bars:Bar[]){
 const base=indicators(bars.map(b=>b.c));
 return {...base,atr14:atr(bars)};
}
export type Indicators=ReturnType<typeof indicators>;
// Newly authored descriptive draft; NOT original MTF v0.2.
export function provisional(m:Record<Tf,Indicators>){const a=Object.values(m);if(a.every(x=>x.close>x.ema200&&x.ema20>x.ema50&&x.ema50>x.ema200&&x.rsi14>=50&&x.macd_histogram>=0))return 'BULLISH';if(a.every(x=>x.close<x.ema200&&x.ema20<x.ema50&&x.ema50<x.ema200&&x.rsi14<=50&&x.macd_histogram<=0))return 'BEARISH';if(m['1W'].close<m['1W'].ema200&&[m['1D'],m['4H']].every(x=>x.close>x.ema20&&x.rsi14>50&&x.macd_histogram>0))return 'RECOVERY';return 'NEUTRAL'}
