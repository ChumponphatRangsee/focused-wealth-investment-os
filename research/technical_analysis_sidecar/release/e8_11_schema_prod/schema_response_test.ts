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
function truth(b:unknown,message='assertion failed'):asserts b{if(!b)throw Error(message)}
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
const run=async(body:unknown,m=mock(),enabled=false,token=SECRET,structureEnabled=false)=>{
 const res=await handler(req(body,token),SECRET,m.f,NOW,DELAY,undefined,enabled,structureEnabled);
 return {code:res.status,data:await res.json() as Record<string,any>,calls:m.calls};
};

// E8.6 HTTP boundary tests reuse the actual E8.5 injected provider fixture.
// Their 240 monotonic sample candles may lack swing events; the original
// pinned market_structure_test.mjs separately asserts BOS+CHoCH event semantics.

Deno.test('E8.11 Bybit structure branch reports deployed preview but V6 native unavailable',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr_structure'},mock(),true,SECRET,true);
 truth(v.code===200&&v.data.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW',JSON.stringify(v).slice(0,500));
 truth(v.data.structure_deployment==='MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE');
 truth(v.data.structure_native_engine_status==='UNAVAILABLE_V6_NATIVE_ENGINE');
 truth(v.data.structure_preview?.status==='PREVIEW_READY');
 truth(v.data.frames.every((x:any)=>x.structure.status==='UNAVAILABLE'));
 truth(v.data.auto_trade===false&&v.data.chart_annotations_allowed===false&&v.data.write_authorized===false);
});
Deno.test('E8.11 OKX fallback never reports Bybit preview ready',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr_structure'},mock(true),true,SECRET,true);
 truth(v.code===422&&v.data.structure_deployment==='MANUAL_READ_ONLY_PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE');
 truth(v.data.structure_native_engine_status==='UNAVAILABLE_V6_NATIVE_ENGINE');
 truth(v.data.structure_preview?.status==='BLOCKED'&&v.data.provider==='okx');
});
Deno.test('E8.11 original Volume ATR route retains legacy native-engine field unchanged',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr'},mock(),true,SECRET,true);
 truth(v.code===200&&v.data.structure_deployment==='BLOCKED_UNMERGED_ENGINE');
 truth(!Object.hasOwn(v.data,'structure_native_engine_status'));
 truth(!Object.hasOwn(v.data,'structure_preview'));
});
Deno.test('E8.11 standard Legacy endpoint unchanged',async()=>{
 const v=await run({assets:['BTC']},mock(),true,SECRET,true);
 truth(v.code===200&&v.data.mode==='MANUAL_TECHNICAL_ANALYSIS_DRAFT');
 truth(!Object.hasOwn(v.data,'structure_deployment'));
});
Deno.test('E8.11 wrong Probe Token fails before any provider request',async()=>{
 const v=await run({assets:['BTC'],manual_context:'volume_atr_structure'},mock(),true,'wrong-token',true);
 truth(v.code===401&&v.calls===0);
});
