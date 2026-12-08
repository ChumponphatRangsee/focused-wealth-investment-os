// E8.18 source safety tests only: no DB, network, chart or secrets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('./E8_18_PROD_TEST_ONLY_ATOMIC_API.sql', import.meta.url),'utf8');
test('E8.18 reserves private test workspace only',()=>{
 assert.match(src,/__FWIOS_E818_ATOMIC_RACE__/);
 assert.match(src,/__FWIOS_E818_ATOMIC_COMMIT__/);
 assert.match(src,/p_workspace NOT IN \('__FWIOS_E818_ATOMIC_RACE__','__FWIOS_E818_ATOMIC_COMMIT__'\)/);
 assert.match(src,/p_event_key ~ '\^TEST_E818_RACE_/);
 assert.match(src,/p_event_key ~ '\^TEST_E818_COMMIT_/);
});
test('E8.18 row-level serialization is required',()=>{
 assert.match(src,/FOR UPDATE;/);
 assert.match(src,/fence_counter\+1/);
 assert.match(src,/WORKSPACE_BUSY_OR_QUARANTINED/);
 assert.match(src,/status IN\('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT'\)/);
});
test('E8.18 four actions and phase guards',()=>{
 for(const s of ["'RESERVE'","'DISPATCH'","'UNKNOWN'","'COMMIT'"])assert.ok(src.includes(s));
 for(const s of ['STALE_FENCE_OR_EVENT','DISPATCH_PHASE_OR_LEASE_INVALID','UNKNOWN_REQUIRES_DISPATCH','SYNTHETIC_RECEIPT_OR_STATE_INVALID'])assert.ok(src.includes(s));
 assert.match(src,/v_lease\.lease_expires_at<=clock_timestamp\(\)/);
});
test('E8.18 commit cannot certify real OpenMarket receipt',()=>{
 assert.match(src,/SYNTHETIC_ONLY_NO_PROVIDER_CALL/);
 assert.match(src,/TEST_DRAWING_E818_/);
 assert.match(src,/provider_receipt_verified',false/);
 assert.match(src,/SIMULATED_COMMIT_ONLY/);
});
test('E8.18 grant and function attack surface deny by default',()=>{
 assert.match(src,/SECURITY INVOKER SET search_path=pg_catalog/);
 assert.doesNotMatch(src,/SECURITY DEFINER/);
 assert.match(src,/REVOKE ALL ON FUNCTION fwios_chart_internal\.e818_test_transition/);
 assert.match(src,/FROM PUBLIC,anon,authenticated,service_role/);
 assert.doesNotMatch(src,/GRANT\s+(EXECUTE|USAGE|ALL)/);
});
test('E8.18 preserves unresolved E8.17 evidence',()=>{
 assert.match(src,/TEST_E817_20261208_A/);
 assert.match(src,/status='UNKNOWN'/);
 assert.match(src,/DROP CONSTRAINT drawing_journal_workspace_id_check/);
 assert.match(src,/DROP CONSTRAINT workspace_lease_workspace_id_check/);
});
test('E8.18 no provider, trading, Edge, Cron or price writes',()=>{
 const clean=src.replace(/--[^\n]*/g,'').replace(/COMMENT ON FUNCTION[\s\S]*?;/g,'');
 assert.doesNotMatch(clean,/\b(?:net\.http_post|cron\.schedule|http_post|chart_drawing_add|trade_order|create\s+trigger)\s*\(/i);
 assert.doesNotMatch(clean,/UPDATE\s+fwios\./i);
 assert.doesNotMatch(clean,/INSERT\s+INTO\s+fwios\./i);
});

test('E8.18 fail-closed missing journal and exact one-row transitions',()=>{
 assert.match(src,/v_event_found:=FOUND;/);
 assert.match(src,/IF NOT v_event_found THEN/);
 assert.match(src,/JOURNAL_ROW_MISSING/);
 const guards=(src.match(/GET DIAGNOSTICS v_changed=ROW_COUNT/g)||[]).length;
 assert.equal(guards,8);
 for(const phase of ['RESERVE_LEASE','RESERVE_JOURNAL','DISPATCH_JOURNAL','DISPATCH_LEASE',
 'TRANSITION_JOURNAL','UNKNOWN_LEASE','COMMIT_LEASE']){
   assert.ok(src.includes('E818_'+phase+'_UPDATE_FAILED') || src.includes('E818_'+phase+'_INSERT_FAILED'));
 }
});
