import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('./E8_21_PROD_READONLY_4H_CRON.sql',import.meta.url),'utf8');
const body=sql.replace(/--[^\n]*/g,'');
test('E8.21 creates only one uniquely named cron job for post-close BTC 4H',()=>{
 assert.equal((body.match(/\bcron\.schedule\s*\(/g)||[]).length,1);
 assert.match(body,/'fwios-e821-btc-4h-closed-readonly'/);
 assert.match(body,/'7 0,4,8,12,16,20 \* \* \*'/);
 assert.match(body,/E821_STOP_ALREADY_SCHEDULED/);
 assert.match(body,/E821_STOP_OTHER_CHART_SCHEDULER_DETECTED/);
});
test('E8.21 strictly pins one-shot token-only read-only Runner',()=>{
 assert.equal((body.match(/\bnet\.http_post\s*\(/g)||[]).length,1);
 assert.match(body,/fwios-e820-live-readonly-once/);
 assert.match(body,/'\{"mode":"LIVE_READONLY_ONCE"\}'::jsonb/);
 assert.match(body,/'fwios_e820_runner_token'/);
 assert.match(body,/vault\.decrypted_secrets/);
 assert.match(body,/timeout_milliseconds := 60000/);
 assert.doesNotMatch(body,/SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|FWIOS_E815_PROBE_ACCESS_SECRET/);
});
test('E8.21 requires the previous authenticated live NOOP receipt',()=>{
 assert.match(body,/id=12211/);
 assert.match(body,/READONLY_LIVE_HTTP_VERIFIED/);
 assert.match(body,/upstream_status'='NOOP'/);
 assert.match(body,/chart_mutation'='false'/);
 assert.match(body,/writer_enabled'='false'/);
 assert.match(body,/auto_trade'='false'/);
});
test('E8.21 no writer, cron unschedule, price, portfolio or schema mutation',()=>{
 assert.doesNotMatch(body,/(\bchart_drawing_add\b|\bchart_drawing_remove\b|\btrade\b|\bbroker_order\b|cron\.unschedule|CREATE\s+TABLE|CREATE\s+FUNCTION|CREATE\s+TRIGGER|INSERT\s+INTO\s+fwios\.|UPDATE\s+fwios\.)/i);
 assert.match(body,/E821_STOP_LIVE_CHART_JOURNAL_OR_LEASE_CHANGED/);
 assert.match(body,/current_setting\('cron\.timezone',true\)/);
 assert.match(body,/current_user <> 'postgres'/);
});
test('E8.21 does not disclose a Vault secret in job text',()=>{
 assert.match(body,/\(SELECT decrypted_secret FROM vault\.decrypted_secrets/);
 assert.doesNotMatch(body,/decode\s*\(|gen_random_bytes\s*\(|[0-9a-f]{64}/i);
});
