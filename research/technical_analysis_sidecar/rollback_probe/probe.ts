// Read-only public market probe; no trading, DB clients, cache, or writes.
export const TF = { '1W': [604800000,345600000,'W','1Wutc'], '1D': [86400000,0,'D','1Dutc'], '4H': [14400000,0,'240','4H'] } as const;
type Tf = keyof typeof TF;
type Provider = 'bybit' | 'okx';
const HOST = {bybit:'https://api.bybit.com',okx:'https://www.okx.com'};
const iso = (n:number) => new Date(n).toISOString();
function fail(s:string):never { throw new Error(s); }
export function parseClock(p:Provider, x:any, before:number, after:number) {
  if (p==='bybit' ? x?.retCode!==0 : x?.code!=='0') fail('EXCHANGE_CLOCK_API_ERROR');
  const raw=p==='bybit'?x?.result?.timeNano:x?.data?.[0]?.ts;
  if(typeof raw!=='string'||!/^\d+$/.test(raw)) fail('BAD_CLOCK');
  const stamp=p==='bybit'?Number(BigInt(raw)/1000000n):Number(raw);
  if(!Number.isSafeInteger(stamp)||after-before>10000||Math.abs(stamp-(before+after)/2)>30000) fail('CLOCK_SKEW_OR_LATENCY');
  return stamp;
}
export function inspect(p:Provider, tf:Tf, x:any, asof:number) {
  if(p==='bybit' ? x?.retCode!==0 : x?.code!=='0') fail('EXCHANGE_API_ERROR');
  if(p==='bybit' && (x?.result?.category!=='spot'||x?.result?.symbol!=='BTCUSDT')) fail('WRONG_MARKET_IDENTITY');
  const rows=p==='bybit'?x?.result?.list:x?.data;
  if(!Array.isArray(rows)||rows.length>1000) fail('BAD_ROWS');
  const [step,anchor]=TF[tf], boundary=Math.floor((asof-anchor)/step)*step+anchor;
  const closed:number[]=[]; const seen=new Set<number>();
  for(const r of rows){
    if(!Array.isArray(r)||r.length!==(p==='bybit'?7:9)||r.some((s:unknown)=>typeof s!=='string'||s.trim()==='')) fail('BAD_ROW');
    if(!/^\d+$/.test(r[0])) fail('BAD_TIMESTAMP');
    const [t,o,h,l,c,v]=r.slice(0,6).map(Number);
    if(!Number.isSafeInteger(t)||t<0||(t-anchor)%step!==0||t>boundary) fail('TIMEFRAME_ALIGNMENT_OR_FUTURE');
    if(seen.has(t)) fail('DUPLICATE_TIMESTAMP'); seen.add(t);
    if(![o,h,l,c,v].every(Number.isFinite)||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,c)) fail('BAD_OHLCV');
    if(p==='okx' && !['0','1'].includes(r[8])) fail('BAD_CONFIRM');
    if(t+step<=asof && (p==='bybit'||r[8]==='1')) closed.push(t);
  }
  closed.sort((a,b)=>a-b);
  const last=closed.at(-1), contiguous=closed.every((t,i)=>i===0||t-closed[i-1]===step);
  const fresh=last===boundary-step;
  const reasons=[]; if(!fresh) reasons.push('STALE_OR_MISSING_LATEST'); if(!contiguous) reasons.push('GAP'); if(closed.length<200) reasons.push('WARMUP_INSUFFICIENT');
  return {status:reasons.length?'DATA_INCOMPLETE':'PASS',reasons,rows_received:rows.length,closed_bars:closed.length,first_open:closed.length?iso(closed[0]):null,last_close:last===undefined?null:iso(last+step),minimum_200_met:closed.length>=200,target_600_met:closed.length>=600,contiguous,fresh};
}
async function request(p:Provider,path:string,params:Record<string,string>,f:typeof fetch){
  const u=new URL(path,HOST[p]); for(const [k,v] of Object.entries(params)) u.searchParams.set(k,v);
  const r=await f(u,{method:'GET',redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});
  if(!r.ok) fail('HTTP_'+r.status);
  const b=await r.text(); if(b.length>2_000_000) fail('PAYLOAD_TOO_LARGE');
  return {http_status:r.status,data:JSON.parse(b)};
}
export async function probe(p:Provider,f:typeof fetch=fetch,now:()=>number=Date.now){
  let clock:number;
  try{const before=now();const x=await request(p,p==='bybit'?'/v5/market/time':'/api/v5/public/time',{},f);clock=parseClock(p,x.data,before,now());}
  catch(e){return {provider:p,status:'DATA_INCOMPLETE',clock_error:e instanceof Error?e.message:'CLOCK_FAILED'};}
  const results=await Promise.all((Object.keys(TF) as Tf[]).map(async tf=>{
    const [, ,by,ok]=TF[tf];
    try{const x=await request(p,p==='bybit'?'/v5/market/kline':'/api/v5/market/history-candles',p==='bybit'?{category:'spot',symbol:'BTCUSDT',interval:by,limit:'1000'}:{instId:'BTC-USDT',bar:ok,limit:'300'},f);
      return {tf,http_status:x.http_status,...inspect(p,tf,x.data,clock)};}
    catch(e){return {tf,status:'DATA_INCOMPLETE',error:e instanceof Error?e.message:'REQUEST_FAILED'};}
  }));
  return {provider:p,exchange_asof:iso(clock),status:results.every(r=>r.status==='PASS')?'PASS':'DATA_INCOMPLETE',results};
}
export async function handler(req:Request,secret:string|undefined,f:typeof fetch=fetch){
  const headers={'content-type':'application/json','cache-control':'no-store'};
  const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
  if(!secret||secret.length<32) return reply({error:'PROBE_AUTH_NOT_CONFIGURED'},503);
  const supplied=req.headers.get('x-fwios-probe-token')||'';
  const enc=new TextEncoder();
  const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(secret)),crypto.subtle.digest('SHA-256',enc.encode(supplied))]);
  let diff=0; const aa=new Uint8Array(a),bb=new Uint8Array(b); for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];
  if(diff!==0)return reply({error:'UNAUTHORIZED'},401);
  if(req.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);
  const results=await Promise.all([probe('bybit',f),probe('okx',f)]);
  return reply({mode:'MANUAL_BTC_SPOT_CONNECTIVITY_PROBE',asset:'BTC',quote:'USDT',auto_trade:false,portfolio_mutation:false,production_activation:false,market_state:'DATA_INCOMPLETE',state_reason:'PROBE_ONLY_NO_MTF',results});
}
