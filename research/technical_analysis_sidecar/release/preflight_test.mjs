import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {assessReadOnlyRelease, PINNED_PRODUCTION_BASELINE, PREFLIGHT_VERSION} from './preflight.mjs';

const gitBlob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0'+s,'utf8').digest('hex');
const fromRepo=async name=>readFile(new URL('../runtime_candidate/sidecar_v6/'+name,import.meta.url),'utf8');
const liveNames=['index.ts','sidecar.ts','engine.ts','mtf_classifier.ts','integrity_diagnostic.ts',
  'visualization_layer.ts','numerical_reference.ts','deno.json'];
const required=[
 'FWIOS E8.2 manual read-only Sidecar v6 candidate tests',
 'FWIOS E8.1 Sidecar v6 bridge offline tests',
 'FWIOS E8.0 closed-candle context offline tests',
 'Price-only source contract (offline + typecheck)',
 'Capital Lineage Shadow (offline tests)',
 'SEC-first Research MVP (offline, no provider calls)'
];
const clone=structuredClone;
const header="import {summarizeValidatedSidecarV6} from '../../context/v6_bridge.mjs';\n";
const originalSignature="export async function handler(req:Request,secret:string|undefined,f:typeof fetch=fetch,now:()=>number=Date.now,delay:typeof sleep=sleep,diagnostic?:(f:typeof fetch,now:()=>number,delay:typeof sleep,asset:Asset)=>Promise<unknown>){";
const candidateSignature=originalSignature.replace('){',',manualContextEnabled:boolean=false){');
function restoreLiveSidecar(text){
 assert.equal(text.startsWith(header),true);
 let s=text.slice(header.length);
 assert.equal(s.split(candidateSignature).length,2,'single optional signature must exist');
 s=s.replace(candidateSignature,originalSignature);
 const start=s.indexOf('\n // E8.2 prospective manual-only diagnostics');
 const end=s.indexOf('\n if(!body||',start);
 assert.ok(start>0&&end>start,'manual branch bounded by unchanged legacy validation');
 s=s.slice(0,start)+s.slice(end+1);
 return s;
}
async function fixture(){
 const candidate=Object.fromEntries(await Promise.all(
    [...liveNames,'openmarket_consistency.ts'].map(async n=>[n,await fromRepo(n)])));
 const original=restoreLiveSidecar(candidate['sidecar.ts']);
 const live={
  slug:'technical-analysis-sidecar-v1',version:6,status:'ACTIVE',
  ezbr_sha256:PINNED_PRODUCTION_BASELINE.bundle_sha256,verify_jwt:true,
  files:liveNames.map(name=>({name,content:name==='sidecar.ts'?original:candidate[name]}))
 };
 const manifest={
  mainSha:PINNED_PRODUCTION_BASELINE.main_sha_at_e82,
  fileBlobs:Object.fromEntries(Object.entries(candidate).map(([n,c])=>[n,gitBlob(c)]))
 };
 manifest.fileBlobs.original_sidecar=gitBlob(original);
 return {project:{id:PINNED_PRODUCTION_BASELINE.project_id,status:'ACTIVE_HEALTHY'},
   live,candidate,candidateManifest:manifest,ci:{checks:required.map(name=>({name,status:'completed',conclusion:'success'}))},
   attestations:{authenticatedLiveSmoke:false,canonicalDependencyVerified:false,explicitReleaseAuthorization:false}};
}
test('pinned candidate bytes restore the original deployed Sidecar v6 blob exactly',async()=>{
 const e=await fixture();
 assert.equal(e.candidateManifest.fileBlobs.original_sidecar,PINNED_PRODUCTION_BASELINE.original_sidecar_blob);
 assert.equal(e.candidateManifest.fileBlobs['sidecar.ts'],PINNED_PRODUCTION_BASELINE.candidate_sidecar_blob);
 assert.equal(e.candidateManifest.fileBlobs['index.ts'],PINNED_PRODUCTION_BASELINE.candidate_entry_blob);
 assert.equal(e.candidateManifest.fileBlobs['openmarket_consistency.ts'],PINNED_PRODUCTION_BASELINE.draft_only_dependency_blob);
});
test('full pinned 6/6 CI and source parity STILL block production without live dependency and smoke',async()=>{
 const x=assessReadOnlyRelease(await fixture());
 assert.equal(x.version,PREFLIGHT_VERSION);
 for(const k of ['PRODUCTION_PROJECT_HEALTHY','LIVE_FUNCTION_IDENTITY','JWT_GATEWAY_STILL_ENABLED',
    'PINNED_MAIN_IDENTITY','LIVE_SOURCE_FILE_SET','CANDIDATE_FILE_SET',
    'UNMODIFIED_PRODUCTION_FILES_MATCH','MANUAL_MODE_DEFAULT_OFF','AUTH_BEFORE_MANUAL_BRANCH',
    'PINNED_ORIGINAL_SIDECAR_BLOB','PINNED_CANDIDATE_SIDECAR_BLOB','PINNED_ENTRY_BLOB',
    'DRAFT_DEPENDENCY_PROVENANCE_LABELED','PR_CI_6_OF_6']) assert.equal(x.checks[k],'PASS',k);
 for(const k of ['LIVE_CANONICAL_DEPENDENCY','AUTHENTICATED_LIVE_SMOKE','SEPARATE_RELEASE_AUTHORIZATION'])
    assert.ok(x.blockers.includes(k));
 assert.equal(x.status,'RELEASE_BLOCKED');
 assert.equal(x.production_activation,false);assert.equal(x.write_authorized,false);
 assert.equal(x.production_release_executed,false);
});
test('unhealthy or wrong Supabase project is a hard blocker',async()=>{
 for(const mut of [e=>e.project.status='PAUSED',e=>e.project.id='wrong']){
  const e=await fixture();mut(e);const x=assessReadOnlyRelease(e);
  assert.ok(x.blockers.includes('PRODUCTION_PROJECT_HEALTHY'));
 }
});
test('live v6 version or bundle hash drift is a blocker, never blindly retry deploy',async()=>{
 for(const mut of [e=>e.live.version=7,e=>e.live.ezbr_sha256='0'.repeat(64),
  e=>e.live.status='INACTIVE']){
  const e=await fixture();mut(e);
  assert.equal(assessReadOnlyRelease(e).checks.LIVE_FUNCTION_IDENTITY,'FAIL');
 }
});
test('platform JWT gate must stay enabled',async()=>{
 const e=await fixture();e.live.verify_jwt=false;
 assert.ok(assessReadOnlyRelease(e).blockers.includes('JWT_GATEWAY_STILL_ENABLED'));
});
test('unrelated live files and duplicate filenames fail source file set identity',async()=>{
 for(const mut of [e=>e.live.files.push({name:'untrusted.ts',content:'x'}),
  e=>e.live.files.push(e.live.files[0]),e=>e.live.files.pop()]){
  const e=await fixture();mut(e);const r=assessReadOnlyRelease(e);
  assert.ok(r.blockers.includes('LIVE_SOURCE_FILE_SET'));
 }
});
test('an undocumented mutation in any unchanged candidate file is blocked',async()=>{
 const e=await fixture();e.candidate['engine.ts']+='\nexport const unsafe = true;';
 const x=assessReadOnlyRelease(e);
 assert.ok(x.blockers.includes('UNMODIFIED_PRODUCTION_FILES_MATCH'));
 assert.ok(x.blockers.includes('CANDIDATE_FILE_SET')); // declared SHA cannot conceal changed bytes
});
test('a forged candidate declared hash cannot bypass actual file byte hashing',async()=>{
 const e=await fixture();e.candidate['sidecar.ts']+='\nconsole.error("tampered");';
 const x=assessReadOnlyRelease(e);
 assert.ok(x.blockers.includes('PINNED_CANDIDATE_SIDECAR_BLOB'));
 assert.ok(x.blockers.includes('CANDIDATE_FILE_SET'));
});
test('original live Sidecar file drift is independently checked',async()=>{
 const e=await fixture();e.live.files.find(x=>x.name==='sidecar.ts').content+='\n// drift';
 assert.ok(assessReadOnlyRelease(e).blockers.includes('PINNED_ORIGINAL_SIDECAR_BLOB'));
});
test('default-enabled candidate manual flag fails even if all offline CI passes',async()=>{
 const e=await fixture();e.candidate['sidecar.ts']=e.candidate['sidecar.ts'].replace(
   'manualContextEnabled:boolean=false','manualContextEnabled:boolean=true');
 const x=assessReadOnlyRelease(e);assert.ok(x.blockers.includes('MANUAL_MODE_DEFAULT_OFF'));
});
test('auth check must precede any manual feature dispatch',async()=>{
 const e=await fixture();
 e.candidate['sidecar.ts']=e.candidate['sidecar.ts'].replace(
   "if(diff)return reply({error:'UNAUTHORIZED'},401)",'if(diff){}');
 const x=assessReadOnlyRelease(e);assert.ok(x.blockers.includes('AUTH_BEFORE_MANUAL_BRANCH'));
});
test('CI success must include six exact completed successful PR workflows',async()=>{
 for(const mut of [
    e=>e.ci.checks.pop(),e=>e.ci.checks[0].conclusion='failure',
    e=>e.ci.checks[1].status='in_progress',e=>e.ci.checks[0].name='Fake'
  ]){const e=await fixture();mut(e);assert.ok(assessReadOnlyRelease(e).blockers.includes('PR_CI_6_OF_6'));}
});
test('cannot reclassify unmerged draft dependency as verified when absent from live',async()=>{
 const e=await fixture();e.attestations.canonicalDependencyVerified=true;
 assert.ok(assessReadOnlyRelease(e).blockers.includes('LIVE_CANONICAL_DEPENDENCY'));
});
test('observing dependency from live would still require independently proven auth and release',async()=>{
 const e=await fixture();e.live.files.push({name:'openmarket_consistency.ts',content:e.candidate['openmarket_consistency.ts']});
 e.attestations.canonicalDependencyVerified=true;
 const x=assessReadOnlyRelease(e);
 assert.equal(x.checks.LIVE_CANONICAL_DEPENDENCY,'PASS');
 assert.ok(x.blockers.includes('AUTHENTICATED_LIVE_SMOKE'));
 assert.ok(x.blockers.includes('SEPARATE_RELEASE_AUTHORIZATION'));
});
test('even self-reported all-positive attestations NEVER authorize activation',async()=>{
 const e=await fixture();
 e.live.files.push({name:'openmarket_consistency.ts',content:e.candidate['openmarket_consistency.ts']});
 e.attestations={canonicalDependencyVerified:true,authenticatedLiveSmoke:true,explicitReleaseAuthorization:true};
 const x=assessReadOnlyRelease(e);assert.deepEqual(x.blockers,[]);
 assert.equal(x.status,'RELEASE_BLOCKED');assert.equal(x.production_activation,false);
 assert.equal(x.readiness,'NO_PRODUCTION_DEPLOY_OR_ACTIVATION');
});
test('invalid input fails closed with no mutation authority',()=>{
 const x=assessReadOnlyRelease(null);assert.equal(x.status,'RELEASE_BLOCKED');
 assert.equal(x.write_authorized,false);assert.equal(x.automatic_retry,false);
 assert.equal(x.automatic_rollback,false);
});
test('backtest, timeout and concurrency remain skipped as requested',async()=>{
 const x=assessReadOnlyRelease(await fixture());
 assert.deepEqual(x.skipped,{
  backtest:'SKIPPED_BY_USER',
  openmarket_timeout:'SKIPPED_BY_USER_NOT_VERIFIED',
  concurrency:'SKIPPED_BY_USER_UNRESOLVED'
 });
});
