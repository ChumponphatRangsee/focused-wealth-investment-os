import {createHash} from 'node:crypto';
// FWIOS E8.3 — PURE, FAIL-CLOSED, READ-ONLY release evidence assessment.
// No network, environment access, filesystem, credentials, HTTP, chart or DB calls.
// It does not perform deployment and can NEVER authorize an action by itself.
export const PREFLIGHT_VERSION = 'fwios-e83-readonly-release-preflight-v1';
export const PINNED_PRODUCTION_BASELINE = Object.freeze({
  project_id: 'ysjbmeukwbfnxnwqchuq',
  function_slug: 'technical-analysis-sidecar-v1',
  version: 6,
  bundle_sha256: '295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d',
  main_sha_at_e82: '37b6c675a34820a8174bc92dfef18466d13f1835',
  candidate_sidecar_blob: '4280cff804293ec77299bf209107bbcf172e53f0',
  original_sidecar_blob: '864deedaff0348c50bf7c5b4c300d43e513b47dd',
  candidate_entry_blob: '084da8e77111813f4298490cf6f3ef765c7c9fd5',
  draft_only_dependency_blob: 'f2b5bb9216bb26c09ea155d8c201d885a28561be'
});
const EXPECTED_FILES = Object.freeze([
 'index.ts','sidecar.ts','engine.ts','mtf_classifier.ts','integrity_diagnostic.ts',
 'visualization_layer.ts','numerical_reference.ts','deno.json'
]);
const EXTRA_DEPENDENCY = 'openmarket_consistency.ts';
const SAFE = Object.freeze({
  auto_trade: false, portfolio_mutation: false, database_mutation: false,
  cron_mutation: false, chart_annotations_allowed: false, production_activation: false,
  automatic_retry: false, automatic_rollback: false, write_authorized: false,
  shadow_automation: 'OFF', capital_lineage_production_activation: 'BLOCKED'
});
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const isString = x => typeof x === 'string';
const isHex = (x,n) => isString(x) && new RegExp('^[0-9a-f]{'+n+'}$').test(x);
const identicalKeys=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
const gitBlob=(s)=>isString(s)?createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0'+s,'utf8').digest('hex'):null;
const make=(blockers,checks,details={})=>Object.freeze({
  version: PREFLIGHT_VERSION,
  mode: 'READ_ONLY_EVIDENCE_CHECK',
  status: 'RELEASE_BLOCKED', // always fail closed; a preflight is never a release grant
  blockers: Object.freeze([...new Set(blockers)]),
  checks: Object.freeze(checks),
  ...SAFE,
  ...details,
  readiness: 'NO_PRODUCTION_DEPLOY_OR_ACTIVATION'
});
/**
 * `live` is direct unmodified response data from a trusted, currently authorized
 * Supabase get_edge_function call. `candidate` file contents originate from the
 * same pinned GitHub commit as `candidateManifest`. They are not self-attested.
 * Tests use synthetic samples; do not pass unverified user payloads as live evidence.
 *
 * @param {{
 *   project: any, live: any, candidate: Record<string,string>,
 *   candidateManifest: {mainSha:string, fileBlobs:Record<string,string>},
 *   ci: {checks: Array<{name:string,status:string,conclusion:string}>},
 *   attestations?: {authenticatedLiveSmoke?:boolean, canonicalDependencyVerified?:boolean,
 *                   explicitReleaseAuthorization?:boolean}
 * }} evidence
 */
