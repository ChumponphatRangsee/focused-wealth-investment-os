import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtures} from './plan_test.mjs';
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
const token='E819_LOCAL_TEST_ONLY_TOKEN_'.repeat(2);
function fake(options={}){
  const f=fixtures();
  const observed={names:[],requests:0,adds:0};
  const requestFetch=async (url,opt)=>{
    observed.requests++;
    assert.equal(url,'https://mcp.openmarket.xyz/');
    assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');
    assert.equal(opt.headers.get('authorization'),'Bearer '+token);
    const p=JSON.parse(opt.body);observed.names.push(p.method);
    if(p.method==='notifications/initialized')return new Response(null,{status:204});
    let result;
    if(p.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{}};
    else if(p.method==='tools/list')result={tools:[
      {name:'chart_show'},{name:'chart_drawing_list'},
      ...(options.advertiseTrade?[{name:'broker_order_create'}]:[]),
      {name:'chart_drawing_add'}
    ]};
    else if(p.method==='tools/call'){
      if(p.params.name==='chart_show')result={content:[
        {type:'text',text:JSON.stringify(f.workspace)}
      ]};
      else if(p.params.name==='chart_drawing_list')result={
        structuredContent:{data:f.drawingList}
      };
      else {observed.adds++;throw Error('forbidden')}
    }
    return new Response(JSON.stringify({jsonrpc:'2.0',id:p.id,result}),{
      status:200,headers:{'content-type':'application/json'}
    });
  };
  return {f,observed,requestFetch};
}
test('E8.19 Cloud MCP reads the saved chart without a browser tab or edit',async()=>{
 const a=fake();
 const client=createCloudChartReadOnly({token,requestFetch:a.requestFetch});
 const [w,m]=await Promise.all([client.show('Bff6ymmQ'),client.list('Bff6ymmQ')]);
 assert.equal(w.version,a.f.workspace.version);
 assert.equal(m.marks.length,a.f.drawingList.marks.length);
 assert.equal(a.observed.names.filter(x=>x==='initialize').length,1);
 assert.equal(a.observed.names.filter(x=>x==='tools/list').length,1);
 assert.deepEqual(a.observed.names.filter(x=>x==='tools/call').length,2);
 assert.equal(a.observed.adds,0);
});
test('E8.19 refuses to initialize if provider exposes broker/trading tools',async()=>{
 const a=fake({advertiseTrade:true});
 const client=createCloudChartReadOnly({token,requestFetch:a.requestFetch});
 await assert.rejects(()=>client.show('Bff6ymmQ'),/BROKER_OR_TRADE_TOOL_VISIBLE/);
 assert.equal(a.observed.names.includes('tools/call'),false);
});
test('E8.19 wrong workspace never sends a request',async()=>{
 const a=fake();
 const client=createCloudChartReadOnly({token,requestFetch:a.requestFetch});
 await assert.rejects(()=>client.show('someone-else'),/WRONG_WORKSPACE/);
 assert.equal(a.observed.requests,0);
});
test('E8.19 missing Cloud credential refuses to initialize',()=>{
 assert.throws(()=>createCloudChartReadOnly({token:'',requestFetch:async()=>{}}),
  /SERVER_OPENMARKET_TOKEN_UNAVAILABLE/);
});
test('E8.19 incomplete tool list blocks before chart reads',async()=>{
 const a=fake();
 const f=async(url,opt)=>{
   const p=JSON.parse(opt.body);
   if(p.method==='tools/list')return new Response(JSON.stringify({
     jsonrpc:'2.0',id:p.id,result:{tools:[{name:'chart_show'}]}}),{
     status:200,headers:{'content-type':'application/json'}});
   return a.requestFetch(url,opt);
 };
 const c=createCloudChartReadOnly({token,requestFetch:f});
 await assert.rejects(()=>c.list('Bff6ymmQ'),/MCP_READ_TOOLS_NOT_ADVERTISED/);
 assert.equal(a.observed.names.includes('tools/call'),false);
});
test('E8.19 read-only RPC cannot be substituted with an unauthorized tool',async()=>{
 const a=fake();
 const c=createCloudChartReadOnly({token,requestFetch:a.requestFetch});
 assert.equal('add' in c,false);
 assert.equal('remove' in c,false);
 assert.equal('update' in c,false);
});
