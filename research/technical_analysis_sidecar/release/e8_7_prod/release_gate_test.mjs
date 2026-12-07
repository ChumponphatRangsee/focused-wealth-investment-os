import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const here=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const prior=name=>readFile(new URL('../e8_6_candidate/'+name,import.meta.url),'utf8');
const names=['sidecar.ts','engine.ts','mtf_classifier.ts','integrity_diagnostic.ts','visualization_layer.ts',
 'numerical_reference.ts','deno.json','openmarket_consistency.ts','v6_bridge.mjs','v6_bridge.d.mts',
 'market_structure.mjs','structure_bridge.mjs','structure_bridge.d.mts','manual_context_test.ts',
 'structure_preview_test.ts','structure_bridge_test.mjs','market_structure_test.mjs'];
test('E8.7 exactly preserves 17 pinned E8.6 original source/tests',async()=>{
 for(const name of names)assert.equal(await here(name),await prior(name),name);
});
test('E8.7 only switches the explicit manual BOS/CHoCH preview flag ON',async()=>{
 const old=await prior('index.ts'),now=await here('index.ts');
 assert.equal(old.split('runIntegrityDiagnostic,true,false));').length,2);
 assert.equal(now,old.replace('runIntegrityDiagnostic,true,false));','runIntegrityDiagnostic,true,true));'));
 assert.ok(now.includes("Deno.env.get('FWIOS_TA_PROBE_TOKEN')"));
});
test('v8 does not write drawings or database and preserves prior probe gate',async()=>{
 const s=await here('sidecar.ts');
 assert.ok(s.indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)")<
  s.indexOf("Object.hasOwn(body,'manual_context')"));
 for(const n of ['chart_drawing_add','chart_drawing_update','chart_drawing_remove','supabase.from(','cron.schedule(','placeOrder','executeTrade'])assert.equal(s.includes(n),false,n);
 assert.ok(s.includes("if(body.manual_context==='volume_atr_structure')"));
 assert.ok(s.includes("const structure_preview=summarizeVerifiedStructure("));
});