export function assessReadOnlyRelease(evidence){
 const blocked=[],checks={};
 const reject=(code)=>{blocked.push(code);checks[code]='FAIL';};
 const mark=(code,valid)=>{if(valid)checks[code]='PASS';else reject(code);};
 if(!isObj(evidence))return make(['INVALID_EVIDENCE'],{'INVALID_EVIDENCE':'FAIL'});
 const {project,live,candidate,candidateManifest,ci,attestations={}}=evidence;
 const pin=PINNED_PRODUCTION_BASELINE;
 mark('PRODUCTION_PROJECT_HEALTHY',
      isObj(project)&&project.id===pin.project_id&&project.status==='ACTIVE_HEALTHY');
 mark('LIVE_FUNCTION_IDENTITY',
      isObj(live)&&live.slug===pin.function_slug&&live.version===pin.version&&
      live.status==='ACTIVE'&&live.ezbr_sha256===pin.bundle_sha256);
 mark('JWT_GATEWAY_STILL_ENABLED',live?.verify_jwt===true);
 mark('PINNED_MAIN_IDENTITY',isHex(candidateManifest?.mainSha,40)&&
      candidateManifest.mainSha===pin.main_sha_at_e82);
 const liveFiles=live?.files;
 const exactFileSet=Array.isArray(liveFiles)&&liveFiles.every(x=>isObj(x)&&isString(x.name)&&isString(x.content))&&
   new Set(liveFiles.map(x=>x.name)).size===liveFiles.length;
 mark('LIVE_SOURCE_FILE_SET',exactFileSet&&
      (identicalKeys(liveFiles.map(x=>x.name),EXPECTED_FILES)||
       identicalKeys(liveFiles.map(x=>x.name),[...EXPECTED_FILES,EXTRA_DEPENDENCY])));
 const byName=exactFileSet?Object.fromEntries(liveFiles.map(x=>[x.name,x.content])):{};
 mark('CANDIDATE_FILE_SET',
      isObj(candidate)&&EXPECTED_FILES.every(n=>isString(candidate[n]))&&isString(candidate[EXTRA_DEPENDENCY])&&
      isObj(candidateManifest?.fileBlobs)&&
      EXPECTED_FILES.every(n=>isHex(candidateManifest.fileBlobs[n],40)&&
        candidateManifest.fileBlobs[n]===gitBlob(candidate[n])));
 if(exactFileSet&&isObj(candidate)){
  const other=EXPECTED_FILES.filter(n=>n!=='sidecar.ts');
  mark('UNMODIFIED_PRODUCTION_FILES_MATCH',
        other.every(n=>byName[n]===candidate[n]));
  mark('MANUAL_MODE_DEFAULT_OFF',
        candidate['sidecar.ts']?.includes('manualContextEnabled:boolean=false')&&
        candidate['sidecar.ts']?.includes('if(manualContextEnabled!==true)')&&
        !candidate['index.ts']?.includes('manualContextEnabled')&&
        candidate['index.ts']===byName['index.ts']);
  mark('AUTH_BEFORE_MANUAL_BRANCH',
        isString(candidate['sidecar.ts'])&&candidate['sidecar.ts'].indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)")>0&&
        candidate['sidecar.ts'].indexOf('if(manualContextEnabled!==true)')>
        candidate['sidecar.ts'].indexOf("if(diff)return reply({error:'UNAUTHORIZED'},401)"));
  // The existing compiled adapter is known only from GitHub research snapshot.
  // Don't silently turn an unmerged dependency into a live-source attestation.
  mark('LIVE_CANONICAL_DEPENDENCY',
       isString(byName[EXTRA_DEPENDENCY]) &&
       byName[EXTRA_DEPENDENCY]===candidate[EXTRA_DEPENDENCY]&&
       attestations.canonicalDependencyVerified===true);
 }else{
  for(const gate of ['UNMODIFIED_PRODUCTION_FILES_MATCH','MANUAL_MODE_DEFAULT_OFF',
    'AUTH_BEFORE_MANUAL_BRANCH','LIVE_CANONICAL_DEPENDENCY'])reject(gate);
 }
 mark('PINNED_ORIGINAL_SIDECAR_BLOB',
     candidateManifest?.fileBlobs?.original_sidecar===pin.original_sidecar_blob &&
     gitBlob(byName['sidecar.ts'])===pin.original_sidecar_blob);
 mark('PINNED_CANDIDATE_SIDECAR_BLOB',
     candidateManifest?.fileBlobs?.['sidecar.ts']===pin.candidate_sidecar_blob &&
     gitBlob(candidate?.['sidecar.ts'])===pin.candidate_sidecar_blob);
 mark('PINNED_ENTRY_BLOB',
     candidateManifest?.fileBlobs?.['index.ts']===pin.candidate_entry_blob &&
     gitBlob(candidate?.['index.ts'])===pin.candidate_entry_blob);
 mark('DRAFT_DEPENDENCY_PROVENANCE_LABELED',
     candidateManifest?.fileBlobs?.[EXTRA_DEPENDENCY]===pin.draft_only_dependency_blob &&
     gitBlob(candidate?.[EXTRA_DEPENDENCY])===pin.draft_only_dependency_blob);
 const required=[
  'FWIOS E8.2 manual read-only Sidecar v6 candidate tests',
  'FWIOS E8.1 Sidecar v6 bridge offline tests',
  'FWIOS E8.0 closed-candle context offline tests',
  'Price-only source contract (offline + typecheck)',
  'Capital Lineage Shadow (offline tests)',
  'SEC-first Research MVP (offline, no provider calls)'
 ];
 mark('PR_CI_6_OF_6',
      Array.isArray(ci?.checks)&&
      ci.checks.length===6&&identicalKeys(ci.checks.map(x=>x?.name),required)&&
      ci.checks.every(x=>x.status==='completed'&&x.conclusion==='success'));
 mark('AUTHENTICATED_LIVE_SMOKE',
      attestations.authenticatedLiveSmoke===true); // NOT satisfied by synthetic tests/log absence
 mark('SEPARATE_RELEASE_AUTHORIZATION',
      attestations.explicitReleaseAuthorization===true); // not satisfied by PR merge
 return make(blocked,checks,{
   live_version:live?.version??null,
   candidate_source:'GITHUB_RESEARCH_ONLY',
   production_source:'SUPABASE_LIVE_CONNECTOR_SNAPSHOT',
   skipped:{backtest:'SKIPPED_BY_USER',
     openmarket_timeout:'SKIPPED_BY_USER_NOT_VERIFIED',
     concurrency:'SKIPPED_BY_USER_UNRESOLVED'},
   production_release_executed:false
 });
}
