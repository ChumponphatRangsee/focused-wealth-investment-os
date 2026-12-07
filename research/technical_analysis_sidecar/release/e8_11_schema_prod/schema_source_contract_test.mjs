import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const e8=name=>readFile(new URL('../e8_7_prod/'+name,import.meta.url),'utf8');
const e11=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const unchanged=['index.ts','engine.ts','mtf_classifier.ts','integrity_diagnostic.ts',
 'visualization_layer.ts','numerical_reference.ts','deno.json','openmarket_consistency.ts',
 'v6_bridge.mjs','v6_bridge.d.mts','market_structure.mjs','structure_bridge.mjs',
 'structure_bridge.d.mts','manual_context_test.ts','structure_preview_test.ts',
 'market_structure_test.mjs','structure_bridge_test.mjs'];
test('E8.11 exactly preserves all 17 v8 sources, declarations and test cases',async()=>{
 for(const name of unchanged)assert.equal(await e11(name),await e8(name),name);
});
test('E8.11 changes the original response only for the new structure-preview request',async()=>{
 const old=await e8('sidecar.ts'),now=await e11('sidecar.ts');
 const from=`    return reply({...result,structure_preview,...SAFETY,mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE'},
       result.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW'&&structure_preview.status==='PREVIEW_READY'?200:422);`;
 const to=`    const previewReady=result.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW'&&structure_preview.status==='PREVIEW_READY';
    return reply({...result,
       structure_deployment:previewReady?'MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE':'MANUAL_READ_ONLY_PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE',
       structure_native_engine_status:'UNAVAILABLE_V6_NATIVE_ENGINE',
       structure_preview,...SAFETY,mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE'},
       previewReady?200:422);`;
 assert.equal(old.split(from).length,2,'exactly one anchored v8 structure response');
 assert.equal(now,old.replace(from,to));
});
test('v8 JWT/probe gateway and safety/Legacy/Volume endpoints are unchanged',async()=>{
 const code=await e11('sidecar.ts'),index=await e11('index.ts');
 assert.ok(code.indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)")<
           code.indexOf("Object.hasOwn(body,'manual_context')"));
 assert.ok(index.includes("Deno.env.get('FWIOS_TA_PROBE_TOKEN')"));
 assert.ok(index.includes('runIntegrityDiagnostic,true,true));'));
 assert.ok(!code.includes('chart_drawing_add')&&!code.includes('supabase.from('));
 assert.ok(!code.includes('cron.schedule('));
 assert.ok(code.includes('auto_trade:false'));
 assert.ok(code.includes('chart_annotations_allowed:false'));
});
