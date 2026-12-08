import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readBoundedMcpBody,discoverBoundedToolNames,
  MCP_DEFAULT_MAX_BYTES,MCP_TOOL_LIST_MAX_BYTES,MCP_TOOL_LIST_MAX_PAGES
} from './bounded_discovery.mjs';

const mk=(count)=>new Response('x'.repeat(count));
test('E8.15 tools/list response >160KB but <2MiB is readable under bounded tool cap',async()=>{
  const n=230000;
  assert.equal((await readBoundedMcpBody(mk(n),MCP_TOOL_LIST_MAX_BYTES)).length,n);
  await assert.rejects(readBoundedMcpBody(mk(n)),/MCP_RESPONSE_TOO_LARGE/);
});
test('E8.15 oversized declared content-length fails before reading',async()=>{
  const response = new Response('safe',{headers:{'content-length':String(MCP_TOOL_LIST_MAX_BYTES+1)}});
  await assert.rejects(readBoundedMcpBody(response,MCP_TOOL_LIST_MAX_BYTES),/MCP_RESPONSE_TOO_LARGE/);
});
test('E8.15 oversized chunked response without content-length fails closed',async()=>{
  const stream=new ReadableStream({start(controller){
    controller.enqueue(new Uint8Array(1100000));
    controller.enqueue(new Uint8Array(1100000));
    controller.close();
  }});
  await assert.rejects(readBoundedMcpBody(new Response(stream),MCP_TOOL_LIST_MAX_BYTES),
    /MCP_RESPONSE_TOO_LARGE/);
});
test('E8.15 segmented multibyte UTF8 is decoded correctly',async()=>{
  const bytes=new TextEncoder().encode('A💹B');
  const stream=new ReadableStream({start(controller){
    controller.enqueue(bytes.subarray(0,2));
    controller.enqueue(bytes.subarray(2,4));
    controller.enqueue(bytes.subarray(4));controller.close();
  }});
  assert.equal(await readBoundedMcpBody(new Response(stream)), 'A💹B');
});
test('E8.15 malformed or missing response rejected',async()=>{
  await assert.rejects(readBoundedMcpBody({headers:new Headers()}),/MCP_INVALID_ENVELOPE/);
  await assert.rejects(readBoundedMcpBody(mk(1),MCP_TOOL_LIST_MAX_BYTES+1),/MCP_INVALID_ENVELOPE/);
});
test('E8.15 MCP listing with one page is complete',async()=>{
 const res=await discoverBoundedToolNames(async c=>{assert.equal(c,undefined);return {tools:[{name:'chart_show'},{name:'chart_drawing_list'}]};});
 assert.deepEqual(res,{names:['chart_show','chart_drawing_list'],hasMore:false});
});
test('E8.15 MCP listing walks provider cursors without editing them',async()=>{
 const calls=[];
 const res=await discoverBoundedToolNames(async cursor=>{
  calls.push(cursor);
  if(cursor===undefined)return {tools:[{name:'chart_show'}],nextCursor:'opaque!1'};
  if(cursor==='opaque!1')return {tools:[{name:'chart_drawing_list'}]};
  throw Error('unexpected cursor');
 });
 assert.deepEqual(calls,[undefined,'opaque!1']);
 assert.deepEqual(res,{names:['chart_show','chart_drawing_list'],hasMore:false});
});
test('E8.15 MCP listing stops repeated cursor loops',async()=>{
 let requests=0;
 await assert.rejects(discoverBoundedToolNames(async()=>{requests++;return {tools:[{name:'chart_show'}],nextCursor:'loop'}}),/MCP_INVALID_TOOL_LIST/);
 assert.equal(requests,2);
});
test('E8.15 MCP listing never treats partial over-page-cap listing as complete',async()=>{
 let page=0;
 const res=await discoverBoundedToolNames(async()=>({tools:[{name:'tool_'+page}],nextCursor:'cursor_'+page++}));
 assert.equal(page,MCP_TOOL_LIST_MAX_PAGES);
 assert.equal(res.hasMore,true);
});
test('E8.15 MCP listing enforces unique names and max tool count across pages',async()=>{
 await assert.rejects(discoverBoundedToolNames(async()=>({tools:[{name:'chart_show'},{name:'chart_show'}]})),/MCP_INVALID_TOOL_LIST/);
 await assert.rejects(discoverBoundedToolNames(async cursor=>{
  if(cursor) return {tools:[{name:'tool_251'}]};
  return {tools:Array.from({length:250},(_,i)=>({name:'tool_'+i})),nextCursor:'next'};
 }),/MCP_INVALID_TOOL_LIST/);
});
test('E8.15 MCP listing rejects invalid shapes and long cursors',async()=>{
 await assert.rejects(discoverBoundedToolNames(async()=>({tools:null})),/MCP_INVALID_TOOL_LIST/);
 await assert.rejects(discoverBoundedToolNames(async()=>({tools:[{name:'chart_show'}],nextCursor:'x'.repeat(600)})),/MCP_INVALID_TOOL_LIST/);
 await assert.rejects(discoverBoundedToolNames(async()=>({tools:[{name:17}]})),/MCP_INVALID_TOOL_LIST/);
});
