# Current Production Status — Asset Price Data Service v1.1.0

## 2026-12-28 — Capital Lineage manual vs automatic write policy v1.2.0 (policy-only)

A narrow human-operated, case-approved reconciliation of an already-posted SELL is specified in `contracts/capital-lineage-contract.yaml#production_write_policy` and `docs/CAPITAL_LINEAGE.md`. Conditional eligibility is not an automatic activation: the operator must verify source IDs, evidence, proportional lineage, conflict-safe preimage, backup plan, one scoped atomic batch and readback. Returned cash stays quarantined; no AVAILABLE cash, BUY allocation, or new external capital is inferred. Automatic Production writer remains BLOCKED; all old integrated-engine flags remain false. No live Sheet write, runtime deployment, price-service modification, Supabase change, scheduled-task change, or trading action is performed by this policy change. Server CAS and Production recovery drill remain unverified. The 2026-12-15 decommission boundary stays unchanged.

## 2026-12-15 — Trading Runtime Decommission (live database and Edge removal verified; final acceptance pending)

Trading-only runtime has been retired at the user's direction. Cron #21 absent; GPT BTC Signal Alerts paused; PR #219 closed unmerged. Only price-market-refresh-v1 v39 and price-sheet-sync-v1 v32 remain deployed. Cron #15–20 active. Trading chart schema, two tables, six functions, three roles, and four dedicated Vault entries absent after guarded RESTRICT migrations 20261215044543 and 20261215044606. Price identities 11, symbol mappings 11, observations 1510, quota ledger 132 and SEC captures 8 unchanged at inspection. OpenMarket chart and GPT connector preserved; external credential cleanup and portfolio end-to-end acceptance pending. No auto trading or portfolio-accounting mutation; Shadow OFF and Capital Lineage Production BLOCKED. The older E7/E8 entries below are historical evidence, not current deployment instructions. See [decommission receipt](../decommission/TRADING_RUNTIME_2026_12_15.md). New investment research via GPT Scheduled Tasks is a separate future phase, not a price service deployment.



## 2026-12-09 — E8.25 — Pre-dispatch PENDING / Post-provider UNKNOWN Writer Hardening (CODE ONLY; Writer still BLOCKED)

- The user approved E8.25 **Cloud Writer Integration & Controlled Canary PREPARATION**, not Production Chart Writer or live ADD release. Starting GitHub `main` `23741b44bb1677add25623735ca6791cbd8e39a7`; production metadata, private E8.17 canonical drawing_journal/workspace_lease tables, E8.21 Cron, and OpenMarket were inspected read-only. Zero real `Bff6ymmQ` Journal/Lease rows, no real Writer RPC/Cron/Edge deployment, E8.21 Read-only job **21 ACTIVE**. OpenMarket `Bff6ymmQ` remains **version 40**, the original two IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada` untouched.
- [PR #206](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/206) merged as `9216b3e6575eae7bff001b42ccadeaa9c295d8b5`, CI **5/5 PASS**. Dedicated E8.25 offline tests **71/71 PASS**, including real Writer code compiled and executed against **injected fake** ports only, not an actual provider call. Existing E8.23 isolated Writer still has no Production release.
- **Root safety mismatch fixed:** E8.17 canonical `drawing_journal` CHECK prohibits `UNKNOWN` unless `dispatched_at IS NOT NULL`. The unreleased Writer had tried to invoke `markUnknown` after failures **before** any OpenMarket ADD. Now an invalid/short lease or pre-write chart-read error requires `journal.holdPending` positive acknowledgment for a **pre-DISPATCH PENDING hold**, else `STOP_FOR_REVIEW` without claiming durable quarantine. `markAborted` false/uncertain ACK is never treated as confirmed. An unknown `markDispatched` ACK yields `STOP_FOR_REVIEW`, **no OpenMarket ADD, no fabricated UNKNOWN**, because the DB might have committed either PENDING or ADD_DISPATCHED. `markUnknown` is used only **after** an acknowledged DISPATCH and an attempted OpenMarket ADD, with independently indicated persistence uncertainty. All paths have zero automatic retry.
- New `e825_journal_port_candidate.mjs` is a **COPY-only, intentionally non-Production** transport-contract scaffold for the exact lab DB `e824_lab_ci` and test Agent only; immutable action/event/pane/fence validation before an injected lab transition; no network/secrets/provider code; `durable=false`, `atomicUniqueClaim=false` and an incompatible `kind` so it **cannot satisfy** Writer's Production journal gate. Candidate `holdPending`, `markUnknown`, and `markCommitted` remain deliberately BLOCKED without provider-authenticated live receipt and approved private RPC. This **does not deploy** a Production Journal adapter.
- **Provider G1 remains NOT ATTESTED:** E8.15 source holds `FWIOS_E815_OPENMARKET_AGENT_TOKEN` as an Edge Function secret (not a `vault.secrets` entry). No trustworthy provider-issued token-to-Agent identifier and effective `mcp:read + mcp:chart` without `mcp:trade` was retrievable with the connected tools. ChatGPT OpenMarket `chart_status.peerId` and visible tool listing are **not** proof of Supabase-held token identity. No token values fetched or disclosed.
- Post-merge independent live readback confirmed GitHub main matches PR #206, OpenMarket v40/original two drawings, **exactly E8.17 two canonical chart tables**, **real Journal/Lease 0/0**, no new Writer SQL functions, Edge or Cron, E8.21 job 21 ACTIVE. All other portfolio/price/trading and Shadow systems untouched.
- Remaining blocked release gates tracked under [Issue #202](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/202): provider-authoritative token scope proof; separately approved narrow Production `RESERVE/HOLD/DISPATCH/ABORT/UNKNOWN/COMMIT` RPC atop existing E8.17 tables; durable full action lineage; real Cloud MCP writer identity; full database restart/failover and ambiguous provider ADD recovery; **separate authorization** for one genuine last-close BOS/CHoCH canary. **Decision** `E825_CODE_SAFETY_FIX_MERGED_AND_VERIFIED`, `E825_JOURNAL_PORT_COPY_ONLY`, `PROVIDER_CHART_ONLY_NOT_ATTESTED`, `PRODUCTION_WRITER_NOT_DEPLOYED`, `LIVE_CANARY_NOT_EXECUTED`, `auto_trade=false`, `portfolio_mutation=false`, `automatic_drawing=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.

## 2026-12-09 — E8.24 — Real PostgreSQL Two-Backend COPY Lab PASS; Production Writer/Provider Scope STILL BLOCKED

