import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const here=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const old=name=>readFile(new URL('../e8_5_prod/'+name,import.meta.url),'utf8');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0'+s,'utf8').digest('hex');
const originals=['engine.ts','mtf_classifier.ts','integrity_diagnostic.ts','visualization_layer.ts',
 'numerical_reference.ts','deno.json','openmarket_consistency.ts','v6_bridge.mjs','v6_bridge.d.mts',
 'manual_context_test.ts'];
function replacement(s,a,b){assert.equal(s.split(a).length,2,'expected one exact marker');return s.replace(a,b);}
test('10 original pinned v7 helper and regression sources are byte-identical',async()=>{
 for(const n of originals)assert.equal(await here(n),await old(n),n);
});
test('new candidate entrypoint explicitly leaves E8.6 preview disabled',async()=>{
 const previous=await old('index.ts'),candidate=await here('index.ts');
 assert.equal(blob(previous),'5c614ab9efbdf2d8100d2ed76c0b39515fcce7b3');
 assert.equal(candidate,replacement(previous,'runIntegrityDiagnostic,true));','runIntegrityDiagnostic,true,false));'));
 assert.ok(candidate.includes("Deno.env.get('FWIOS_TA_PROBE_TOKEN')"));
});
test('candidate Sidecar differs from v7 only in optional opt-in route, preserving standard and ATR route',async()=>{
 const previous=await old('sidecar.ts');let expected=previous;
 assert.equal(blob(previous),'8909f67a019495b4ef64a2679b4413c42e692abe');
 const modifications=[
 ["import {summarizeValidatedSidecarV6} from './v6_bridge.mjs';",
  "import {summarizeValidatedSidecarV6} from './v6_bridge.mjs';\nimport {summarizeVerifiedStructure} from './structure_bridge.mjs';"],
 ["manualContextEnabled:boolean=false){",
  "manualContextEnabled:boolean=false,structurePreviewEnabled:boolean=false){"],
 ["body.manual_context!=='volume_atr'||",
  "!['volume_atr','volume_atr_structure'].includes(body.manual_context)||"],
 ["  if(manualContextEnabled!==true)return reply({error:'MANUAL_CONTEXT_NOT_RELEASED',...SAFETY},503);",
  "  if(manualContextEnabled!==true)return reply({error:'MANUAL_CONTEXT_NOT_RELEASED',...SAFETY},503);\n  if(body.manual_context==='volume_atr_structure'&&structurePreviewEnabled!==true)\n   return reply({error:'STRUCTURE_PREVIEW_NOT_RELEASED',...SAFETY},503);"],
 ["   const result=await summarizeValidatedSidecarV6({analysis,validatedInputs:observed});\n   return reply({...result,...SAFETY,mode:'MANUAL_READ_ONLY_CONTEXT_CANDIDATE'},",
  "   const result=await summarizeValidatedSidecarV6({analysis,validatedInputs:observed});\n   if(body.manual_context==='volume_atr_structure'){\n    const structure_preview=summarizeVerifiedStructure({analysis,validatedInputs:observed,validatedSummary:result});\n    return reply({...result,structure_preview,...SAFETY,mode:'MANUAL_READ_ONLY_STRUCTURE_CANDIDATE'},\n       result.status==='READY_FOR_MANUAL_READ_ONLY_REVIEW'&&structure_preview.status==='PREVIEW_READY'?200:422);\n   }\n   return reply({...result,...SAFETY,mode:'MANUAL_READ_ONLY_CONTEXT_CANDIDATE'},"
 ]
 ];
 for(const [a,b] of modifications)expected=replacement(expected,a,b);
 assert.equal(await here('sidecar.ts'),expected);
});
test('structure engine is exact immutable draft source, not invented provider-native runtime',async()=>{
 const s=await here('market_structure.mjs'),t=await here('market_structure_test.mjs');
 assert.equal(blob(s),'4a04ce7017b3f89e707f4ff28d6fe07e290b6e57');
 assert.equal(blob(t),'52846a5c748bebeb324c70359ae573a0407a5a10');
 assert.ok(s.includes("status:'PREVIEW_READY'"));
 assert.ok(s.includes('predictive_validity'));
});
test('runtime candidate is isolated read-only and contains no chart connector imports',async()=>{
 const sidecar=await here('sidecar.ts'),bridge=await here('structure_bridge.mjs');
 assert.ok(sidecar.indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)")<
           sidecar.indexOf("Object.hasOwn(body,'manual_context')"));
 assert.ok(sidecar.indexOf('if(manualContextEnabled!==true)')<
           sidecar.indexOf("const structure_preview=summarizeVerifiedStructure"));
 assert.ok(!sidecar.includes('chart_drawing_add')&&!sidecar.includes('supabase.from('));
 assert.ok(!bridge.includes('planDrawings(')&&!bridge.includes('fetch('));
 assert.ok(bridge.includes("status:'BLOCKED'"));
});
