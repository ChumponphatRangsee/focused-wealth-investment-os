// Fully offline Deno tests; the injected fake fetch never leaves this process.
// Tests only the staging candidate; JWT verification remains an external
// Supabase gateway control (verify_jwt=true) and is not simulated as passed.
import {handler} from './sidecar.ts';
const SECRET='fwios-e82-synthetic-local-test-secret-do-not-deploy';
const AT=Date.UTC(2026,11,7,5,27,0);
const NOW=()=>AT;
const DELAY=async (_ms:number)=>{};
type Frame='1W'|'1D'|'4H';
type Provider='bybit'|'okx';
const step:Record<Frame,number>={'1W':604800000,'1D':86400000,'4H':14400000};
const anchor:Record<Frame,number>={'1W':345600000,'1D':0,'4H':0};
const truth=(b:unknown,message='assertion failed'):asserts b=>{if(!b)throw Error(message)};
function build(tf:Frame,p:Provider){
 const dur=step[tf],offset=anchor[tf],end=Math.floor((AT-offset)/dur)*dur+offset;
 const bars=Array.from({length:240},(_,i)=>{
  const t=end-(240-i)*dur,c=100+i*.04,o=c,h=c+3,l=c-3,v=30+i*.25;
  if(p==='bybit')return [String(t),String(o),String(h),String(l),String(c),String(v),String(c*v)];
  return [String(t),String(o),String(h),String(l),String(c),String(v),'1','1','1'];
 });
 return bars.reverse();
}
function mock(fallback=false, failAll=false){
 let calls=0;
 const f:typeof fetch=async(input)=>{
  calls++;
  const url=new URL(input instanceof Request?input.url:String(input)),route=url.pathname;
  const bybit=url.host==='api.bybit.com',okx=url.host==='www.okx.com';
  const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
  if(failAll)return response({error:'TEST_PROVIDER_DOWN'},500);
  if(bybit){
   if(fallback)return response({retCode:10001,result:{}});
   if(route==='/v5/market/time')return response({retCode:0,result:{timeNano:(BigInt(AT)*1000000n).toString()}});
   if(route==='/v5/market/instruments-info')return response({retCode:0,result:{category:'spot',list:[{symbol:'BTCUSDT',baseCoin:'BTC',quoteCoin:'USDT',status:'Trading'}]}});
   if(route==='/v5/market/kline'){
    const code=url.searchParams.get('interval');
    const tf=code==='W'?'1W':code==='D'?'1D':code==='240'?'4H':null;
    if(tf===null)throw Error('unexpected timeframe');
    return response({retCode:0,result:{category:'spot',symbol:'BTCUSDT',
      list:url.searchParams.has('end')?[]:build(tf,'bybit')}});
   }
  }
  if(okx){
   if(route==='/api/v5/public/time')return response({code:'0',data:[{ts:String(AT)}]});
   if(route==='/api/v5/public/instruments')return response({code:'0',data:[{instType:'SPOT',instId:'BTC-USDT',baseCcy:'BTC',quoteCcy:'USDT',state:'live'}]});
   if(route==='/api/v5/market/history-candles'){
    const code=url.searchParams.get('bar');
    const tf=code==='1Wutc'?'1W':code==='1Dutc'?'1D':code==='4H'?'4H':null;
    if(tf===null)throw Error('unexpected timeframe');
    return response({code:'0',data:url.searchParams.has('after')?[]:build(tf,'okx')});
   }
  }
  throw Error('UNEXPECTED_NETWORK_URL:'+url.host+route);
 };
 return {f,get calls(){return calls}};
}
function req(body:unknown,token=SECRET,method='POST'){
 return new Request('https://example.invalid/functions/v1/technical-analysis-sidecar-v1',
  {method,headers:{'content-type':'application/json','x-fwios-probe-token':token},
   ...(method==='POST'?{body:JSON.stringify(body)}:{})});
}
const run=async(body:unknown,m=mock(),enabled=false,token=SECRET)=>{
 const res=await handler(req(body,token),SECRET,m.f,NOW,DELAY,undefined,enabled);
 return {code:res.status,data:await res.json() as Record<string,any>,calls:m.calls};
};
Deno.test('disabled by default: never sends provider request, even authenticated BTC manual mode',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'});
 truth(v.code===503&&v.data.error==='MANUAL_CONTEXT_NOT_RELEASED');truth(v.calls===0);
});
Deno.test('enabled, authenticated manual Bybit response verifies 3 frames but returns 4H/1D only',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'},mock(),true);
 truth(v.code===200&&v.data.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW',JSON.stringify(v).slice(0,1200));
 truth(v.data.provider==='bybit'&&v.data.frames?.length===2);
 truth(v.data.frames.every((x:any)=>['1D','4H'].includes(x.tf)&&x.closed_bars===240&&x.atr14>0&&x.volume_ratio>0));
 truth(v.data.frames.every((x:any)=>x.structure.status==='UNAVAILABLE'&&x.structure.bos===null&&x.structure.choch===null));
 truth(v.data.auto_trade===false&&v.data.portfolio_mutation===false&&v.data.chart_annotations_allowed===false&&v.data.production_activation===false);
 truth(v.data.write_authorized===false&&v.data.automatic_retry===false&&v.data.automatic_rollback===false);
 truth(v.data.backtest_status==='SKIPPED_BY_USER');
 truth(!JSON.stringify(v.data).includes('"bars"')&&!JSON.stringify(v.data).includes('timeNano'));
});
Deno.test('enabled authenticated manual response using fallback OKX never pretends Bybit/OpenMarket',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'},mock(true),true);
 truth(v.code===200&&v.data.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW',JSON.stringify(v).slice(0,950));
 truth(v.data.provider==='okx'&&v.data.frames.every((x:any)=>x.source_instrument==='BTC-USDT'));
});
Deno.test('wrong probe token blocks before any provider request',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'},mock(),true,'wrong-token');
 truth(v.code===401&&v.data.error==='UNAUTHORIZED'&&v.calls===0);
});
Deno.test('unconfigured secret fails closed before touching provider',async()=>{
 const m=mock(),r=await handler(req({assets:['BTC'],manual_context:'volume_atr'}),'short',m.f,NOW,DELAY,undefined,true);
 truth(r.status===503&&m.calls===0);
});
Deno.test('malformed manual request keys, extra assets, arbitrary data rejected pre-fetch',async()=>{
 for(const body of [
  {assets:['ETH'],manual_context:'volume_atr'},
  {assets:['BTC','ETH'],manual_context:'volume_atr'},
  {assets:['BTC'],manual_context:'structure'},
  {assets:['BTC'],manual_context:'volume_atr',raw_bars:[{v:1}]},
  {assets:[],manual_context:'volume_atr'},
  {assets:['BTC','BTC'],manual_context:'volume_atr'},
  {assets:'BTC',manual_context:'volume_atr'}
 ]){
  const v=await run(body,mock(),true);
  truth(v.code===400&&v.data.error==='INVALID_MANUAL_CONTEXT_REQUEST'&&v.calls===0);
 }
});
Deno.test('legacy standard body is unchanged; E8.2 observer not activated in default path',async()=>{
 const v=await run({assets:['BTC']});
 truth(v.code===200&&v.data.mode==='MANUAL_TECHNICAL_ANALYSIS_DRAFT',JSON.stringify(v).slice(0,1000));
 truth(Array.isArray(v.data.results)&&v.data.results.length===1&&v.data.results[0].asset==='BTC');
 truth(!Object.hasOwn(v.data,'frames')&&!Object.hasOwn(v.data,'manual_context'));
});
Deno.test('legacy diagnostic request retains its no-hook unavailable result',async()=>{
 const v=await run({assets:['BTC'],diagnostic:'integrity'});
 truth(v.code===503&&v.data.error==='DIAGNOSTIC_NOT_CONFIGURED'&&v.calls===0);
});
Deno.test('upstream failures never become a success or fallback-fabricated context',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'},mock(false,true),true);
 truth(v.code===422&&v.data.status==='BLOCKED'&&v.data.write_authorized===false);
});
Deno.test('other HTTP methods are rejected before network activity',async()=>{
 const m=mock();const r=await handler(req({},SECRET,'GET'),SECRET,m.f,NOW,DELAY,undefined,true);
 truth(r.status===405&&m.calls===0);
});
Deno.test('manual mode rejects non-BTC even if standard v6 accepts other assets',async()=>{
 const v=await run({assets:['SOL'],manual_context:'volume_atr'},mock(),true);
 truth(v.code===400&&v.calls===0);
});
Deno.test('matching 200-bar minimum is not bypassed by alternate request flags',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr',minimum:20},mock(),true);
 truth(v.code===400&&v.calls===0);
});