- User approved E8.24 development after E8.23 code-only Writer hardening. Pinned GitHub `main` at start `cd84daf12ef2a3108d86dd63589d6efb5093cdc0`; **no new Production tables, triggers, functions, Edge deploy or Cron** authorized or created by E8.24. Supabase Production already has the **E8.17 existing canonical private `fwios_chart_internal.drawing_journal` and `workspace_lease`** with forced RLS and deny grants. They remain the only Production Chart Journal storage and have **0 real Bff6ymmQ rows**. E8.18 `e818_test_transition` remains synthetic-only, not a Writer.
- PR [#204](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/204) merged `d5b3b4ae8c7a933fae60688a5ef0926a51681288`, CI **5/5 PASS**, including **9/9 genuine PostgreSQL 16 integration tests** in an ephemeral DB with exact name `e824_lab_ci` and schema `e824_lab`. The fixture reads **actual E8.17 Production table/index/RLS DDL**, renames the schema in the isolated CI database only, and uses a lab-only `SECURITY INVOKER` function. It **does not create a second Production ledger or deploy any real Writer RPC**.
- The CI actually ran **two distinct PostgreSQL backend sessions**, observed the second blocking on `pg_stat_activity.wait_event_type='Lock'` while the first held a workspace-row `FOR UPDATE` lock, then verified only one reservation and other-event STOP. Tests also passed immutable action-hash and changed-payload rejection, monotonic fence and DISPATCH-before-ADD acknowledgement, no repeated dispatch, **UNKNOWN remains quarantined after simulated lease expiry**, pre-dispatch PENDING does **not** falsely claim a provider call, fake-receipt COMMITTED_TEST_ONLY / duplicate NOOP, forced backend termination after a durable DISPATCH and recovery via a new connection, and deny-role/RLS checks. Backend termination **does not prove full Postgres server restart/WAL/failover**; all COMMIT receipts were deliberately fabricated lab values and **not** OpenMarket authorization or proof.
- E8.24 exposes an important Production schema compatibility gate: existing E8.17 `UNKNOWN` requires `dispatched_at IS NOT NULL`. Therefore if a future E8.23 Writer encounters an ambiguous DB error **before** durable DISPATCH, it must keep the `PENDING` claim unresolved (or explicitly verified ABORT before any ADD), **not** fabricate `UNKNOWN` as though it called the provider. Future Cloud journal adapter needs this separation and restart/provider receipt tests before release.
- **Provider G1 NOT ATTESTED:** OpenMarket tools show an Agent peer for the *ChatGPT connector* but no provider-authoritative binding from Supabase's private `FWIOS_E815_OPENMARKET_AGENT_TOKEN` to an Agent ID and effective scopes `mcp:read+mcp:chart` excluding `mcp:trade`. No independent token introspection available via connected actions. Do not expose tokens, infer scopes from MCP tool visibility or claim the Writer is authenticated/authorized.
- Live post-merge readback: OpenMarket `Bff6ymmQ` remains **version 40**, original two Drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`. Supabase real Journal/Lease **0/0**, Writer SQL functions **0**, Writer Cron **0**, existing E8.21 read-only jobid **21 ACTIVE**, unchanged six deployed Edge Functions. No Chart ADD, Price/Portfolio mutations, broker order or production Shadow activation.
- Full technical scope and limitations: `research/technical_analysis_sidecar/drawing_automation/E8_24_ISOLATED_POSTGRES_RECOVERY_AND_PROVIDER_SCOPE_REVIEW.md`; existing release gates tracked under [Issue #202](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/202). **Decision:** `E824_ISOLATED_POSTGRES_TWO_BACKEND_RACE_VERIFIED`; `E824_BACKEND_TERMINATION_RECOVERY_LAB_VERIFIED`; `FULL_POSTGRES_RESTART_NOT_TESTED`; `PROVIDER_CHART_ONLY_SCOPE_NOT_ATTESTED`; `PRODUCTION_WRITER_RPC_NOT_DEPLOYED`; `PRODUCTION_CHART_WRITER=BLOCKED`; `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`, `auto_trade=false`, `portfolio_mutation=false`, `automatic_drawing=false`, Shadow Automation OFF and Capital Lineage Production BLOCKED.

## 2026-12-09 — E8.23 — Writer Provider Attestation + Fenced Dispatch-before-ADD HARDENED (CODE ONLY; Writer remains BLOCKED)

- User approved continuing toward a BTC BYBIT_SPOT BOS/CHoCH **Production Chart Writer** after E8.22 real read-only monitoring; that does **not** release automatic/chart mutations without independently passing the authority, journal and recovery gates. Pinned `main` at start `557f94bf1ddd1945812f2db0ada2b48b2ff79dbc`.
- Read-only Production audit: existing Supabase Edge functions include E8.19 protected `verify_jwt=true`, E8.20 v3 and Sidecar, but **no live Chart Writer** and **no real Bff6ymmQ Journal/Lease rows (0/0)**, no live writer database functions or writer Cron. OpenMarket `Bff6ymmQ` remains **version 40**, original two HorizontalLines `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada` unchanged. E8.21 **read-only** Cron jobid 21 stays ACTIVE and is not a writer.
- **Provider authorization BLOCKER persists:** ChatGPT OpenMarket connector `chart_status` peer identity `agent:93b13870-1ed2-443e-b2d1-cdaf1e2a3e43` does not prove that Supabase's private OpenMarket Agent Token belongs to that agent or is provider-certified as `mcp:read + mcp:chart` **without** `mcp:trade`. The visible `chart_drawing_add` tool's `HorizontalLine` schema has exactly one `role='point'` anchor in epoch milliseconds, but does not expose a provider-side expectedWorkspaceVersion CAS or durable idempotency-key receipt. Tool visibility and readback alone are not chart-write permission attestation.
- **GitHub PR [#201](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/201)** merged at `39089807db060bb097f52cfd40b6b475fb70c186`, offline Drawing Writer safety suite **106/106 PASS**, repo CI **4/4 PASS**. E8.9 candidate now fails closed unless server-only release configuration independently records provider-scoped credential-to-Agent binding, verified no-trading scope, durable dispatch barrier and one-writer approval. Every future reserve carries the immutable intended action, and a fenced durable `markDispatched` ACK with matching token is REQUIRED before any `client.add`. Missing, false, stale or timed-out ACK triggers UNKNOWN quarantine and **zero chart ADD**; renewed lease margin required. E8.13 no longer says `writer_enabled=true` when the Writer was blocked.
- Existing E8.18 SQL `e818_test_transition` and pending E8.14 PR #180 are **synthetic/offline**; true simultaneous PostgreSQL race, crash recovery, provider ambiguous timeout, actual provider receipt/identity binding and human-vs-worker CAS remain unverified. Never repurpose the synthetic RPC or treat CI as a live Writer canary.
- After PR merge, live readback confirmed GitHub latest `main`, unchanged OpenMarket v40/two IDs, **zero real journal/lease rows**, **zero live Writer Edge/functions/Cron**, and E8.21 read-only job active. **No new Supabase DDL, Secrets, Edge deploy, Cron, Chart drawing, orders, Price/Portfolio writes** occurred in E8.23.
- Next tracked blocker is [Issue #202](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/202): independent provider-authoritative Agent token scope/identity binding, separate durable production journal/Cloud adapter design, genuine overlapping worker/recovery proof and **separately approved one genuine new-event canary**. **Decision:** `E823_WRITER_SOURCE_HARDENED_CI_PASS`, `PROVIDER_SCOPE_BINDING_NOT_ATTESTED`, `PRODUCTION_CHART_WRITER=BLOCKED`, `LIVE_PROVIDER_ADD=NOT_EXECUTED`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`, `auto_trade=false`, `portfolio_mutation=false`, `automatic_drawing=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.

## 2026-12-09 — E8.22 — Actual Scheduled Cloud HTTP Verification PASS; ChatGPT Alert Timing Corrected

- Read-only inspection of Supabase production `ysjbmeukwbfnxnwqchuq` confirms **E8.21 jobid=21** ACTIVE, schedule `7 0,4,8,12,16,20 * * *` GMT, and **four actual scheduled runs**: 19547 (2026-12-08 12:07Z), 19548 (16:07Z), 19549 (20:07Z) and 19556 (2026-12-09 00:07Z). All four `cron.job_run_details` succeeded and each slot has independent Cloud E8.20 + protected E8.19 **POST HTTP 200** Edge logs. Job succeeded alone means only HTTP enqueued; separate Edge logs confirm service calls.
- Direct `net._http_response` readback for latest requests **12214** (Dec 9 03:07 Bangkok) and **12218** (Dec 9 07:07 Bangkok) shows HTTP **200**, `READONLY_LIVE_HTTP_VERIFIED`, upstream E8.19 HTTP **200 NOOP**, `NO_NEW_CONFIRMED_BOS_CHOCH_AT_LAST_CLOSE`, **0 proposals**, no timeouts. The first two older slots have corroborating HTTP 200 Edge logs but their receipts are unavailable at this readback; do **not** invent their response detail. Supabase net request queue empty.
- Existing ChatGPT Task `FWIOS BTC Signal Alerts`, ID `6b17da93fd348191be0c7c6a10d54cfd`, was verified ENABLED but with `condition_watch` variability: the run nominally scheduled for Dec 9 **07:12 Bangkok** actually started **06:42**, 30 min **before** the 07:07 Cron. It therefore reviewed the prior 03:07 cycle and could miss a fresh event until next Task run. The Task was updated IN PLACE to `timing_mode=exact_schedule` (same 03:12,07:12,11:12,15:12,19:12,23:12 Asia/Bangkok times), and prompt hardened to require the latest **already-due** Cron, precise timestamps and receipt/Edge-log fallback, suppress normal NOOP where feasible, avoid false missing-Cron alerts before the slot and avoid duplicate signals. Readback confirms `is_enabled=true`, next run **2026-12-09 11:12 Bangkok**. **No duplicate Task** was created.
- `E822_REAL_CHATGPT_PUSH_DELIVERY=NOT_VERIFIED`: no post-update Task run or qualifying real BOS/CHoCH alert has yet been observed; device Push settings cannot be inspected. `delivery_status=unknown`. Exact schedule is configured but not a guarantee of punctual future delivery; automatic suppression for NOOP must be observed.
- OpenMarket `Bff6ymmQ` still v40 and original two lines. Real Chart Journal/Lease 0/0, only 1 chart-related Cron (the read-only E8.21), no new SQL/Edge/price/portfolio/chart writes. Evidence: `research/technical_analysis_sidecar/live_automation/E8_22_PRODUCTION_SCHEDULE_AND_CHATGPT_ALERT_VERIFICATION_2026_12_09.md`.
- **Decision:** `E821_SCHEDULED_CLOUD_READER=VERIFIED`; `E822_TASK_EXACT_TIMING_CONFIGURED`; `E822_TASK_POST_FIX_DELIVERY_PENDING`; `PRODUCTION_CHART_WRITER=BLOCKED`; `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`; `auto_trade=false`, `portfolio_mutation=false`, automatic drawing OFF, Shadow Automation OFF, Capital Lineage Production BLOCKED.

## 2026-12-08 — E8.21 — Read-only 4H Post-close Cron ACTIVE (HTTP at first scheduled slot NOT YET VERIFIED)

- The user approved enabling a **recurring read-only** BTCUSDT BYBIT_SPOT 4h closed-bar check after the authenticated E8.20 Cloud **real one-shot #12211 HTTP 200 NOOP**. GitHub PR [#198](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/198) merged at `a335197044c88be46b06cdf35a36185f2a4f5468` (CI **5/5 PASS**), creating guarded cron source and no-network safety tests under `research/technical_analysis_sidecar/live_automation/`. Existing protected Price Service `supabase/migrations/` scope unchanged.
- Supabase Production **one guarded operator `cron.schedule` activation** via pinned SQL `E8_21_PROD_READONLY_4H_CRON.sql` (blob `fcb3038f978ec06e4fc33da26168de36483f4a74`), with independent Postgres `cron.job` readback: **jobid 21**, name `fwios-e821-btc-4h-closed-readonly`, `active=true`, `username=postgres`, schedule **`7 0,4,8,12,16,20 * * *`** on observed **GMT/UTC** cron clock. Bangkok local checks every day at **03:07, 07:07, 11:07, 15:07, 19:07, 23:07** (seven-minute 4h-close buffer). Both 4h and 1d panes are read by the same E8.19 call; no separate daily Cron.
- Cron runs exactly one `net.http_post` using the existing Vault `fwios_e820_runner_token` through a dynamic private subquery, fixed `{"mode":"LIVE_READONLY_ONCE"}` body and pinned E8.20 Runner URL. **No literal secret** is embedded in `cron.job.command`. E8.20 v3 custom service token and upstream E8.19 `verify_jwt=true` + operator secret are unchanged. The six existing price/portfolio/retention Crons **jobs 15–20 retain their original schedule/active values**. No new tables/functions/triggers, no new Edge function/version and no price, portfolio or chart writer changes.
- Postflight real OpenMarket `Bff6ymmQ` still **version 40**, original two HorizontalLines, real chart Journal/Lease **0/0**, and exactly **one new active E8.21 job** (seven total jobs). `cron.job_run_details` showed **0 scheduled E8.21 executions** immediately after installation, so actual recurring HTTP `200` is **NOT YET VERIFIED**. Prior manual E8.20 #12211 HTTP 200 remains the only confirmed Cloud-to-Cloud live result. A succeeded cron run proves enqueue, not HTTP; monitor `net._http_response`/Edge logs at first actual slot without auto-retry.
- Evidence: `research/technical_analysis_sidecar/live_automation/E8_21_PRODUCTION_ACTIVATION_RESULTS_2026_12_08.md`. **Decision:** `E821_RECURRING_READONLY_SCHEDULE_ACTIVE`, `E821_FIRST_CRON_HTTP_PENDING`, `AUTOMATIC_DRAWING=false`, `PRODUCTION_CHART_WRITER=BLOCKED`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`, `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF and Capital Lineage Production BLOCKED.

## 2026-12-08 — E8.20 — Production Automated One-shot Live Read-only: AUTHENTICATED HTTP 200 / NOOP

- User authorized automating the previous manually required Supabase E8.19 Read-only Test without manually pasting JWT/Secrets. E8.20 adds an **isolated custom Vault-authenticated one-shot Runner** `fwios-e820-live-readonly-once`, **v3 ACTIVE**, `verify_jwt=false` for this **new dedicated opaque-token endpoint only**, after fixing actual Production gateway credential failures. **E8.19 remains `verify_jwt=true`** and preserves its operator-secret gate; Sidecar v9-equivalent remains unchanged.
- GitHub PR [#194](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/194) merged `3ed81ebe23aacbc4b4dcc52c7c4f3ce3e9426971`, [#195](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/195) merged `7e85facd9e44f0d8d6d473f0969d8168611aa47e`, [#196](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/196) merged `c4574b9dd5b00a4817bc8f1ce81538ad7bf0db8f`; all **CI 4/4 PASS**. New credentials were stored privately in existing Vault as `fwios_e820_runner_token` (256-bit random) and `fwios_e820_gateway_legacy_anon_jwt` (enabled public legacy anon JWT from official Project API key metadata). No JWT or secret value was copied to GitHub or user output.
- Real `pg_net` request **12209**: deterministic HTTP **503 `INTERNAL_GATEWAY_CREDENTIAL_NOT_CONFIGURED`** before E8.19. After first fix, request **12210**: deterministic HTTP **503 `INTERNAL_ANON_JWT_NOT_CONFIGURED`**, also before E8.19. Source now loads the enabled legacy anon gateway JWT from a separate Vault entry **only after** Runner service-token authorization. **Neither prior failure made a provider call**, so the corrected bounded re-invocation was not a blind retry of an uncertain write.
- **SUCCESS:** Third one-shot `pg_net` request **12211** returned actual HTTP **200 `READONLY_LIVE_HTTP_VERIFIED`**, with E8.19 upstream HTTP **200 `NOOP`**, reason **`NO_NEW_CONFIRMED_BOS_CHOCH_AT_LAST_CLOSE`**, `proposals_count=0`, `skipped_count=2`, source `analysis_id=ta-analysis-sha256-v1:2cd5dc49b515257a9c067e647f6e52d407aef113a95ae3cf636a1c2d389ed6d5`. `chart_mutation=false`, `writer_enabled=false`, `auto_trade=false`, `cron_enabled=false`. Independent Edge HTTP logs corroborated actual E8.19 **POST 200** at **08:30:51.121 UTC** and E8.20 **POST 200** at **08:30:51.131 UTC**. This verifies the actual protected production Cloud read-only path, not a mock. It does **not** prove a new BOS/CHoCH exists.
- Postflight OpenMarket `Bff6ymmQ`: **v40 and two original HorizontalLines untouched** (`976c16e352544ff49c156c5a60684c9d`, `565194a3873c435e964517d4bb448ada`); real Chart Journal/Lease rows **0/0**, chart/E8.20 Cron **0**. No new Supabase tables, SQL functions, triggers, Portfolio changes, trading or production Chart Writer. Market Observation count at postflight **1,447**, independent Price worker allowed to continue.
- Detailed evidence: `research/technical_analysis_sidecar/live_automation/E8_20_PRODUCTION_ONESHOT_RESULT_2026_12_08.md`. **Decision:** `E820_AUTOMATED_LIVE_READONLY_ONE_SHOT_VERIFIED`; `PRODUCTION_CHART_WRITER=BLOCKED`; `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`; **recurring schedule NOT CREATED**, automatic drawings OFF; `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED. Issue #191 can mark no-tab/source-auth HTTP blocker **resolved** but stays OPEN for provider-scope receipt/idempotency and real controlled drawing release.

## 2026-12-08 — E8.19 — Live-first Sidecar Cloud Reader deployed read-only (NO authenticated runtime result yet)

- User requested to fix real Issue [#191](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/191) rather than repeat simulated writer tests. Root cause: OpenMarket `chart_read` requires a user-signed-in browser tab (`no_tab`), but **Cloud MCP `chart_show` and `chart_drawing_list` work without a tab**; Supabase protected Sidecar independently fetches 1D/4H Bybit BTC selected closed-bar history. Using OpenMarket `points` seven-day clamp (42 4h bars, 7 daily bars) in place of authenticated Sidecar's required `>=200` closed bars would be an invalid workaround. No threshold was relaxed and no signal was invented.
- PR **[#192](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/192)** merged into main at `7b4f245316cfd06606b5e6db1177f47a2a2b08c6`, CI **5/5 PASS** (E8.19 no-network regression **39/39**, Deno typecheck PASS). Changes: pinned protected `technical-analysis-sidecar-v1` server reader with fixed BTC `volume_atr_structure` route, bounded JSON, user JWT gateway verification + server `FWIOS_TA_PROBE_TOKEN`; fixed OpenMarket Cloud read-only MCP transport for `chart_show`/`chart_drawing_list`, bounded tool discovery and trading-tool block; new JWT + existing E8.15 operator secret gated one-shot Edge handler. It never calls chart ADD/UPDATE/REMOVE, trading, DB, price workers or Cron.
- **Production deployed one NEW READ-ONLY Edge Function** `fwios-e819-live-first-readonly`, **v1 ACTIVE**, `verify_jwt=true`, bundle SHA-256 `e21b1c16bece5bbbe9d76d946aa4eb5bb64390ce9cdaa286ebf9874305de4c0a`. Deployment was guarded: no preexisting slug collision, GitHub head pinned and CI PASS, real-workspace journal/lease empty, chart v40 two existing lines unchanged, chart Cron 0. Separate `get_edge_function` readback returned **all six files byte-identical** to pinned GitHub source. Existing four Edge functions were not replaced.
- **HONEST PROOF LIMIT:** The connected Supabase tools do not expose a safe authenticated Edge invocation with end-user JWT plus operator secret; Cloud preflight endpoint has **not yet been invoked** by this chat. A recent `query_logs` filter for the new endpoint returned no runtime HTTP records. Therefore `LIVE_E819_AUTHENTICATED_SOURCE_AND_CLOUD_MCP_END_TO_END=NOT_VERIFIED`; a deployment/CI PASS does not prove source signal/Bybit data freshness or provider chart MCP runtime response. Operator can run exactly one read-only POST with `{}` in Supabase Edge Functions Test using a valid JWT and existing `x-fwios-e815-probe-secret`, then share **only sanitized HTTP Status + JSON**, never secrets/JWT.
- Postflight live `Bff6ymmQ` remains **version 40**, two original Drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`; real-workspace Journal 0, Lease 0, no chart Cron. The separate E8.17/E8.18 synthetic journal evidence is untouched. No chart ADD, no live Chart Writer identity/commit, no automatic drawing/Trading/Portfolio mutation; production market observation counts may change from their own Price Pipeline and are **not** used as a fixed gate.
- **Decision:** `E8_19_CLOUD_READONLY_EDGE_DEPLOYED_AND_FILES_VERIFIED`, `E8_19_LIVE_HTTP_AUTH_SMOKE_PENDING`, `CHART_TAB_DEPENDENCY_REMOVED_FROM_CLOUD_PATH`, `PRODUCTION_CHART_WRITER_BLOCKED`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`; `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED. Issue #191 remains OPEN for live smoke and real writer safety/permissions, not a reason for more synthetic Unit-test cycles.

## 2026-12-08 — E8.18 — Operator-only Atomic Recovery Test API in Production; synthetic transitions PASS, concurrency NOT VERIFIED

- User authorized continuing the atomic Reserve / Dispatch / Commit recovery API and two-worker test on the actual Supabase Production database, while keeping OpenMarket chart writes, trading, Cron and Production portfolio mutation OFF. PR **#188** merged (`4f1d2ed14f82b727214fae4e550711522e8a785e`, CI 5/5 PASS). Pre-deployment fail-closed patch PR **#189** merged (`beeede3cb24ed1aa57accb932a88acf64ead5c74`, CI 5/5 PASS) to reject missing Journal and require exactly one changed row per state transition.
- Supabase migration **`20261208063120_fwios_e818_private_atomic_test_api_v1`** applied successfully using pinned `research/technical_analysis_sidecar/drawing_automation/E8_18_PROD_TEST_ONLY_ATOMIC_API.sql`, SHA blob `fd11405a770f67417c303bd13c2d03772a7fa68c`. Exactly one new private Postgres `SECURITY INVOKER` function `fwios_chart_internal.e818_test_transition` implements `RESERVE / DISPATCH / UNKNOWN / COMMIT` as a **synthetic DB-only API**; it cannot target `Bff6ymmQ`, cannot call OpenMarket, has no PUBLIC/anon/authenticated/service_role EXECUTE and no writer/Edge grants. Two synthetic lease identities seeded; prior E8.17 UNKNOWN remains preserved.
- Actual operator-driven Production database tests: one fenced Reserve, different-event exclusion, wrong fence blocked, correctly recorded simulated Dispatch and UNKNOWN, expired UNKNOWN still quarantined, synthetic receipt-only Commit, identical-key replay `DUPLICATE_NOOP`, conflicting payload STOP, and monotonic Fence **1→2**. Commit returns `SIMULATED_COMMIT_ONLY` with `provider_receipt_verified=false`; no provider drawing was created.
- **Strict concurrency NO-GO:** two `execute_sql` requests were launched with Promise.all, but started **sequentially**, even while the first transaction held a 12-second sleep: worker A PID 3053975 finished **06:32:09.392997 UTC**, worker B PID 3053977 began **06:32:14.403979 UTC**. Only one reservation succeeded, but **true overlapping 2-session lock contention was NOT verified**. No real Edge restart/power-loss, provider timeout or durable provider receipt was tested.
- Postflight: `fwios_chart_internal` now holds **4 test-only journal rows** (2 UNKNOWN, 2 simulated COMMITTED), **3 test-only lease rows**; the real `Bff6ymmQ` has **zero Journal/Lease rows**; live OpenMarket still **v40, original 2 drawings**. `fwios.market_observations` count was 1,443 at pre/postflight; chart Cron 0; Edge functions unchanged; no new triggers. RLS enabled without client policies intentionally denies access.
- Evidence: `research/technical_analysis_sidecar/drawing_automation/E8_18_PRODUCTION_ATOMIC_RECOVERY_RESULTS_2026_12_08.md`. **Decision:** `E818_SYNTHETIC_DB_API_GATES_PASS`, `ATOMIC_JOURNAL_AND_CONCURRENCY_VERIFIED=false`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`; no Cloud Drawing Writer or Cron release. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF and Capital Lineage Production BLOCKED. The latest value of `FWIOS_E815_PROBE_ENABLED` cannot be inspected by these tools.

## 2026-12-08 — E8.17 — Production private Recovery storage created; database-only drill PASS with release blockers

- The user explicitly authorized testing Recovery in Production and creating the scoped **private Durable Drawing Journal and Workspace Lease** proposed in the prior turn. PR **#186** merged at `af93494ea0337298bfb977b615e7394d0085a994`, CI 4/4 PASS. Supabase `apply_migration` returned success for **`20261208044722_fwios_e817_private_chart_recovery_storage_v1`**. SQL source retained under `research/technical_analysis_sidecar/drawing_automation/E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql` (the repository's price-only `supabase/migrations/` allowlist remains unchanged); no second application.
- Actual Production PostgreSQL 17.6 now has private `fwios_chart_internal.drawing_journal` and `fwios_chart_internal.workspace_lease`; readback verified **RLS+FORCE RLS** on both, deny PUBLIC/anon/authenticated/service_role schema and table access, unique event key and partial unique workspace unresolved index. No new Functions, Triggers, Edge Writer, Cron or chart APIs. Supabase Advisor `RLS Enabled No Policy` INFO for these intentionally DENY-ALL tables is expected.
- **Actual real Production SQL synthetic drill:** one tagged `__FWIOS_RECOVERY_PROBE__` lease and journal event `TEST_E817_20261208_A`; same-key duplicate and competing unresolved event rejected; wrong-fence conditional update changed 0; simulated ADD Timeout became durable **UNKNOWN** with expired lease and resisted new claim; attempted UNKNOWN-to-ABORTED after dispatch was rejected by CHECK constraint. State persisted across committed transactions and different backend PID. Test-only record left quarantined; **no OpenMarket ADD was made**.
- **Critical limitations:** two worker requests occurred **sequentially**, so overlapping two-session concurrency NOT VERIFIED; no real Edge crash or provider post-commit timeout; no hardened atomic reserve/transition RPC or provider CAS/idempotency. A storage/index PASS is NOT proof of full automatic writer recovery.
- Postflight `Bff6ymmQ`: **version 40**, original 2 drawings unchanged, real workspace journal rows=0 and lease rows=0. `fwios.market_observations` count 1,443 before/after the drill; chart-related named Cron filter found none. `FWIOS_E815_PROBE_ENABLED` Secret value still cannot be independently read.
- Detailed evidence: `research/technical_analysis_sidecar/drawing_automation/E8_17_PRODUCTION_RECOVERY_DRILL_RESULTS_2026_12_08.md`. **Final decision:** `PRODUCTION_RECOVERY_STORAGE_FOUNDATION_INSTALLED`, `REAL_MULTISESSION_RECOVERY_NOT_VERIFIED`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`; Writer/Automatic Drawing and Cron BLOCKED, `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.

## 2026-12-08 — E8.16 — Cloud Chart scope review and safe Writer gate plan (DOCUMENTATION ONLY)

- **Operator-supplied real E8.15 Cloud Probe result** on isolated Supabase Cloud: `status=CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED`, `workspace_version=40`, `drawing_count=2`, `chart_show_available=true`, `drawing_list_available=true`, `advertised_trade_tool_count=0`, `chart_add_tool_advertised=true`. This demonstrates independent Cloud **readback**, **not** audited live-chart write entitlement or provider-introspected scope. The connected OpenMarket read-only workspace snapshot independently agrees: `Bff6ymmQ`, BTCUSDT BYBIT_SPOT 4h/1d, version 40 and the two unchanged historical HorizontalLines.
- **User-supplied OpenMarket Agent Tokens screenshot** displays a new Agent Token `Access = Chart control`, created 2026-12-08; user reported replacing the Supabase server token. These form a plausible chart-only configuration, but the screenshot is **not cryptographic/authoritative binding of the exact Supabase secret to the official agent identity**, and the official cloud scope-introspection result is not available. `cloud_chart_scope_certified=false`, `cloud_trade_scope_excluded_certified=false` remain **NOT ATTESTED**; absence of advertised trade tool is not absence of trade scope by provider attestation.
- Latest read-only Supabase metadata: `fwios-e815-openmarket-auth-probe` ACTIVE / JWT=true with approved bundle SHA `7b40f0489535eaba5ea5d3dcdbdd75067d0eaa56c2d2e4d926a5ee1c5a961e78`; `technical-analysis-sidecar-v1` ACTIVE / JWT=true with E8.11 bundle SHA `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`. Named production searches found no chart/drawing/journal/lease/writer tables nor chart/BOS/CHoCH Cron; these name filters are not exhaustive.
- **Blocked gates:** PR #180 E8.14 durable journal/recovery remains a Draft offline in-memory + read-only recovery candidate, with **no durable schema, lease/fencing or tested ambiguous-result recovery**. A live authenticated v9 `volume_atr_structure` source request and an eligible new confirmed 4h/1d BOS/CHoCH event are not evidenced. Current `chart_drawing_add` has no provider-verified CAS/idempotency/operation lookup. Therefore **no Cloud Drawing Writer**, live canary or scheduler release.
- Review and stage plan only: `research/technical_analysis_sidecar/drawing_automation/E8_16_CLOUD_CHART_SCOPE_REVIEW_AND_CANARY_PLAN.md`. Do not equate this documentation update with approval for Supabase DDL, any Edge Writer, chart mutation or Cron. The operator previously reported `FWIOS_E815_PROBE_ENABLED=false` before a later successful Cloud Probe; **its value after the latest test has not been confirmed**, and Secret values cannot be introspected through connected tools. Operator must set/verify `false` now.
- **Release state:** `E8_15_CLOUD_MCP_READBACK_VERIFIED / E8_16_SCOPE_BINDING_NOT_ATTESTED / PRODUCTION_CHART_WRITER_BLOCKED`. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation=OFF, Capital Lineage Production Activation=BLOCKED. Existing two drawings remain untouched.

## 2026-12-08 — E8.15 bounded MCP tool discovery deployed; Cloud Auth NOT VERIFIED

- Operator's **real** Supabase Cloud E8.15 read-only test returned HTTP 503, `status=NOT_VERIFIED`, `reason=CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY`, `tool_discovery_error_class=MCP_RESPONSE_TOO_LARGE`. This identifies E8.15's response-size guard at MCP `tools/list`, not an OpenMarket HTTP 503 or invalid token. Operator confirmed resetting `FWIOS_E815_PROBE_ENABLED=false` before this authorized deploy; connector cannot inspect secret values and has not independently certified the flag.
- User explicitly authorized Merge+Deploy of `PR #183`. GitHub PR **#183** squash merged to `main` at **`74869f574063939a641273f152152a57e07ac896`** after CI **4/4 PASS** and no-network unit tests **33/33 PASS** (22 legacy + 11 bounded discovery tests).
- Supabase Production function `fwios-e815-openmarket-auth-probe` **v13 → v14 ACTIVE**, `verify_jwt=true`, bundle SHA **`7b40f0489535eaba5ea5d3dcdbdd75067d0eaa56c2d2e4d926a5ee1c5a961e78`**. All 3 deployed source files (`index.ts`, `probe.mjs`, `bounded_discovery.mjs`) independently read back and exactly matched pinned merged main.
- Changes only E8.15 MCP read-only discovery: `tools/list` capped **2 MiB per page**, streamed byte-size enforcement, `nextCursor` bound **8 pages/250 unique tool names**, complete-list fail-closed semantics. Default general response cap remains **160,000 bytes**. Existing operator gate, default OFF check, `verify_jwt=true` and exact read-only allowlist `chart_show/chart_drawing_list` retained. Does not expose or introspect provider scope.
- Existing price workers and technical-analysis-sidecar unchanged by this deploy. OpenMarket `Bff6ymmQ` still **v40**, 4h/1d BYBIT_SPOT BTCUSDT panes, 2 original drawings unchanged. No matching OpenMarket/chart-related Cron jobs found by named SQL lookup. No Supabase DB, production portfolio, chart, trade, or automation writes performed.
- **Next gate:** User-run one authenticated, operator-gated read-only Cloud Probe test with `FWIOS_E815_PROBE_ENABLED=true` **temporarily**; immediately reset flag `false` after. Share sanitized HTTP code, `status`, `reason`, optional `tool_discovery_error_class` and readback counts only. No Token, JWT, shared secret or Authorization headers in chat.
- **Decision: `CLOUD_AUTH_NOT_VERIFIED` / Writer BLOCKED.** `auto_trade=false`, `portfolio_mutation=false`, automatic drawing OFF, Shadow Automation OFF, Capital Lineage Production Activation BLOCKED.


## 2026-12-08 — E8.15 MCP tools/list safe diagnostics DEPLOYED; Cloud Auth still NOT VERIFIED

- Operator reported a **real** Supabase Cloud Probe failure: `status=NOT_VERIFIED` / `reason=CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY`. The old code caught all MCP tools/list failures under one generic reason; vendor HTTP status/root cause was not observable from exposed Supabase logs. This is NOT proof of bad token or of successful chart access. Operator confirmed manually setting `FWIOS_E815_PROBE_ENABLED=false` before this deploy; actual secret value cannot be independently introspected through the connected connector.
- User **explicitly authorized** deploying the sanitized diagnostic-only fix. GitHub PR **#182** squash-merged at `ad6c881a843701e900f41943b6b53e6a2d20dfca` after **22/22 offline tests PASS** and **4/4 CI checks PASS**. No authenticated post-deploy test was attempted by the assistant.
- Supabase Production `fwios-e815-openmarket-auth-probe` **v7→v8 ACTIVE**, `verify_jwt=true`, bundle SHA `6022f258afa5d630b75495b8a0b94cc4d4ba3cb3168bcc81699cc8b1f4eb54a7`. Exact `index.ts` and `probe.mjs` files read back against pinned merged GitHub. New `tool_discovery_error_class` is a fixed, secret-safe category for 401/403/network/timeout/response-size/JSON-RPC errors; original fail-closed status and reason remain the same. It does not reveal raw provider details.
- Existing source/price workers not changed by this deployment. OpenMarket `Bff6ymmQ` remained **version 40**, BTCUSDT BYBIT_SPOT 4h/1d, original **2 HorizontalLines unchanged**. Named Cron query found no chart/BOS/CHoCH entries. No DB DDL, Secrets, chart additions, portfolio/trades or scheduler mutations.
- **Release decision: `CLOUD_AUTH_NOT_VERIFIED`, `BLOCKED_CLOUD_AUTH_AND_DURABLE_JOURNAL`.** Next step: one operator-authorized JWT + operator-secret-protected read-only test with `FWIOS_E815_PROBE_ENABLED=true` temporarily, collect sanitized `status`, `reason`, `tool_discovery_error_class`, then immediately reset enable flag to `false`. Never send Token, JWT or secrets in chat. Scope/permission verification still separately required. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.


## 2026-12-07 — E8.15 — Supabase Cloud OpenMarket READ-ONLY Probe DEPLOYED, Cloud OAuth NOT VERIFIED

- User authorized advancing E8.15 **read-only Cloud Authentication Probe**; GitHub PR #181 merged at `da0c4a22e0ac575a44583a1d368c20e8dc67c89f`. CI **4/4 PASS**, E8.15 injected transport tests **16/16 PASS**, Deno Edge TypeScript check PASS. This is not end-to-end Cloud authentication evidence.
- Production **isolated** Edge Function `fwios-e815-openmarket-auth-probe` **v1 ACTIVE**, `verify_jwt=true`, bundle SHA-256 `7109730fa252979e43aa3c20633ce755dced5ee427251100353542e37f2585fd`. Actual Supabase deployment metadata and both surfaced source files read back. Existing `technical-analysis-sidecar-v1` remains **v9 ACTIVE**, unchanged.
- Function is **default OFF** until `FWIOS_E815_PROBE_ENABLED=true`, with additional operator auth plus a separately provisioned server-owned OpenMarket Agent Credential in Supabase Edge Secrets. Secret presence, provider scope, and a successful authenticated Cloud MCP invocation **were not verified**; Supabase secrets cannot be introspected via the connected tool. OpenMarket official remote Agent Token transport details could not be independently authenticated in this session. A deployed function is NOT an auth PASS.
- Probe can only initialize, discover tools and read `chart_show`/`chart_drawing_list` at `Bff6ymmQ`; it has no call path to chart adds/updates, broker orders, SQL, Cron or portfolio mutation. Tool discovery cannot certify the absence of `mcp:trade`; authoritative provider token-scope review remains a hard gate.
- Live OpenMarket `Bff6ymmQ` readback still version **40**, BTCUSDT BYBIT_SPOT 4H/1D, **two original HorizontalLines unchanged**. Read-only DB inspection found no matching chart/BOS/CHoCH Cron job. No new drawing created or ordered, and no scheduler activated.
- **Release decision:** `CLOUD_AUTH_NOT_VERIFIED` and `BLOCKED_CLOUD_AUTH_AND_DURABLE_JOURNAL`. E8.14 Draft PR #180 remains code-only without production durable journal; no full-loop writer release, Live Canary or Cron. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF and Capital Lineage Production BLOCKED.
- Next required external action: provision distinct OpenMarket chart-only/no-trade Agent Token, strong operator secret, and enable flag through authenticated provider/Supabase UI without posting any credential to chat or GitHub; then perform a controlled JWT-protected read-only invoke and exact chart readback, plus vendor-scope confirmation. See `research/technical_analysis_sidecar/cloud_auth_probe/E8_15_READONLY_CLOUD_AUTH_RELEASE_GATES.md`.


## 2026-12-07 — FWIOS E8.13 source-to-chart Full Loop candidate, NOT Production-activated

- User prioritizes a Production **BOS/CHoCH chart-drawing Full Loop** and explicitly pauses Adaptive Strategy, Paper Demo and any auto-trading. New `research/technical_analysis_sidecar/drawing_automation/full_loop.mjs` composes existing Sidecar v9 source-response contract → `analysis_id` and 1D/4H close consistency → OpenMarket workspace/drawing read → E8.8 Drawing Planner → strictly gated E8.9 Writer. No fetching, token provisioning or chart operations are implemented by the orchestrator itself; it uses injected adapters, not executable Server Cloud integration.
- **Default OFF for chart mutation:** no source adapter/OAuth means `BLOCKED`; no new BOS/CHoCH means `NOOP`; otherwise `READY_BUT_WRITER_DISABLED` with sanitized proposals. A special explicitly injected test-only release shows one writer ADD/readback and timeout quarantine; this does not prove Production chart-writing access.
- PR #179 integrated Node CI **75/75 successful test executions** in the pinned E8.8–E8.13 offline workflow (some imported fixture test cases executed more than once); PR CI **4/4 PASS** at E8.13 candidate head. Testing uses fake source, OAuth/chart and journal ports, never external provider order/chart calls. Actual v9 authenticated JWT+probe HTTP invocation from connected tools still unverified.
- Supabase Production `technical-analysis-sidecar-v1` remains **v9 ACTIVE**, `verify_jwt=true`, SHA-256 `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`. OpenMarket `Bff6ymmQ` remains workspace version 40 with original 2 4H lines unchanged at last readback; metadata queries did not find chart journal/lease or chart/BOS/CHoCH Cron names.
- **Production Full Loop still BLOCKED:** independent Supabase Cloud OpenMarket OAuth chart-only client (ChatGPT's own connector is not equivalent), durable atomic unique Drawing Journal with tested fencing/recovery, an eligible genuine new confirmed candle event and a controlled live canary/readback are not verified. The official OpenMarket Cloud MCP/OAuth Agent-token path must be confirmed and credentials configured through secure provider/secret UI before any release; no tokens should enter chat or GitHub. No new Supabase DB objects, functions, Cron or chart drawings were created. See `research/technical_analysis_sidecar/drawing_automation/E8_13_FULL_LOOP_PRODUCTION_RELEASE_GATES.md`.
- Keep `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF and Capital Lineage Production Activation BLOCKED. Prior Recovery/Concurrency skips for READ-ONLY do not authorize unsupervised mutations.




## 2026-12-07 — E8.12 Paper Demo trading permission intent (design-only)

- User authorized considering trading permission alongside future OpenMarket integration because they intend to open a **Paper Trading Demo** account. This is an architectural preference, **not** evidence that a demo account or Cloud OAuth trade credential exists, and does not authorize submitting any order.
- Keep the BOS/CHoCH **Chart Writer** scoped to `mcp:read`/`mcp:chart` without `mcp:trade`; build any future trade-capable OAuth/client as a **separate, verified DEMO-ONLY agent**, preventing live-account routing/fallback even if the token scope is broader than the intended simulation.
- Actual connected ChatGPT OpenMarket tools offer chart drawing but **no visible broker trade or Cloud OAuth grant operation**. No OAuth authorization, Supabase mutation, trading, demo account creation or Cron occurred. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED remain unchanged. Details: `research/technical_analysis_sidecar/drawing_automation/E8_12_PAPER_DEMO_TRADING_SCOPE_DECISION.md`.




## 2026-12-07 — E8.11 v9 Manual Structure Schema Hotfix DEPLOYED; Cloud Drawing OAuth/Recovery BLOCKED

- User authorized continuing from v8 authenticated Manual BOS/CHoCH `PREVIEW_READY` to Cloud OpenMarket Drawing Writer preparation, and correcting a misleading top-level response field. **Actual Supabase deploy completed**: `technical-analysis-sidecar-v1` v8→**v9 ACTIVE**, `verify_jwt=true`, SHA-256 `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`. PR #176 merged at `c078f5e51e0e470e827c6286586499829cdad35b` after CI **5/5 PASS** and offline v8 compatibility/response tests. Changed exactly one Manual Structure response branch; original runtime's JWT/probe checks and Legacy/ATR handlers remain unchanged.
- New `volume_atr_structure` response distinguishes `structure_deployment=MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE` on validated preview (otherwise `...PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE`) from `structure_native_engine_status=UNAVAILABLE_V6_NATIVE_ENGINE`. Original `frames[].structure.status=UNAVAILABLE` remains correct for the V6 native engine; the separate E8.6 research preview is usable when ready. **Real v9 authenticated HTTP smoke has not been performed** by connected tools.
- Postdeploy connector readback v9/jwt/SHA matched; **all 11 surfaced source files matched** pinned GitHub upload. Three uploaded declarations/source files omitted by readback (`openmarket_consistency.ts`, `v6_bridge.d.mts`, `structure_bridge.d.mts`); complete 14-file runtime source attestation **NOT VERIFIED**.
- Cloud OAuth remains **NOT VERIFIED**: ChatGPT's connected OpenMarket MCP session does not supply a server-owned OAuth `mcp:chart` capability for Supabase Cloud, nor has an official provider-supported unattended/refresh path been validated. No token value was requested or copied. Current named workspace `Bff6ymmQ` still has two original 4H FWIOS HorizontalLines, untouched.
- Read-only Production catalog inspection for drawing/chart/lock/journal/lease named tables found none; `cron.job` query matching chart/drawing/BOS/CHoCH technical-analysis job names found none. Therefore **no verified production atomic Chart Writer journal/lock, lease fencing or uncertainty recovery**. E8.8–E8.10 remain code-only and disabled, no Chart Writer/Scheduler deployment, no Supabase DDL/cron and no OpenMarket chart edits.
- Detailed handoff `research/technical_analysis_sidecar/release/E8_11_CLOUD_WRITER_AUTH_AND_PRODUCTION_READBACK.md`. **Safety unchanged**: `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false` in read-only Sidecar; Shadow Automation OFF, Capital Lineage Production Activation BLOCKED. Backtest SKIPPED_BY_USER; Concurrency and Recovery mandatory before an unattended real drawing writer.




## 2026-12-07 — E8.7 v8 Production Read-only BOS/CHoCH deployed; E8.8–E8.10 auto drawing BLOCKED

- User approved progressing toward unattended BOS/CHoCH drawings on OpenMarket workspace `Bff6ymmQ`; **no permission** to trade or modify portfolios, price workers or existing human drawings.
- **Actual Supabase E8.7 deploy completed:** `technical-analysis-sidecar-v1` v7→**v8 ACTIVE**, `verify_jwt=true`, SHA-256 `69e8748cfca5124c2fd4469c3a3613ae0b6634522d270e656157ed221de57632`. PR #173 merged to main `7e51ab84c5753938f542f27c4a3df05ce4a140f5` after 5/5 CI PASS. Exact E8.6 runtime sources retained; `index.ts` enabled previously-off Manual Structure Preview alongside existing ATR/Volume. Protected API `{"assets":["BTC"],"manual_context":"volume_atr_structure"}` supports original selected Bybit BTC Spot 1D/4H closed candle descriptive BOS/CHoCH, **NOT** a certified trade signal, with OKX structure fail closed.
- Post-deploy `get_edge_function` reported expected v8/JWT/SHA and all **11 of 11 returned files matched** pinned GitHub source; three uploaded files (`openmarket_consistency.ts`, `v6_bridge.d.mts`, `structure_bridge.d.mts`) were omitted by connector readback and are NOT independently source-attested. Real v8 authenticated HTTP smoke not performed by connected tools; existing user-supplied v7 ATR/Legacy JSON is not BOS/CHoCH proof.
- **E8.8/E8.9/E8.10 code-only** PR #174 merged to main `1810779f9885119cb5d13d21b17d55965416e767`, with 4/4 PR CI PASS and 50/50 offline Node test runs PASS (some imported fixtures repeated). Pure last-closed-event drawing planner, **default-OFF** dependency-injected Cloud writer with one-add-only durable fenced claim + unknown-outcome quarantine, and an **advisory-only** UTC 4H/1D scheduling gate. No actual Cloud Writer adapter, credential or Cron deployed.
- Live OpenMarket named workspace `Bff6ymmQ` remained **version 40**, panes BTCUSDT BYBIT_SPOT 4h/1d and two earlier 4H FWIOS HorizontalLines **untouched**. ChatGPT OpenMarket connector access is not proof of an unattended Cloud OAuth `mcp:chart` (not `mcp:trade`) connection. `chart_drawing_add` has no version-CAS parameter; durable single-writer idempotency, concurrency and uncertain-outcome recovery remain mandatory and unverified. **Do not enable writer or schedule Cron without these runtime facts and explicit production release control.**
- Detailed evidence: `research/technical_analysis_sidecar/release/E8_7_E8_10_DEPLOYMENT_AND_AUTOMATION_GATES.md`. `auto_trade=false`, `portfolio_mutation=false`, chart_annotations_allowed=false in read-only Sidecar, Shadow Automation OFF and Capital Lineage Production Activation BLOCKED. Backtest SKIPPED_BY_USER, OpenMarket Timeout/Operation ID Recovery SKIPPED_BY_USER_NOT_VERIFIED; Concurrency SKIPPED_BY_USER_UNRESOLVED for production mutations.




## 2026-12-07 — FWIOS E8.6 BOS/CHoCH Code-only Integration MERGED; Production still v7

- PR #171 squash-merged to GitHub `main` at `e48ecc124a7bab14d425ae3630701e57f1e47057`. **Code-only, not a Production Edge Function deployment or feature enablement.** Source and behavior are documented in `research/technical_analysis_sidecar/release/E8_6_BOS_CHOCH_READONLY_CANDIDATE.md`.
- Imported exact pure BTC Bybit Spot BOS/CHoCH research engine and tests from **still-unmerged Draft PR #158** into a separate Sidecar candidate; built an in-memory adapter from original three selected validated v7 1W/1D/4H candles plus matching E8.1 fingerprint and `analysis_id`. Does not claim OpenMarket-native provider or external chart display parity.
- New candidate-only `manual_context:"volume_atr_structure"` requires an **explicit final flag** `structurePreviewEnabled=true` after existing JWT+probe auth. Default `false` in handler and explicitly `false` in E8.6 candidate entrypoint. Without it, HTTP 503 before provider requests. Existing v7 legacy and `manual_context:"volume_atr"` behavior remains unchanged. Research structure currently only supports Bybit BTCUSDT Spot; OKX fallback returns BLOCKED for structure, never a fabricated signal.
- Exact pinned v7 source compatibility check **5/5 PASS**, pure adapter validation **7/7 PASS**, original draft engine tests **19/19 PASS**, retained v7 handler tests **12/12 PASS**, new E8.6 handler tests **8/8 PASS**, strict Deno typecheck PASS: **51/51 offline tests total**. PR head CI **5/5 PASS**. This is NOT a live authenticated v8 test, not proof of predictive validity or a certified SMC/BOS/CHoCH signal. Backtest remains SKIPPED_BY_USER.
- Production readback after merge still `technical-analysis-sidecar-v1` **v7 / ACTIVE / verify_jwt=true**, SHA-256 `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d`, previous E8.5 Manual ATR/Volume code active; BOS/CHoCH preview **NOT DEPLOYED OR ACTIVATED**.
- User supplied legacy and Manual ATR/Volume response bodies generated via the Supabase Dashboard on 2026-12-07 with matching BTC/Bybit analysis ID, 999 1D/4H closed bars and matching ATR results. This supports **response-body compatibility from user-provided evidence**; no independent Edge invoke or JWT/probe-token credential validation was performed by the connected tools, and no actual BOS/CHoCH live result was supplied.
- **No automatic drawing**, chart state mutation, broker orders, portfolio/accounting or price workers, database/cron jobs, Capital Lineage Production activation or recovery auto-retry. `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`; Shadow Automation OFF. OpenMarket Timeout/Operation ID Recovery `SKIPPED_BY_USER_NOT_VERIFIED`; Concurrency `SKIPPED_BY_USER_UNRESOLVED`.




## 2026-12-07 — FWIOS E8.5 Production Sidecar v7 deployed; LIVE SMOKE NOT VERIFIED

- User explicitly authorized overwriting the existing `technical-analysis-sidecar-v1` Production function despite the risk of service downtime and later manual repair. PR #169 merged to GitHub `main` at `6df37b47d051138e9697bede7150376a71aa0af5` after head-pinned CI **5/5 PASS**, offline bundle tests **8/8 PASS**, handler tests **12/12 PASS**, strict Deno typecheck PASS. Post-merge CI **3/3 PASS**.
- Actual Supabase Production deployment completed: project `ysjbmeukwbfnxnwqchuq`; existing Sidecar replaced **v6 → v7**, status `ACTIVE`, `verify_jwt=true`, new bundle SHA-256 `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d`. Manual-only BTC ATR(14)/Volume branch is enabled in `index.ts` (`manualContextEnabled=true`) under the existing protected JWT + probe-token checks.
- Post-deploy connector readback matched **9/9 surfaced source files** byte-for-byte to pinned GitHub `main`. The original v6 connector listing and new v7 listing **do not expose `openmarket_consistency.ts`**; new listing also omits type-only `v6_bridge.d.mts`. Hence complete 11-file deployed-source attestation remains **NOT VERIFIED**, although Supabase deployment succeeded and returned v7.
- **No authorized live JWT + probe-token invocation available** from connected tools. Actual legacy endpoint or Manual Indicator functionality, Bybit/OKX results and output freshness are **NOT VERIFIED**. A read-only 24h function-log metadata query for this Sidecar returned no rows; absence of a log is not proof of runtime health. E8.4 authenticated smoke is prepared but **not executed**.
- E8.3 preflight still returns `RELEASE_BLOCKED` as an honest **unmet evidence audit**, despite user's risk-accepted deploy. Do not rewrite the audit to PASS or confuse `ACTIVE` Edge metadata with `LIVE_READONLY_SMOKE_PASS`. No auto rollback/retry.
- **Safety unchanged:** auto_trade=false; no chart drawings, broker orders, portfolio mutation, price-worker modifications, database/cron changes, or Capital Lineage Production activation. BOS/CHoCH remains unavailable. Backtest `SKIPPED_BY_USER`; OpenMarket Timeout/Operation ID Recovery `SKIPPED_BY_USER_NOT_VERIFIED`; Concurrency `SKIPPED_BY_USER_UNRESOLVED`.
- Detailed deployment and readback evidence: `research/technical_analysis_sidecar/release/E8_5_PRODUCTION_DEPLOYMENT_READBACK.md`.


## 2026-11-30 — Phase 7 remaining integration CI verified and merged (#147), NOT ACTIVATED

- PR #147 squash-merged to main at 255ea2c1ec2e6a8aad9702e0dda598fbf6b13f26 after all three head-specific PR CI workflows passed: Capital Lineage Shadow **148/148 offline synthetic tests**, SEC-first Research CI PASS, and Price-only Source Contract CI PASS.
- The merged Python code accepts raw image bytes only through injected image and independently authenticated broker interfaces, and a COPY-only Google Sheets v4 service injected at runtime. No native Dime OCR/API client, credential or Production writer was deployed. No real trade beyond SRC-0031 was evidenced.
- Following the merge, bounded Production/COPY read-only parity remained exact in Transactions A32:V35, _Capital Lots A28:Q31, _Capital Allocations A25:P28 and Checks A20:G22. No Production Google Sheets mutation was initiated.
- Real broker receipt, settlement, FX and cash-chain authentication; live execution of the new v4 adapter on the copy; server-side Google Sheets CAS and simultaneous two-tab recovery remain NOT VERIFIED.
- **Release NO-GO:** PRODUCTION_ACTIVATION_BLOCKED, auto_trade=false, portfolio_mutation=false, Shadow Automation OFF. Actual Production recovery drill SKIPPED_BY_USER_NOT_VERIFIED (not PASS); separate trade-specific first Production write approval still mandatory.

## 2026-11-30 — Phase 7 remaining integration PR (code only, NOT PRODUCTION)

- Added capital_lineage/dime_screenshot_intake.py: on-demand PNG/JPEG byte intake, SHA256 image identity, separate injected image reader and independently authenticated broker execution/funding reader. Exact receipt, configured broker account ID, asset, action, quantity, price, quote-currency fee, FX, execution time, native cash and already-posted unique canonical Transactions Source ID are checked. Missing broker cash/FX/source provenance fails closed. An unposted trade returns CANONICAL_POSTING_REQUIRED; the existing Dime-to-Transactions workflow still owns accounting.
- Added capital_lineage/google_sheets_copy_transport.py: injected authorized Google Sheets v4 service bridge for existing CopyOnlyLineageWriter, strict copy workbook title/ID, lineage sheet IDs, typed cell-only changes, protected read-only-region digest, readback and scoped recovery. No credentials, server-side compare-and-swap, automated jobs or Production writer shipped.
- The new image parser, authenticated Dime API, broker settlement/FX verification and actual connector-backed full E2E are NOT deployed or verified; all new tests use simulated ports and data. The SELL proceeds remain QUARANTINED_UNRESOLVED until independently settled.
- Live Read-only Production vs COPY parity in seven bounded rectangles: Transactions, Holdings, Performance, Dashboard, Checks, Capital Lots, Capital Allocations. Latest Source ID SRC-0031. No real eligible new Dime trade. No live write was initiated.
- Release remains PRODUCTION_ACTIVATION_BLOCKED; auto_trade=false; portfolio_mutation=false; Shadow Automation OFF. Production recovery drill SKIPPED_BY_USER_NOT_VERIFIED. CI must pass prior to merge; merge alone is not live authorization.

## 2026-11-30 — Capital Lineage Phase 7 copy-only E2E bridge (not Production)

- **Operating source:** `DIME_SCREENSHOT_TRANSACTION_WORKFLOW_Update_11-20-2026.md`. The canonical screenshot-to-Transactions posting and independent Holdings/Dashboard checks remain required **before** new Shadow processing. The Phase 7 code does NOT parse raw image bytes, write Transactions, move prices, or execute trades.
- `capital_lineage/copy_only_e2e.py` composes existing Phase 4 `MemoryShadowStore` preview with existing `CopyOnlyLineageWriter`. Strict exact schema, unique canonical Source ID, Data Checks, Core/Shadow Checks, account/asset/action/qty/fee/price/receipt consistency, Google date serial normalization, offset-aware event time, missing broker proof fail closed, structured lot/allocation typed `CellChange` plans and an explicit protected-canonical-fingerprint recheck immediately before any copy-only write, source-replay no-op.
- A distinct, independent authenticated **broker verifier** remains an injected requirement; none is deployed. All tests use synthetic fixture receipts and a fake verifier. The screenshot alone is not proof that cash is settled or available.
- `tests/capital_lineage/test_phase7_copy_only_e2e.py` covers 16 synthetic E2E scenarios. No Production Google Sheets writes or scheduled runtime. Previous connected full-row copy rollback/reconciliation was separately verified in Phase 6; Phase 7 is not automatically executed against the live workbook.
- **Remaining Production gates:** trusted broker receipt/settlement/FX verifier, actual screenshot ingestion integration, server-side Google Sheets concurrency/CAS and write recovery design, independently supported real newly posted Dime trade and **specific scoped first-write approval**. User-waived real Production restore drill remains `SKIPPED_BY_USER_NOT_VERIFIED` (not PASS). `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF.


## 2026-11-30 — Capital Lineage full-row copy-only integration rehearsal PASS (NOT PRODUCTION)

- Reused the existing owner-only private copy of Investment Portfolio Tracker. **No Production writes.** Verified no data/formula cells existed in `_Capital Lots!A40:Q44` or `_Capital Allocations!A40:P41` before the drill.
- Connected Google Sheets **synthetic full-row** BUY write succeeded (2 lot rows + 2 allocation rows; 90 USD, ฿3,150), followed by a **25% partial SELL** (surviving 67.5 USD/฿2,362.50; 3 returned/profit lots totaling 27.5 USD/฿962.50, all `QUARANTINED_UNRESOLVED`). Exact typed cell readbacks passed.
- Sequential stale-preimage conflict injection was detected; no stale write was attempted. This does NOT prove true concurrent Google Sheets compare-and-swap.
- **All 7 copied fixture rows restored to their initial blank state.** Postflight copy vs Production exact match **6/6** for canonical Transactions, Holdings, Performance, both lineage tables (including the fixture rows), and Checks. Formats/validation preserved.
- Repeatable nine-case `test_copy_full_row_acceptance.py` covers row-level BUY/SELL, proportion and conservation, recovery after partial write, idempotent no-op, stale preimage, unknown third-party edit, non-finite values, and no invented `AVAILABLE` cash; offline CI required.
- **NO-GO unchanged:** this does not wire the Phase 4 processor to real Google Sheets, authenticate Dime broker evidence or prove atomic server-side CAS/recovery. No new verified production trade; actual Production recovery drill `SKIPPED_BY_USER_NOT_VERIFIED`. `auto_trade=false`, `portfolio_mutation=false`; Shadow Automation OFF.


## 2026-11-30 — Capital Lineage COPY-ONLY Sheets adapter and private copy rollback rehearsal (NOT ACTIVATED)

- **New code:** `capital_lineage/copy_only_sheet_writer.py` is a dependency-injected, code-level **copy-only** Google Sheets `updateCells` writer for the existing `_Capital Lots` and `_Capital Allocations` tab data ranges. It checks copied workbook title/ID, sheet IDs, typed exact `userEnteredValue` preimages twice, target readback and protected-fingerprint parity; on known partial failure restores only expected values and stops on unexpected concurrent edits. No live Production adapter or automatic trigger.
- **Actual connected COPY-only evidence:** a newly created owner-only private Workbook copy (distinct from Production) was verified against all six source data/control ranges. `_Capital Lots!Q40` and `_Capital Allocations!P40` were blank Notes cells. The interrupted single-tab write → exact restoration drill passed; a two-tab batchUpdate → exact readback → restore of both Notes cells also passed, retaining original formatting. **Only the copy was modified**, not the Production workbook.
- **Limited scope:** this is a two-cell Notes-only Recovery Drill, not an authenticated full transaction/lot update or a production-level atomic rollback guarantee. The Python module has an injected transport interface; it is not wired to the native Google Sheets connector and cannot access an arbitrary live workbook with shipped credentials. Google Sheets has no proven per-cell compare-and-swap in this design.
- **Production remains NO-GO:** 31 canonical Transactions through SRC-0031, 27 lots, 0 AVAILABLE, 4 quarantined, 24 allocations, Core + Shadow Checks OK. No new broker settlement/FX/source receipt exists in this workflow. No live sheet data writes, Supabase/Edge/Cron, accounting/price or trading actions. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF.
- **Waiver retained:** testing data recovery on **Production** itself was skipped at the user's request, `SKIPPED_BY_USER_NOT_VERIFIED` (not PASS). Code-level copy allowlists are not server-side OAuth restrictions. Specific first-live-write approval and trusted broker evidence remain prerequisites.


## 2026-11-30 — Capital Lineage Phase 6 READ-ONLY NO-GO preflight; NOT activated

- Phase 1–5 merged through Phase 5 PR #142. All 64 Capital Lineage unit/acceptance tests passed at Phase 5 CI; these were fixture-level tests and **not Production write certification**.
- New pure Phase 6 `activation_preflight.py` and existing `docs/CAPITAL_LINEAGE.md` operation checklist can validate a **read-only snapshot**, preview with an in-memory clone, and emit a minimal deterministic audit receipt. **Hardcoded Production activation BLOCKED**; no Google Sheets write adapter or automatic trigger.
- Latest Production Tracker inspected read-only: 31 unique canonical Transactions (through SRC-0031), 27 lots, 24 allocations, **zero AVAILABLE lots**, 4 quarantined unresolved lots, core + Shadow Checks OK. Only Best +฿10,000 on 2026-09-03 is an explicit Performance contribution; the `ALL` duplicate is a rollup, not separate money. **No new fully evidenced trade is available for a certified live dry-run/write.**
- User expressly waived the **actual Production data-recovery drill**, not the requirement for a safe adapter and independent backup/recovery safeguards. Waiver stays `SKIPPED_BY_USER_NOT_VERIFIED` and must not be reported as PASS.
- Phase 6 live on-demand mutation **NOT ACTIVATED**. Requires separate broker receipt authentication, Google Sheets date normalization, copy-workbook recovery rehearsal, code-reviewed two-tab read/write/readback/concurrency design, independent live supported trade and specific first-write authorization.
- No live Google Sheets edits, Supabase/Cron/Edge changes, trader orders or pricing/accounting changes; `auto_trade=false`, `portfolio_mutation=false`. Shadow Automation OFF.


## 2026-11-30 — Capital Lineage Phase 5 isolated acceptance; live recovery drill SKIPPED BY USER

- Phase 2 PR #139, Phase 3 PR #140 and Phase 4 PR #141 were merged into GitHub `main` with all corresponding isolated CI passing. No production processor or on-demand Google Sheets write adapter was deployed.
- Phase 5 adds 10 end-to-end `MemoryShadowStore` acceptance cases (evidenced contribution + BUY, sale → quarantined returned principal/profit → independently simulated settlement → BUY, partial/full SELL, losses, repeat idempotency, cross-account/currency/FX, withdrawal cash shortfall, backdated correction, injection of write/readback failure, and canonical accounting immutability).
- **Explicit user waiver:** skip the **real Production workbook recovery test**. Record as `SKIPPED_BY_USER_NOT_VERIFIED`; it is not a passing test and does not establish safe real-Google-Sheets rollback, atomic multi-tab updates or concurrent processing.
- **Release gate:** implementation of a live adapter, independent broker evidence authentication, precise timestamp normalization, safe production backup/recovery design and separate activation approval are still required before ANY live Capital Lineage writes. Phase 5 is offline-only and cannot satisfy Production readiness. No new Supabase, Cron, Edge, tables, broker orders or Google Sheets accounting writes.
- `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF.


## 2026-11-30 — Capital Lineage Phase 4 fixture-only processor PR (NOT DEPLOYED)

- **Dependencies merged:** Phase 2 PR #139 and Phase 3 PR #140 are merged into `main`. Only isolated math/tests/docs were merged; no Production Sheets or runtime activation.
- **Phase 4 source:** `capital_lineage/shadow_processor.py` supports an in-memory read → validate canonical Source ID/account/asset/currency/ledger → calculate BUY/SELL → atomic two-tab fixture write → readback → fixture rollback path. Source ID + digest marker for idempotent no-op; conflicting evidence, backdated trades, missing authoritative accounting or cash proof stop/pending.
- **Caution:** this is a `MemoryShadowStore` implementation only; no live Google Sheets adapter, independent broker receipt authentication, external flow conversion processor, production atomic/rollback/write-readback capability or automated on-demand trigger. Sales create `QUARANTINED_UNRESOLVED` attribution lots until independently proved settled; nothing is promoted to available cash automatically.
- **Live production:** current Tracker remains read-only in this phase; existing documented Phase 1 baseline includes 31 Transactions, 27 lots, 24 allocations, no available lots. Core accounting and Shadow checks retain their independent authority.
- **Safety:** no production accounting/price writes, Supabase objects, Edge, Cron, dashboards or trades; `auto_trade=false`, `portfolio_mutation=false`. Phase 5 acceptance and Phase 6 activation still require their gates and separate production approval.


## 2026-11-30 — Capital Lineage Phase 3 isolated verified-funding policy (STACKED PR; NOT PRODUCTION)

- Phase 2 PR #139 remains **open**, all three of its GitHub CI workflows succeeded. Phase 3 is implemented **as a separate branch stacked on PR #139**, not merged or activated.
- Offline-only `capital_lineage/funding_allocation.py`: independently evidenced exact-amount source links first, then verified available same-account/native-currency cash lots in UTC-timestamp/Lot-ID FIFO order. All-or-nothing pending for missing/ambiguous cash, unverified chronology, missing conversion proof, invalid source origin, duplicate IDs, shortfall or cross-account/currency links.
- Actual live Tracker readback: 31 canonical transactions, 27 capital lots, 24 allocations, **0 AVAILABLE lots**, 4 quarantined historical CRWD lots, core and Shadow Checks OK. `Performance` Best ฿10,000 external contribution is documented, but the date alone does not certify intraday USD conversion, settlement or available cash.
- Local fixtures demonstrate the policy, but the calculator does **not** authenticate supplied cash receipts or persist attribution; before any live Phase 4 call the processor must independently establish account/currency, time and activity reconciled evidence, then verify Source ID idempotency and readback. No live cash is claimed.
- No Google Sheet production edits, accounting/price mutations, new Supabase objects, Cron, Edge, dashboards or trade execution. `auto_trade=false`; `portfolio_mutation=false`; Shadow automation disabled. Phase 4–6 pending explicit later gates.


## 2026-11-30 — Capital Lineage Phase 2 Partial SELL isolated calculation PASS (PR only, NOT DEPLOYED)

- **Live read-only preflight:** latest main @ `34eda59f19a2655b274b5fcb0d5bf565b9369cac` (Phase 1 PR #138); authoritative `docs/CAPITAL_LINEAGE.md`, `contracts/capital-lineage-contract.yaml`, `docs/CURRENT_STATUS.md` and price-only guard documents were read. Live Investment Portfolio Tracker retains **31** Transactions, **27** capital lots, **24** allocations, **15 Open / 1 Closed** holdings, both core/Shadow Checks **OK** and the explicitly evidenced Best **฿10,000** external flow (the `ALL` summary is not counted again).
- **Implementation:** `capital_lineage/partial_sell.py` is a pure offline `Decimal` function: proportional mixed-origin reduction by disposed Cost Basis, returned inherited principal preserving origin classes and origin assets, separate new realized-profit preview attributed to the sold asset, loss haircut based on actual net proceeds, fees via canonical net ledger cash, validated same-account/native-currency FX conservation. Never infer Fresh Capital or available cash. Output is `SHADOW_PREVIEW_ONLY`.
- **Offline test evidence:** `PYTHONPATH=. python -m unittest discover -s tests/capital_lineage -p 'test_*.py' -v` **13/13 PASS**, including partial/full SELL, mixed origins, profit/loss/zero proceeds, native fees, FX-only THB gain, USD vs USDT boundary, invalid/missing inputs and `SRC-0030` historical ledger fixture. The PR includes a limited offline-only GitHub Actions unit-test workflow; this is not a trade or lineage processor trigger.
- **Safety:** no production Google Sheet write, Supabase schema/table/Edge Function/Cron mutation, broker trading, new dashboard, price-service change, or accounting formula change. Existing `Transactions`, `Holdings` quantity/basis/P&L, `Performance` and market-price path remain authoritative. `auto_trade=false`; `portfolio_mutation=false`; Shadow Automation disabled.
- **Next:** Phase 3 independently-evidenced, deterministic cash-lot funding allocation policy; Phase 4 processing, Phase 5 end-to-end acceptance and Phase 6 controlled activation all remain unimplemented. Production activation requires separate explicit approval.


## 2026-11-20 — Capital Lineage v1 Shadow Mode implemented in Investment Portfolio Tracker (NOT AUTOMATED)

- **Scope:** added Capital Lineage & Rebalance Attribution v1 as an analytical layer over the canonical Google Sheet `Transactions` ledger. Existing Holdings quantity, Cost Basis, Realized/Unrealized P&L, Performance history, market prices, FWIOS workers/Cron, and trading settings remain authoritative and unchanged.
- **Reuse-first Sheet surfaces:** no dedicated user-facing Capital tabs remain. Existing `Dashboard` now shows New-Money/Profit-funded cost-basis summaries, `Holdings` shows Capital Mix + Profit From, and `Performance` remains the explicit external-capital-flow source. Only hidden `_Capital Lots` and `_Capital Allocations` remain as the lineage engine. The temporary `Capital Events` and `Capital Dashboard` sheets were removed after UX review.
- **Historical policy:** ambiguous historical funding is explicitly `LEGACY_UNKNOWN`; it is never promoted to Fresh Capital merely because it funded a historical BUY. Unresolved historical returned cash may be quarantined rather than shown as available cash.
- **Verified Fresh Capital evidence:** `Performance` records a Best-account ฿10,000 contribution on 2026-09-03. The reference migration reconciles this against the NVDA SELL → TTWO BUY cash chain in native USD before attributing it as Fresh Capital.
- **Reference validation:** NVDA → TLN (2026-08-31) and NVDA → TTWO (2026-09-03 and 2026-10-07) reconcile in native USD and THB attribution. Current TTWO Cost Basis ฿46,371.76 is attributed approximately as Fresh ฿10,000.01 + recycled NVDA principal ฿20,958.86 + NVDA realized-profit capital ฿15,221.97 + Legacy/Unknown ฿190.91. TLN Cost Basis ฿19,962.36 is similarly reconciled.
- **Postflight:** existing Operational Checks remain OK; baseline Holdings quantities and Cost Basis remain unchanged; Realized P&L remains unchanged. Capital Lineage Shadow Checks were moved into the existing hidden `Checks` tab and independently pass TLN/TTWO attribution, negative-balance, duplicate-ID, cross-account/currency, and external-capital-source checks without blocking core portfolio valuation.
- **Documentation:** separate `contracts/capital-lineage-contract.yaml`, `docs/CAPITAL_LINEAGE.md`, and `docs/CAPITAL_LINEAGE_MIGRATION.md` define the lineage boundary without expanding the price-service contract into portfolio accounting.
- **Not Production automation:** transaction-triggered lot creation/allocation and mixed-origin partial-SELL mutation logic are not enabled yet. Ambiguous future lineage must fail closed. `auto_trade=false` and `portfolio_mutation=false` remain unchanged.

## 2026-11-10 — SEC-first Research MVP implementation started (ISOLATED CODE ONLY, NOT DEPLOYED)

- **User approval:** "งั้นเริ่มดำเนินการ SEC-first Research MVP ได้เลย" expressly authorizes beginning **SEC-first Research MVP implementation** as a separate, limited research proof-of-concept. This approval does **not** authorize all 17 future tables, full provider routing, paid subscriptions, a Production schema migration, a new Edge Worker/Cron, trading or portfolio accounting changes.
- **Scope of implementation PR (not Production):** independent standard-library Python module `research/sec_first_mvp/` and new research-specific contract/workflow; default local SEC JSON offline parsing, optional explicit two-request SEC-only fetch with operator-supplied identifying User-Agent, typed USD US-GAAP 10-K/10-Q evidence extraction, source hash, accession, accepted-at/first-seen timing and quarantine. Offline negative-case tests do **not** hit SEC/Supabase/Sheets.
- **As-of limitations:** original and amended filing data is preserved separately. SEC filed date or fiscal period end does not establish first-public availability; for this offline pilot, an accepted fact must have been observed by FWIOS at or before the requested as-of time. `first_public_at` remains unknown and historical point-in-time backtest is **NOT CERTIFIED**. Older Company Facts accessions outside the recent submissions array are quarantined.
- **No Production writes or fetches:** The MVP code/CI does not dispatch the existing workers or issue automatic SEC provider requests; no new Supabase schema, Edge deploy, Cron, paid credential, canonical price history mutation, `fwios_quota` change, Sheet accounting change or `auto_trade` change. `docs/database/CURRENT.yaml` remains `DB-ARCH-1.0` and planned `DB-ARCH-2.0` remains NOT_DEPLOYED.
- **Further gate:** separately review the 3–5 real-company evidence pilot, optional private persistence and Production deployment/security/rollback before any runtime activation. Existing Crypto #20 / Twelve-only Stock #17→#18 natural E2E and Issue #106 are independent, still pending unless separately verified.


## 2026-11-09 — Provider Strategy v1 APPROVED for design; Multi-Provider Architecture PLANNED ONLY

- **User authorization:** approved FWIOS Provider Strategy v1 and instructed proceeding with Multi-Provider Infrastructure **Architecture Design**. This authorizes documentation/analysis and GitHub documentation PRs only; **no implementation, paid subscription purchase, additional provider credential, live API invocation, schema migrations, new Cron/Worker, portfolio accounting change, or trade** is authorized.
- **Source documents:** `docs/DATA_PROVIDER_STRATEGY_V1.md` and `docs/API_PROVIDER_GUIDE_V1.md` now mark design-only approval. The dated 2026-11-09 Decision Readiness Audit remains historical preapproval risk evidence and its risk gates are retained.
- **Planned design root:** `docs/database/planned/DB-ARCH-2.0/`, explicitly `status: PLANNED` and `production_status: NOT_DEPLOYED`. Separate research/evidence/provider control planes from current `fwios` price-service data and `fwios_quota` price-specific ledger.
- **Read-only baseline:** 2026-11-09 09:11:54 UTC Supabase healthy, PostgreSQL 17.6.1.166, three `fwios` tables, one `fwios_quota` ledger, exactly six active Crons #15–#20, only `price-market-refresh-v1` v14 and `price-sheet-sync-v1` v7 active. No new `fwios_provider`/`fwios_research` structures deployed.
- **Protected constraints:** `contracts/system-contract.yaml` is unchanged and remains the current price-only contract; `docs/database/CURRENT.yaml` remains DB-ARCH-1.0. `fwios.market_observations` append-only history, Sheet Transactions/Holdings quantities/Cost Basis/Manual Overrides, `FWIOS Live Valuation` historical-only, and `auto_trade=false` remain unchanged.
- **Acceptance gates parked:** post-rename Crypto Cron #20 first autonomous E2E and Twelve-only Stock EOD 4/4 + Sheet readback remain `PENDING_SCHEDULED_RUN`; Issue #106 remains OPEN until actual natural evidence. Do not manually invoke workers/providers for E2E proof.
- **Next action after design documentation:** separate review/approval of implementation scope and cost/entitlements. Design approval must never be interpreted as production deployment approval.


## 2026-11-09 — Crypto price Cron name clarified (DEPLOYED; non-destructive)

- **User-approved scope:** Crypto and US stock both retain canonical price history in `fwios.market_observations`; the retired Portfolio Valuation Snapshot is not required and remains historical-only in the Google Sheet. Only clarify misleading operational Crypto Cron naming; no extra portfolio or price-history snapshot pipeline is introduced.
- **Guarded live migration:** `20261109045146_rename_crypto_daily_snapshot_cron_to_price_refresh_v1` replaced `fwios-portfolio-crypto-daily-snapshot` (Cron #14) with `fwios-crypto-price-daily-refresh` (Cron **#20**). Supabase/pg_cron cannot rename a job in place, so a single database migration created a new named job with the **identical command, schedule, owner and target database**, then unscheduled #14 atomically.
- **Postflight 2026-11-09 04:54 UTC:** exactly **6 active jobs** (#15,#16,#17,#18,#19,#20), exactly **one Crypto dispatcher** (new #20; mode `CRYPTO`, schedule `10 21,22 * * *` UTC); original job #14 no longer scheduled. Prior **46** run receipts remain in `cron.job_run_details` under jobid 14, while new receipts will use #20. No worker was invoked manually and the next scheduled Crypto execution is still pending under the new job ID.
- **Canonical observations retained:** CoinGecko **936** price rows and Twelve Data **120** regular-close rows at postflight; no historical price deletion/rewrite. Stock EOD Twelve Data Cron #17 and Sheet Follow-up Cron #18 unchanged; Crypto Sheet Sync #16 unchanged. Old `FWIOS Live Valuation` historical tab remains untouched and not read by Dashboard.
- **No accounting mutations:** Transactions, Holdings quantities, Cost Basis, Manual Overrides, valuation formulas, portfolio accounting and `auto_trade=false` unchanged. `fwios.market_observations` remains the sole canonical price history store; the names `Snapshot` / `EOD` distinguish price collection timing, not a separate Portfolio Snapshot service.
- **Current reference:** Cron ID #20 is the active Crypto price refresh going forward. All earlier references to Cron #14 in historical migrations/previous handoffs refer to the original immutable operational history, not an active job.


## 2026-11-09 — Fixed stale Dashboard portfolio valuation snapshot (PRODUCTION SHEET VERIFIED)

- **User authorization:** fix outdated Investment Portfolio Tracker valuation snapshot before moving on to Multi-Provider Infrastructure.
- **Root cause:** `Dashboard!J6` and `Dashboard!A7` trusted the `Gate=PASS` flag from the **hidden**, inactive `FWIOS Live Valuation` sheet even though its last sync was **2026-10-28T21:20:06Z**. This flag only described historical eligibility and did not check snapshot recency.
- **Remediation (native Google Sheet only):** changed exactly two formulas in `Investment Portfolio Tracker - Chumponphat` (sheet ID `1MUZD_nevvmH3yx972Ep6o8pCRmsdd_IgzSzjD6TPCjw`):
  - `Dashboard!J6` uses `SHEET HOLDINGS` only when `Checks!F12=OK` and all `Open` positions have a positive, numeric computed value in `Holdings!H5:H20`; else reports `BLOCKED`.
  - `Dashboard!A7` sums live `Holdings!H5:H20` for `Open` positions, respecting `Dashboard!J5` account filter (`ALL`, `Best`, `Loan Money`, `Mom`), and returns `#N/A` if `J6=BLOCKED`. No historical snapshot fallback exists in either formula.
- **Verified Google Sheets effective values:** `Dashboard!J6=SHEET HOLDINGS`, `Dashboard!A7=298691.0421118036 THB` (matching `Holdings`), `Checks!F12=OK`, largest holding `NVDA 33.7%`, crypto allocation `36.1%`, concentration `REVIEW`. Old snapshot `336375.337971055 THB` and delta `37684.2958592514 THB` preserved read-only under the hidden historical tab.
- **Data authority:** FWIOS Supabase owns price observations; `Price Data` receives validated prices; Google Sheet `Holdings` owns open quantities and portfolio accounting. The hidden old `FWIOS Live Valuation` snapshot is retained solely as historical evidence, not an active Dashboard source.
- **Safety:** no edit to `Transactions`, `Holdings` quantity/cost formulas, `Price Data`, `_Market_Data`, manual overrides, Supabase, Cron or Workers; `auto_trade=false`. No provider/worker manually invoked. Stock EOD autonomous post-Alpha cutover acceptance remains pending separately.
- **Monitoring caveat:** Dashboard uses existing `Checks!F12` price/operational gates; any stale/blocked or incomplete native price state is deliberately fail-closed. No change was made to the underlying snapshot generation service, which is no longer active.


## 2026-11-09 — Alpha Vantage runtime retirement (DEPLOYED; autonomous E2E pending)

- **User authorization:** explicitly requested production removal of Alpha Vantage on 2026-11-09, separately from the still-pending broad Multi-Provider Infrastructure strategy approval.
- **DONE in Supabase:** guarded migration `20261109040630_retire_alpha_vantage_cron_v1` amended only Cron #17/#18. Job #17 schedules only Twelve Data at 01:55 America/New_York weekdays (DST-safe GMT 05:55/06:55), and job #18 performs Sheet follow-up at 02:10 ET (GMT 06:10/07:10). Both job IDs remain active. No Alpha-scheduled provider calls.
- **DONE GitHub/Edge:** PR #124 merged (commit `547c65b9559dace4f432a00b549878aece72b733`); production `price-market-refresh-v1 v14` is ACTIVE and source-exact to GitHub `main`, removing Alpha fetch/parser/dispatch and `US_STOCK_EOD` mode. Custom server-token authentication remains enabled; JWT verification setting remains unchanged. GitHub price source contract/typecheck CI PASS.
- **Immutable compatibility:** retain historical `ALPHA_VANTAGE_PRICE` market observations, quota receipts, and read-side compatibility. No historical rewrite, deletion, or replay. Do not assume legacy Alpha references in SQL or Sheet validator represent an active API dependency.
- **DONE Vault:** migration `20261109041640_retire_alpha_vantage_vault_credential_v1` deleted precisely the `ALPHA_VANTAGE_API_KEY` secret without reading its plaintext; Twelve credential remains. Postflight Alpha Vault count 0, 97 historical Alpha market observations and 12 historical quota calls preserved, 11 instruments unchanged.
- **Pending acceptance:** Wait for a naturally scheduled Twelve Data 4/4 correct-session EOD batch and subsequent Sheet readback, without any manual provider/worker invocation. Only then consider closing Issue #106 or declaring full autonomous E2E acceptance. The Friday 2026-11-06 EOD is due under the Monday 2026-11-09 01:55 ET schedule, after this read-only verification.
- **Unchanged:** CoinGecko, Frankfurter, Cron #14–16 and #19, Transaction/holdings accounting, Manual Overrides, portfolio values, `auto_trade=false`. The separate stale `FWIOS Live Valuation` snapshot problem remains unresolved.
- The 2026-11-06 handoff and older Alpha production notes below are historical; this newest section governs retirement state.



## 2026-11-06 handoff — FWIOS Data Provider Strategy v1 (RESEARCH / DESIGN ONLY)

### Preflight source-of-truth check

- GitHub default branch is `main`; pre-update baseline head was `29eea0f4180e82ddfa6a85251155496f5d944fe8` (`docs: record USDTHB FX identity production pass (#123)`).
- Re-read current `docs/CURRENT_STATUS.md`, `contracts/system-contract.yaml`, and `docs/PRICE_PIPELINE.md` from `main` before this handoff update.
- Live Supabase was inspected read-only at **2026-11-06 17:01 Asia/Bangkok**. No provider/worker was manually invoked and no production data was written.
- Live price state: **11 instruments + 11 symbols**, **1,149 market observations**, append-only observation guard enabled, Edge Workers remain **price-market-refresh-v1 v13** and **price-sheet-sync-v1 v7**, active Cron IDs **14–19** unchanged.
- Current observation mix: **918 CoinGecko USD LIVE_QUOTE**, **120 Twelve Data USD REGULAR_CLOSE**, **97 Alpha Vantage USD REGULAR_CLOSE**, and **14 Frankfurter THB FX** observations.
- `fwios_quota.api_call_ledger` has **24** rows. Current provider-call outcomes: Twelve Data **16 SUCCESS**; Alpha Vantage **2 SUCCESS, 2 PROVIDER_REJECTED, 4 CANCELED**.
- Alpha Vantage still demonstrates the unresolved daily-limit behavior: the 2026-11-03 and 2026-11-04 EOD batches each reached `ALPHA_VANTAGE_DAILY_RATE_LIMIT` after the first successful symbol, causing undispatched remainder reservations to be canceled. **Issue #106 remains OPEN.**
- Twelve Data fallback has continued to pass naturally without operator intervention. Latest verified run: session **2026-11-05**, MSFT/NVDA/TLN/TTWO all **SUCCESS**, pg_net **#12042 HTTP 200**, `database_writes=4`, `portfolio_writes=0`, `auto_trade=false`. Follow-up Sheet sync pg_net **#12043 HTTP 200** returned `stock_count=4`, `crypto_count=6`, and `sheet_write_readback_verified=true`.
- Latest Stock EOD canonical rows for MSFT/NVDA/TLN/TTWO are all Twelve Data `REGULAR_CLOSE`, USD, session **2026-11-05**, `market_status=CLOSED`, `provenance_status=PASS`.
- Existing contract ownership remains unchanged: Supabase owns canonical market-price observations; the Investment Portfolio Tracker Google Sheet owns Transactions, Holdings quantities, Cost Basis, and portfolio accounting.

### Next task: FWIOS Data Provider Strategy v1

**Do not build Multi-Provider Infrastructure yet.** This phase is research and architecture decision only. No implementation, migration, provider deployment, Cron modification, worker invocation, production write, or portfolio-accounting mutation is authorized by this task.

Research and choose providers for these workloads:

1. S&P 500 Universe / Bulk Screening
2. Portfolio + Watchlist EOD Market Data
3. Fundamentals / Financial Statements / Metrics
4. SEC Filings / Primary Evidence
5. News / Catalysts
6. Crypto
7. FX
8. Backup / Secondary providers

For each candidate provider, compare:

- Coverage
- Free/Paid quota
- Rate limit
- Batch / multi-symbol support
- Cost
- Data freshness
- Historical depth
- Fundamental-data quality
- Reliability
- Licensing / redistribution constraints
- API complexity
- Suitability for approximately 500-stock universe vs 5–50 stock watchlist/portfolio

Required deliverables:

1. Provider comparison matrix
2. Recommended Primary + Fallback per workload
3. Explain which workloads should use bulk providers vs focused providers
4. Decide whether Alpha Vantage should be retired, retained as secondary, or reassigned
5. Estimate daily/monthly API usage and cost for FWIOS
6. Recommend final **Provider Strategy v1**

### 2026-11-06 database documentation versioning restructure — DB-DOC-LAYOUT-2

- Database documentation was reorganized to prevent architecture-version confusion as FWIOS evolves.
- Production architecture remains **DB-ARCH-1.0**; this restructure is **DOC-REV-2** only and made **no production schema/runtime change**.
- Added machine-readable `docs/database/CURRENT.yaml`. AI/human maintainers must read this first; it points to the only mutable verified-production documentation under `docs/database/current/`.
- Added version-separated roots:
  - `docs/database/current/` — verified production mirror;
  - `docs/database/planned/` — design-only future architectures;
  - `docs/database/history/DB-ARCH-X.Y/` — immutable snapshots.
- Archived the original flat DB-DOC-1.0 baseline under `history/DB-ARCH-1.0/`. This is an **ARCHIVED_BASELINE**, not evidence that DB-ARCH-1.0 is retired; DB-ARCH-1.0 is still current production.
- Old root files `DATABASE_ARCHITECTURE.md`, `DATABASE_ERD.md`, `DATA_FLOW.md`, and `TABLE_CATALOG.md` are now compatibility pointers only so existing links continue working without creating duplicate mutable sources.
- Version semantics are now separated:
  - `DB-ARCH-X.Y` = actual production database architecture;
  - Supabase migration version = executed PostgreSQL history;
  - `DOC-REV-N` = documentation-only revision;
  - `DB-DOC-LAYOUT-N` = documentation storage/navigation format.
- Live read-only preflight at **2026-11-06 10:42:14 UTC** still matched the baseline: 3 `fwios` tables, 1 view, 5 `fwios` functions, 1 `fwios_quota` table, 4 quota functions, 6 active Cron jobs, 11 instruments, 11 symbols, 1,149 market observations, and 24 quota-ledger rows. Migration head remains `20261103103747_usdthb_fx_identity_v1`.
- No migration, schema write, Edge deployment, Cron change, provider call, Vault change, Google Sheet accounting change, portfolio mutation, or trading behavior change occurred.

### 2026-11-06 database documentation baseline — DB-DOC-1.0

- Created a text-first, AI-maintainable database documentation set under `docs/database/`: `README.md`, `DATABASE_ARCHITECTURE.md`, `DATABASE_ERD.md`, `DATA_FLOW.md`, `TABLE_CATALOG.md`, `AI_MAINTENANCE_RULES.md`, and `CHANGELOG.md`.
- Baseline was verified against live Supabase **read-only** at **2026-11-06 10:26:42 UTC** before documentation writes.
- Current live application structure documented: **3 `fwios` tables + 1 identity view + 5 `fwios` functions + 1 append-only trigger**, plus **1 `fwios_quota` table + 4 quota functions**.
- Current operational flow documents **6 active pg_cron jobs**, pg_net queue/response receipts, Vault as credential storage, and Edge Functions `price-market-refresh-v1 v13` + `price-sheet-sync-v1 v7`.
- Mermaid/Markdown is the canonical editable diagram representation. Any future PNG/SVG is derived only; AI should update the text source first.
- Maintenance contract: live Supabase is the technical truth; PLANNED objects must never appear as CURRENT; every approved schema upgrade/downgrade must update table catalog, ERD, data flow when affected, changelog, and this handoff after production verification.
- Alpha Vantage is excluded from the future provider strategy, but live runtime constraints/functions that still mention Alpha are documented as legacy transition debt until a separately approved cutover removes them. Historical evidence remains immutable.
- Supabase catalog tooling flags `fwios_quota.api_call_ledger` because RLS is disabled. Direct privilege verification at this baseline found **no schema USAGE** for `anon`, `authenticated`, or `service_role`, and **no direct table grants** to those roles or `PUBLIC`; no RLS/security change was made in this documentation task.
- This was **documentation-only**: no migration, schema write, provider invocation, Edge deployment, Cron change, Vault change, Google Sheet accounting change, portfolio mutation, or trading behavior change.

### 2026-11-06 provider-set revision — Alpha Vantage removed from strategy

- User decision: **Alpha Vantage is removed completely from FWIOS Provider Strategy v1.** It will not be a future primary, fallback, tertiary validator, scheduled dependency, or active Provider Registry member.
- This decision updates future architecture only. The currently deployed price runtime still contains the historical Alpha path until a separately approved implementation/cutover phase removes it safely. Historical observations and receipts remain immutable evidence.
- Provider Strategy was updated in `docs/DATA_PROVIDER_STRATEGY_V1.md`.
- New provider reference document created: `docs/API_PROVIDER_GUIDE_V1.md`.
- The API guide defines provider responsibilities, authentication, endpoint roles, quotas/rate limits, batch behavior, freshness/history, licensing constraints, FWIOS-specific validation rules, and cost baseline for **Massive, Twelve Data, SEC EDGAR, CoinGecko and Frankfurter**.
- Recommended v1 recurring provider cost remains approximately **$29/month** for personal/internal use, driven by Massive Financials & Ratios; current free/public tiers cover the other approved providers under the stated workload assumptions.
- No production provider calls, Supabase schema, Edge Worker, Cron, Vault credential, Google Sheet accounting, portfolio state or trading behavior changed during this documentation update.
- Issue #106 should remain historical/open until the runtime Alpha path is actually removed or superseded in an approved implementation phase; do not close it merely because the strategy document changed.

### Provider Strategy research draft — 2026-11-06

- Research-only Provider Strategy draft is now recorded in `docs/DATA_PROVIDER_STRATEGY_V1.md`.
- Recommended lean stack: Massive for bulk US equity EOD + normalized financials/ratios, Twelve Data for focused 5–50 stock EOD, SEC EDGAR for primary filings/evidence, CoinGecko for Crypto, and Frankfurter for FX. Alpha Vantage is excluded completely from the future provider strategy.
- Estimated recurring provider cost for the lean personal/internal configuration is approximately **$29/month**, driven by Massive Financials & Ratios; other recommended v1 providers can remain on current/free tiers under the stated workload assumptions.
- This is **DRAFT / PENDING USER APPROVAL**. No Multi-Provider Data Infrastructure design or implementation is authorized yet.
- No Supabase schema, Edge Worker, Cron, provider credential, Google Sheet accounting, portfolio state, or trading behavior changed during this research/documentation phase.

### Approval gate

Only after **Provider Strategy v1 is explicitly approved** may the next phase design **Multi-Provider Data Infrastructure v1**, including concepts such as Provider Registry, Capability Registry, Quota/Rate-Limit Policy, API Call Ledger, Raw Provider Data, Normalization, Canonical Data, Validation/Quality, and provider failover.

Until that approval:

- do not implement provider abstractions or new infrastructure;
- do not add or rotate provider keys;
- do not change provider schedules, Cron, workers, database schemas, or canonical price behavior;
- do not manually invoke provider/worker flows to manufacture a PASS;
- keep `auto_trade=false`;
- do not modify Transactions, Holdings quantities, Cost Basis, Manual Overrides, or portfolio accounting.

## 2026-11-03 USD/THB FX identity normalization — Production E2E PASS (PR #121 / #122)

- **Dedicated FX identity is live.** Migration `usdthb_fx_identity_v1` created canonical symbol **`USDTHB`** with `asset_class=FX`, `instrument_type=CURRENCY_PAIR`, venue `FX`, namespace `FX_PAIR`, and primary venue `FRANKFURTER`.
- Canonical identities are now **11 total = 10 held assets + 1 FX support identity**. The Google Sheet holdings universe remains exactly 4 Stocks + 6 Crypto; `USDTHB` is not a portfolio holding.
- The migration did **not rewrite or delete** the 9 historical Frankfurter FX rows that used MSFT as a carrier identity. Those rows remain immutable legacy evidence. Instead, it seeded the latest verified 33.76 USD/THB observation for session 2026-11-02 under the new FX identity with explicit lineage back to the source observation.
- Market Worker **v13** now resolves `USDTHB/FX/FX/FX_PAIR` directly and no longer derives the FX instrument from whichever historical FX row is latest. Sheet Worker **v7** accepts only the canonical `USDTHB` FX identity for the current FX rate.
- Dry-run receipts: pg_net **#12019 HTTP 200** for FX with `fx_symbol=USDTHB`, `database_writes=0`; **#12020 HTTP 200** for Sheet with 10 assets, 6 Crypto, 4 Stocks and zero writes.
- Live verification: pg_net **#12021 HTTP 200** wrote one new Frankfurter FX observation under `USDTHB` at **33.76**, session 2026-11-02; legacy MSFT-carried FX rows remained **9**. pg_net **#12022 HTTP 200** then completed Google Sheet sync with `sheet_write_readback_verified=true`, `database_writes=0`, and `auto_trade=false`.
- Live state after verification: **1,116 market observations**, **2 normalized USDTHB FX observations**, **9 immutable legacy MSFT-carried FX observations**, append-only trigger enabled, active Cron IDs **14–19** unchanged.
- Production regression is now **50/50 PASS**. A syntax defect in the newly extended read-only regression assertion was caught before worker deployment, fixed in PR #122, and the corrected suite passed both before and after the live E2E verification.
- No Transactions, Holdings quantities, Cost Basis, Manual Overrides or portfolio-accounting rows were mutated; automatic trading remains disabled.

## 2026-11-03 targeted market-observation cleanup — Production PASS (PR #119)

- **User-authorized targeted cleanup completed:** permanently removed exactly **12,462** retired `COINGECKO / LIVE_QUOTE / THB` observations. This was a source/currency-specific legacy cleanup, **not age-based retention**.
- `fwios.market_observations` decreased **13,576 → 1,114 rows**. Postflight preserved exactly **900 CoinGecko Crypto USD**, **205 Alpha/Twelve Stock EOD USD**, and **9 Frankfurter USD/THB FX** observations.
- The migration held an exclusive lock only for the guarded delete window, disabled only the named append-only trigger, restored it before commit, and failed closed unless the target count was exactly 12,462.
- The migration snapshotted all 10 current native-USD price reads before and after and required an exact match on price, status, provider, session, observation UUID and quote kind. Current price behavior therefore remained unchanged.
- Live postflight: legacy CoinGecko THB rows **0**, append-only trigger enabled, active Cron IDs **14–19** unchanged, and migration history contains `purge_legacy_coingecko_thb_v1`.
- No age-based retention was added to canonical price history. Active-architecture price observations remain append-only and retained; any future targeted retirement requires explicit authorization plus a guarded migration.
- Relation allocation is still about **19 MB** immediately after deletion because PostgreSQL does not shrink the relation file on ordinary DELETE. No `VACUUM FULL` was introduced; free space can be reused by PostgreSQL without a blocking table rewrite.
- **Known data-model debt:** current Frankfurter USD/THB FX rows are associated with the MSFT instrument UUID as a carrier identity. Runtime filtering still reads them correctly by FX type/currency, but the identity is semantically wrong and should be normalized in a separate guarded migration before any future FX-history cleanup.

## 2026-11-03 pg_net HTTP receipt retention — BUILT-IN 6H / no custom cleanup

- **Decision:** keep Supabase/pg_net built-in response retention at the current **6 hours** and do **not** add another cleanup Cron for `net._http_response`.
- Live preflight: pg_net **0.20.4**, `pg_net.ttl = 6 hours` from the default source, response table is **UNLOGGED**, request queue is empty, and the current response window contains **6 rows / 278,528 bytes total relation size**.
- The oldest live response was about **5h48m** old and there were **0 rows older than 6 hours**, confirming the built-in worker is already pruning expired responses during normal request processing.
- Current six-response sample: **5 HTTP 2xx**, **1 HTTP 503**, **0 timeouts**, **0 pg_net error rows**. The 503 is the already-documented Alpha Vantage EOD failure receipt; current Twelve fallback and Sheet follow-up receipts are HTTP 200.
- `net._http_response` is an **ephemeral diagnostic buffer, not durable audit history**. Historical response IDs recorded in this document are production receipts observed at the time, but the live rows are expected to disappear after the pg_net TTL.
- Project `postgres` currently lacks permission to `SET pg_net.ttl`. Supabase documents that changing this parameter is a system-level operation and may require Support-granted parameter privilege plus a pg_net worker restart.
- Keep the default 6h for now because storage pressure is negligible and duplicate cleanup would add unnecessary operational complexity. If next-day incident investigation later proves 6h insufficient, prefer either a Support-approved TTL extension (for example 24h) or a separate redacted durable run-receipt design rather than modifying the pg_net system table directly.
- No Supabase schema, Cron, Edge Worker, Vault, Google Sheet, quota-ledger, canonical price history or trading behavior changed in this inspection.

## 2026-11-03 quota-ledger retention decision — RETAIN / no automatic prune

- **Decision:** `fwios_quota.api_call_ledger` is retained indefinitely for now; no scheduled DELETE/retention Cron is added.
- Live preflight found only **4 rows / 64 KiB total relation size**, all from one successful Twelve Data batch for session 2026-11-02. There are **0 unresolved calls**, **0 active cooldowns**, and no rows older than 30/90/180/365 days.
- The quota algorithm itself reads only the recent **60-second** and **24-hour** windows plus active `blocked_until`, but the table also provides durable provider-call audit evidence and enforces deterministic old-session duplicate protection through batch identity.
- Current deterministic batch IDs use `EOD_V1:<provider>:<session_date>`. Deleting old ledger rows would eventually allow an old batch identity to be reserved again, weakening that protection even though the canonical price history remains append-only.
- Measured average row size is about **168 bytes**. At four provider-call rows per normal stock session this is roughly **1,008 rows/year**; even a conservative two-provider worst case is about **2,016 rows/year** and ~0.34 MB/year of raw tuple payload before indexes. Storage pressure does not justify destructive retention now.
- Any future purge must first redesign or preserve permanent batch/idempotency evidence, then re-evaluate audit requirements. This decision does not change the 24-hour quota calculation, provider limits, credentials, price data, Cron jobs, Google Sheet accounting or trading behavior.

## 2026-11-03 operational log retention — Production PASS (PR #115)

- **30-day pg_cron retention is live.** Migration `cron_job_run_details_retention_v1` created Cron **#19 `fwios-cron-run-details-retention-v1`** at **03:15 GMT daily (10:15 Asia/Bangkok)**.
- Retention deletes only rows where `end_time < now() - interval '30 days'`. Runs with no `end_time` are retained, so active/incomplete-run diagnostics fail safe rather than being pruned.
- Production postflight immediately after migration: **109 → 109** `cron.job_run_details` rows, **0** eligible rows older than 30 days, **0** running rows, **0** rows with null `end_time`. Existing jobs **14–18 were unchanged**; active Cron inventory is now five price-service jobs plus one maintenance job.
- Preflight verified Supabase Postgres **17.6**, pg_cron **1.6.4**, cron timezone **GMT**, DELETE privilege for the migration role, and no prior cleanup/retention job. GitHub PR #115 CI passed Python contract tests, Deno typecheck, Twelve EOD guard tests and isolated PostgreSQL quota concurrency tests before merge.
- After the earlier 19,004-row cleanup, `cron.job_run_details` still had about **14.9 MB** allocated despite only 109 live tuples; autovacuum completed with **0 dead tuples**. No `VACUUM FULL` or table rewrite was added because the goal is to prevent regrowth without introducing unnecessary locking.
- This retention policy applies only to disposable pg_cron operational receipts. It **does not apply to `fwios.market_observations`** and does not change `fwios_quota.api_call_ledger`, provider credentials, Edge Functions, Google Sheet holdings/accounting, or automatic trading.

## 2026-11-03 session handoff — ready for new chat

### Completed in this session
- Production price pipeline upgraded and verified with **Alpha Vantage primary + Twelve Data EOD fallback**. PR #112 merged to `main`; current Stock EOD fallback is live and fail-closed.
- Verified live Twelve Data batch for **2026-11-02**: MSFT 507.12, NVDA 202.059998, TLN 332.98999, TTWO 192.10001 USD; Collector and Google Sheet readback both passed.
- Existing Cron jobs retained. Stock flow: Alpha at **19:00 New York**, Twelve fallback at **01:55 next New York weekday**, Sheet follow-up at **02:10**.
- Private `fwios_quota` quota ledger is active for provider-call reservation/accounting; current quota guard and concurrency tests pass.
- Legacy database cleanup completed in Production and merged via PR #113:
  - deleted **5,113** retired provider observations;
  - deleted **19,004** run-history rows from retired Cron jobs;
  - removed stale `TWELVE_DATA_QUOTE` read support;
  - dropped unused `fwios.market_observation_type_v1(text,text)`;
  - removed unused `fwios.instruments.legacy_seed_key` and its unique constraint/index.
- Current canonical state after cleanup: **3 `fwios` tables, 1 identity view, 5 `fwios` functions, 13,576 market observations, 10 current assets, 5 active Cron jobs**. Append-only observation trigger remains enabled.
- Production regression after cleanup: **48/48 PASS**. Current price reads for all 10 assets were preserved exactly through the cleanup.
- No automatic trading and no direct writes to Transactions, Cost Basis, Holdings quantities, Manual Overrides, or portfolio accounting.

### Current schemas that matter
- `fwios`: canonical instrument identity + price observations/read model.
- `fwios_quota`: operational API quota ledger.
- `cron`: current scheduled jobs and run receipts.
- `net`: pg_net HTTP dispatch/response receipts.
- `vault`: API keys and service credentials.
- Supabase-managed schemas such as `auth`, `storage`, `realtime`, `extensions`, `graphql_public`, and `supabase_migrations` are platform infrastructure and should not be treated as FWIOS legacy data.

### Recommended next task for the next chat
No immediate structural cleanup is required.
- Monitor the next natural FX Cron + Sheet sync cycle to confirm the recurring path continues writing/reading the canonical `USDTHB` identity without intervention.
- Keep the 9 MSFT-carried FX rows as immutable legacy evidence; do not rewrite or delete them merely to make history visually uniform.
- Operational retention remains settled: Cron receipts 30 days, pg_net responses 6 hours, quota ledger retained, active market history not age-pruned.
- Any future market-history retirement should remain source/semantics-specific and explicitly authorized, never age-based by default.

### New-chat starting point
Read, in order:
1. `docs/CURRENT_STATUS.md`
2. `contracts/system-contract.yaml`
3. `docs/PRICE_PIPELINE.md`
4. current GitHub `main`
5. live Supabase state before any write

The next chat should treat this section as the latest handoff unless newer production receipts are added above it.



## 2026-11-03 legacy database cleanup — Production PASS (PR #113)

- **User-authorized permanent cleanup applied:** removed **5,113** retired `fwios.market_observations` rows from providers no longer produced by the live pipeline: `TWELVE_DATA_FX` 2,572, `TWELVE_DATA_QUOTE` 2,486, `FWIOS_DAILY_CLOSE_SYNC` 40, `GOOGLE_SHEETS_MARKET_SEED` 10, `TWELVE_DATA_DAILY_CLOSE_FALLBACK` 3, `StockAnalysis` 1 and `Yahoo Finance` 1. Canonical observations decreased **18,689 → 13,576**; all 10 held instruments still retain linked price history.
- **Read-model retirement:** removed stale Stock live-quote support for `TWELVE_DATA_QUOTE` from `pr5_native_usd_price_shadow_v1`. The migration snapshot the exact price/status/provider/session/observation UUID for all 10 current assets before and after this code change and failed closed on any difference. Post-cleanup reads are unchanged: crypto remains CoinGecko and Stock remains Twelve Data/Alpha verified EOD.
- **Schema cleanup:** dropped unused `fwios.market_observation_type_v1(text,text)`; `fwios` now has **5 functions**. Removed unused `fwios.instruments.legacy_seed_key` and its unique constraint/index. `entity_id` and `metadata.retired_entity` were deliberately retained because `v_instrument_identity_current` still uses them.
- **Cron history cleanup:** deleted **19,004** `cron.job_run_details` rows belonging to retired Cron IDs. Current jobs 14–18 remain active and their **109** current run receipts are retained. Supabase documents that pg_cron does not automatically prune historical run details and recommends cleaning unnecessary rows.
- **Safety/verification:** the append-only observation trigger was disabled only inside an exclusive-lock deletion window and restored before commit. No `CASCADE`, no current Provider/API key/Cron/Edge Function changes, no Google Sheet or portfolio accounting mutation. Postflight: retired provider rows=0, retired Cron logs=0, active Cron jobs=5, legacy seed column=0, append-only trigger enabled=1. Production regression expanded and passed **48/48**.


## 2026-11-03 production E2E PASS — Twelve Data unadjusted EOD fallback + Quota Guard (PR #112)

- **Live integration:** Authenticated post-New York-midnight Twelve Data fallback ran via Cron #17 at **01:55 EST** (**13:55 Bangkok**) on 2026-11-03. pg_net response **#12017 HTTP 200**: `mode=TWELVE_STOCK_EOD_FALLBACK`, `asset_count=4`, `session_date=2026-11-02`, `provider_requests_attempted=4`, `database_writes=4`, `portfolio_writes=0`, `auto_trade=false`. Four private quota ledger rows show `TWELVE_DATA` `SUCCESS` (one per ticker) with no API key exposure.
- **Verified USD regular close for 2026-11-02:** MSFT **507.12**, NVDA **202.059998**, TLN **332.98999**, TTWO **192.10001**. Source `TWELVE_DATA`, Tier A, `REGULAR_CLOSE`, USD, `market_status=CLOSED`, `provenance_status=PASS`. All four quotes match the requested NY session; validated unadjusted via `adjust=none`.
- **Immutable provenance compatibility fix:** In the first live collector deployment, four `raw_payload` values were JSONB **string scalars** due to accidental double serialization. Price values and row identity were correct, but plain `raw_payload->>` filters could not certify them. **Do not modify/delete these append-only observation rows.** Both Collector and Sheet Sync now decode only on read using `CASE WHEN jsonb_typeof(raw_payload)='string' THEN (raw_payload #>> '{}')::jsonb ELSE raw_payload END`, and still require exact provider, source tier, session, close kind and adjustment. The updated Collector writes future EOD metadata using SQL `jsonb_build_object` to ensure typed JSONB objects. This fix is live in Market Worker **v12** and Sheet Worker **v6**.
- **Google Sheet end-to-end:** Cron #18 fired at **02:10 EST** (**14:10 Bangkok**). pg_net **#12018 HTTP 200**, `stock_count=4`, `crypto_count=6`, `asset_count=10`, `sheet_write_readback_verified=true`, `database_writes=0`. Live `Investment Portfolio Tracker - Chumponphat` `_Market_Data` readback verified exactly the four prices, `provider=TWELVE_DATA`, `status=LAST_CLOSE`, 2026-11-02 session and canonical observation UUIDs; `Price Data` audit notes also show Twelve Data and 2026-11-02. Open Holdings quantities unchanged; calculated USD/THB values and P&L updated by existing formulas as intended.
- **Recurring schedule:** Existing **5** active Cron jobs retained. Cron #17 invokes Alpha Vantage at 19:00 New York weekdays and Twelve Data fallback at **01:55 on next New York weekday** only if the intended EOD session is not already certified. Cron #18 runs Sheet follow-ups at 19:30 and **02:10** New York weekdays. New York wall-clock guards protect daylight savings. Saturday/Sunday runs are skipped; a Friday close is eligible for Twelve historical EOD on the following Monday at 01:55 New York time.
- **Safety:** Private `fwios_quota.api_call_ledger` separate from the three canonical price tables; 4 provider successes in this batch, atomic reservation and no concurrent duplicate dispatch; fail closed for incomplete/mixed or wrong-session EOD. No Trades, Transactions, Cost Basis, Holdings quantities, or Portfolio Accounting data writes by Collector or Sync, `auto_trade=false`. GitHub CI Python contracts, 8 fixture-based Deno EOD tests, 5 PostgreSQL quota/concurrency integration tests and Deno typecheck passed. Production SQL regression using fallback-aware Cron assertions **44/44 PASS**.
- **Remaining issue:** Alpha Vantage's shared key still has an unresolved daily-limit classification (Issue #106); this does **not** prevent verified Twelve Data fallback now. Continue monitoring provider quota, future sessions and missed Cron/Sheet runs. The old standalone no-write probe was blocked, but an **authorized actual live read/write Price-only EOD run** now independently proves Twelve key entitlement and bar response.

## Historical receipts below (superseded by the verified E2E status above)

## 2026-11-03 production fix — provider diagnostics and STALE stock Sheet metadata (PR #111)

- **Code and deployment:** PR #111 merged, GitHub CI Python contract tests and Deno typecheck PASS. Live `price-market-refresh-v1` **v8** and `price-sheet-sync-v1` **v4**, runtime source matches `main`; 2 Edge workers only, 5 Crons still active. No migration, schema/cron/legacy/backend/trading changes.
- **Provider diagnosis (actual post-close retry):** After quota-free preflights HTTP 200 (#12013 collector with `provider_requests_attempted=0`; #12014 sync with `stale_status_candidates=4`), a single controlled real US EOD retry returned **HTTP 503** (#12015) `ALPHA_VANTAGE_DAILY_RATE_LIMIT_SYMBOL_NVDA_ATTEMPT_2`. The MSFT response passed source validation, but NVDA (second provider attempt) rejected; **zero** new Stock EOD records committed because the existing 4-of-4 atomic write remains intact. This confirms provider-side daily-limit-classified response, not who else used the key. The parser now distinguishes daily/frequency, key/plan, non-JSON and unexpected response shape with safe error codes; it does not reveal the API key, URL, or raw payload.
- **Google Sheet metadata reconciliation:** Worker #12016 **HTTP 200** `stale_status_updated=4`, `stock_count=0`, `sheet_write_readback_verified=true`. `_Market_Data!F6,F7,F9,F10` changed **LAST_CLOSE → STALE** only, after verified observation ID/provider/type/price lineage. `Price Data` audit messages now show **STALE** for MSFT/NVDA/TLN/TTWO (all 2026-10-28). Price USD `_Market_Data!D`, observation IDs `I`, valuation eligibility `O` and `Price Data` numeric prices unchanged. **Column O remains true intentionally to avoid altering existing Portfolio valuation formulas**; this is a visual status correction, not a valuation eligibility cutover.
- **Postflight:** held Stock quantities and numeric P&L snapshot matched baseline, Crypto 6/6 `FRESH`, USDTHB **33.76**, 10 instruments, 18,685 observations, 5 active Crons, append-only guard enabled, SQL regression **44/44 PASS**, and **0** certified Stock EOD observations for 2026-11-02. No changes to Transactions, Cost Basis, Holdings or Portfolio Accounting.
- **Open blocker (#106):** Provider key still hits a daily limit at the second request during a 4-symbol run; shared key usage external to current Worker remains unmeasured. Do not claim US Stock EOD E2E PASS until genuine HTTP 200 collector `database_writes=4`, session-matched certified close rows 4/4, and follow-up HTTP 200 Sheet `stock_count=4`. Consider dedicated API key/account plan only after provider-side usage/entitlement investigation; no automatic repeated retries.


## 2026-10-31 production remediation — EOD API quota protection (PR #110)

- **Root operational blocker remains:** first natural held-US-stock Cron #17 at 2026-10-30 19:00 America/New_York dispatched, but **actual** `net._http_response` #12000 was HTTP **503** with `ALPHA_VANTAGE_DAILY_RATE_LIMIT`. Cron #18 at 19:30 ET returned HTTP **200** (#12001) but `stock_count=0` — **US Stock EOD E2E FAIL**, despite successful dispatch and crypto sync.
- **Fix merged & deployed:** PR #110 merged to `main`, `price-market-refresh-v1` **v5** deployed 2026-10-31 Asia/Bangkok. When the exact current NY session already has certified `price_only_stock_eod` closes for all OPEN-held stock symbols, skip Alpha Vantage entirely; any partial certified set fails closed with zero requests; `US_STOCK_EOD dry_run=true` is now a **quota-free structural preflight** and cannot prove provider availability. HTTP 429 is explicitly sanitized as `ALPHA_VANTAGE_RATE_LIMIT`.
- **Safe production smoke:** `net._http_response` #12002 HTTP **200** `US_MARKET_WEEKEND`, `database_writes=0`, `portfolio_writes=0`, `auto_trade=false`; this did **not** query Alpha Vantage. GitHub CI Python contract tests + Deno typecheck **PASS**; post-deploy SQL regression **44/44 PASS**.
- **Postflight:** 10 instruments, 10 symbol mappings, **18,666** market observations, append-only trigger enabled, all five Crons active, only two Edge workers. Google Sheet `_Market_Data` and `Price Data` still preserve old Stock session **2026-10-28** for MSFT/NVDA/TLN/TTWO; latest USDTHB **33.73**, Holdings OPEN stocks intact, no portfolio accounting writes or Sheet modifications by this remediation.
- **Unresolved external dependency:** Alpha Vantage free key limits 25/day **shared across callers**. Current credentials were already present since 2026-09-11; FWIOS only has one scheduled stock EOD collector daily and cannot infer external key usage or reset a provider quota. A fresh dedicated/key-plan with sufficient quota may be necessary (store only in Vault; never include key in repo/logs). Do not claim EOD success until a real eligible market session returns Collector HTTP 200, `database_writes=4`, 4 current-session certified observations and Sheet Sync HTTP 200 with `stock_count=4`. Next expected US session 2026-11-02; post-DST Bangkok times 2026-11-03 **07:00 collector / 07:30 sync**. Issue #106 remains open.


**Latest 2026-10-30 cleanup receipt:** User authorized permanent deletion of 60 US Stock identities not OPEN-held in Google Sheet and their **1,789** associated price observations. Migration `purge_unheld_60_us_stocks_and_observations_v1` completed in a transaction; stock/crypto remaining: **4/6** (10 instrument identities, 10 symbol mappings). 20,441 observations before deletion; 18,652 after deletion (18,659 after live E2E refresh). Original append-only trigger re-enabled. Updated SQL test **44/44 PASS**. Crypto+FX write and Google Sheet readback E2E HTTP 200. All 16 deprecated Edge deployments already removed from Supabase by user, verified only two price workers. This historical purge is permanent and no backup of deleted rows was produced by the migration.



Verified 2026-10-30 Asia/Bangkok. **Two Price Edge Workers**, three core `fwios` tables, one identity view, six SQL functions, five active Cron registrations. The old 87-table archive was permanently deleted on user instruction without backup. All 16 retired Edge deployments were deleted manually by the user; live Supabase inventory confirms only the two supported price workers remain.

## Supported scope

CoinGecko native USD Crypto, Alpha Vantage unadjusted US Stock regular close for holdings listed OPEN in Google Sheet (MSFT, NVDA, TLN, TTWO), and Frankfurter USD/THB FX. Prices persist in `fwios.market_observations` and update the Investment Portfolio Tracker `_Market_Data`. Google Sheet alone owns Transactions, Holdings quantities, cost basis, manual overrides and portfolio computations. No scanner, research, valuation, portfolio accounting backend or trading; `auto_trade=false`.

## Deployed workers

- `price-market-refresh-v1` v5 (PR #110): CRYPTO / FX / US_STOCK_EOD collection; USD provider close date must match current New York market session. Nonpositive, stale, mixed or unknown quotes fail closed. Key remains in Supabase Vault.
- `price-sheet-sync-v1` v3: six Crypto rows + FX, and Stock EOD rows **only** when the new observation has certified `price_only_stock_eod` provenance. Old unverified stock rows are protected.

## Active schedules (New York local time; daylight-saving safe)

| Job | Time | Purpose |
| --- | --- | --- |
| #14 | 17:10 daily | Crypto collection |
| #15 | 17:10 weekdays | FX |
| #16 | 17:20 daily | Existing Crypto/FX Sheet sync |
| #17 | 19:00 weekdays | New US Stock EOD collector |
| #18 | 19:30 weekdays | New follow-up Sheet sync |

The EOD job runs 06:00 or 07:00 next morning Bangkok; Sheet follow-up 06:30 or 07:30 depending on US daylight saving. On weekends or US market holidays the collector does not invent a quote.

## Verification and current blocker

- Both workers deployed, jobs #17/#18 active; **first natural 2026-10-30 EOD run failed provider quota (actual HTTP 503 #12000); Sheet follow-up HTTP 200 #12001 but stock_count=0**. See the 2026-10-31 remediation status above.
- Existing Crypto/FX collector dry runs passed HTTP 200 (#11982/#11983). Sheet Worker dry run passed HTTP 200, `crypto_count=6` and `stock_count=0` (#11985).
- Real Sheet Sync after deploy passed HTTP 200 (#11986), six Crypto prices updated, Google Sheet write/readback verified, no portfolio writes. Four historic Stock rows remained unchanged (last close dated 2026-10-28).
- **US Stock EOD is not yet confirmed operational.** The current Alpha Vantage key returned daily quota rejection `ALPHA_VANTAGE_DAILY_RATE_LIMIT` (HTTP 503, #11984). No new Stock observations were inserted. Scheduled job #17 will attempt the next eligible session; success depends on restored shared API quota and current-session source data. Do not claim US stock prices are updating until a full EOD + Sheet cycle returns HTTP 200 and four certified stock rows have refreshed.
- After schedule activation, read-only SQL regression **29/29 PASS**. Supabase security remains fail-closed.

Source: PR #105. To verify post-close run: check `cron.job_run_details` and actual `net._http_response` status for #17/#18, `fwios.market_observations` current session `REGULAR_CLOSE` for all held Stock symbols, and Sheet readback. Cron 'succeeded' alone only indicates dispatch.

## 2026-10-30 permanent three-table price identity cleanup — applied and verified

Applied `reduce_price_identity_to_three_tables_v1` to live Supabase after preflight comparison of the original view and proposed source projection **70/70 matching identities**. `fwios.asset_entities` and `fwios.instrument_identifiers` were retired using RESTRICT after copying all 70 entity records to `fwios.instruments.metadata.retired_entity` and updating the sole identity view. The original `instrument_id`, `instrument_symbols` mappings, `instruments.entity_id` provenance UUIDs, all observation rows and all six price SQL functions are retained. Supabase price schema now has **3 tables** (`instruments`, `instrument_symbols`, `market_observations`) plus **1 view, 6 SQL functions, 5 scheduled Cron jobs**.

Read-only postflight: 70 instrument identities and symbol mappings preserved, **20,434 pre-refresh market observations** preserved with 70 distinct linked instruments, and exact sample name and instrument UUID checks for BTC/ETH/XRP/MSFT/NVDA/TLN/TTWO. Production price-only SQL regression updated to the three-table schema: **36/36 PASS**.

Post-migration direct E2E: `price-market-refresh-v1` CRYPTO (request 11989) HTTP **200**, 6 new live USD Crypto observation writes and zero portfolio writes; FX (11990) HTTP **200**, 1 Frankfurter USD/THB observation and zero portfolio writes. `price-sheet-sync-v1` (11991) HTTP **200**, six Crypto quotes plus shared USD/THB FX written to `_Market_Data`, **write/readback verified**, `stock_count=0`, no database or portfolio writes. Historic unverified Stock rows remain protected. This confirms active core pipeline works with only three SQL tables.

**US Stock EOD provider issue is independent and still open:** The last verified Alpha Vantage dry-run was rate-limited. The scheduled stock job remains registered; no new successful US stock EOD quote was confirmed by this cleanup. Issue #106 tracks EOD provider completion. All 16 inactive Edge deployments were removed by the user and verified absent from Supabase.
