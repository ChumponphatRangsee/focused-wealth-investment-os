import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const dirname='e8_5_prod/';
const R='research/technical_analysis_sidecar/';
const read=async path=>readFile(new URL('../../../'+path,import.meta.url),'utf8');
const newFile=async name=>readFile(new URL('./'+dirname+name,import.meta.url),'utf8');
const oldFile=async name=>read(R+'runtime_candidate/sidecar_v6/'+name);
const gitBlob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0'+s,'utf8').digest('hex');
const originalNames=['engine.ts','mtf_classifier.ts','integrity_diagnostic.ts','visualization_layer.ts',
  'numerical_reference.ts','deno.json','openmarket_consistency.ts'];
const candidateOriginalIndex="084da8e77111813f4298490cf6f3ef765c7c9fd5";
const candidateOriginalSidecar="4280cff804293ec77299bf209107bbcf172e53f0";
test('new intended entrypoint is exactly original protected v6 + explicit manual flag',async()=>{
 const a=await oldFile('index.ts'),b=await newFile('index.ts');
 assert.equal(gitBlob(a),candidateOriginalIndex);
 assert.equal(b,a.replace('runIntegrityDiagnostic));','runIntegrityDiagnostic,true));'));
 assert.equal(b.split('runIntegrityDiagnostic,true)).').length,1);
 assert.ok(b.includes("Deno.env.get('FWIOS_TA_PROBE_TOKEN')"));
 assert.ok(b.includes("Deno.serve((req:Request)=>handler("));
});
test('sidecar differs only by deployable relative import',async()=>{
 const old=await oldFile('sidecar.ts'),now=await newFile('sidecar.ts');
 assert.equal(gitBlob(old),candidateOriginalSidecar);
 assert.equal(now,old.replace("from '../../context/v6_bridge.mjs';","from './v6_bridge.mjs';"));
 assert.ok(now.includes('manualContextEnabled:boolean=false'));
 assert.ok(now.includes('if(manualContextEnabled!==true)'));
});
test('seven other runtime source files are pinned 1:1',async()=>{
 for(const n of originalNames)assert.equal(await newFile(n),await oldFile(n),n);
});
test('E8.1 pure bridge matches pinned GitHub main byte-for-byte',async()=>{
 const a=await read(R+'context/v6_bridge.mjs'),b=await newFile('v6_bridge.mjs');
 assert.equal(gitBlob(a),'783903f99c66d0d55f6ba4232836e316efaa31d3');
 assert.equal(a,b);
});
test('no secrets, hook activation only after existing probe authorization',async()=>{
 const s=await newFile('sidecar.ts'),i=await newFile('index.ts');
 assert.ok(s.indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)")<
   s.indexOf("Object.hasOwn(body,'manual_context')"));
 assert.ok(s.includes("body.manual_context!=='volume_atr'"));
 assert.ok(s.includes("body.assets[0]!=='BTC'"));
 assert.ok(i.includes('true));'));
 assert.ok(!i.includes('sb_secret_')&&!i.includes('service_role')&&!i.includes('JWT_SECRET'));
 assert.ok(!s.includes('Deno.env.get(\'SUPABASE_SERVICE_ROLE_KEY\')'));
});
test('no implementation of chart mutation or broker trading in release bundle',async()=>{
 const b=await newFile('v6_bridge.mjs'),s=await newFile('sidecar.ts');
 for(const k of ['auto_trade:false','portfolio_mutation:false','chart_annotations_allowed:false','production_activation:false'])
   assert.ok(s.includes(k)||b.includes(k),k);
 assert.equal(s.includes("supabase.from("),false);
 assert.equal(s.includes("chart_drawing_add"),false);
});
test('all relative imports are inside deployable root',async()=>{
 for(const n of ['index.ts','sidecar.ts','engine.ts','mtf_classifier.ts','integrity_diagnostic.ts',
  'visualization_layer.ts','numerical_reference.ts','openmarket_consistency.ts']){
 const v=await newFile(n);
 for(const m of v.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)){
  const src=m[1];
  if(src.startsWith('.'))assert.ok(src.startsWith('./')&&!src.includes('..'),n+':'+src);
 }
 }
});
test('the unchanged E8.2 offline request-handler tests are carried intact',async()=>{
 assert.equal(await newFile('manual_context_test.ts'),await oldFile('manual_context_test.ts'));
});
