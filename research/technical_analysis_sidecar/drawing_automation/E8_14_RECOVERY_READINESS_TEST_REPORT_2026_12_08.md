# FWIOS E8.14 Recovery Readiness — Adversarial Test Evidence

**Date:** 2026-12-08 (Asia/Bangkok)  
**Decision:** `OFFLINE_TESTS_PASS / PRODUCTION_RECOVERY_NOT_READY / LIVE_WRITER_NO_GO`  
**Scope:** Test code and official CI on feature-branch PR #180, with follow-up test-only Draft PR #185. **No chart/DB/secret/Cron/production deployment or trading writes.**

## Authority and test targets

- Production contract: GitHub main at start `620d70a430b1c6a138925ab113628ee76bb06f22` (E8.16 scope-review docs merged); in particular `E8_16_CLOUD_CHART_SCOPE_REVIEW_AND_CANARY_PLAN.md`, E8.9 `writer.mjs`, and `E8_13_FULL_LOOP_PRODUCTION_RELEASE_GATES.md`.
- Recovery candidate: [PR #180](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/180), head pinned at initial test `5bc672295e4dc722b75fe5260abe458bfa68e1b7`, **Draft, code-only, not in main**. Source files: `journal_model.mjs`, `recovery.mjs` and corresponding tests.
- Adversarial test-only branch: [PR #185](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/185), targeting PR #180's feature branch; newly added `recovery_readiness_adversarial_test.mjs` and GitHub Actions workflow test invocation.
- Test source is **in-memory fake journal and injected read-only chart adapters**; no PostgreSQL durability or live Cloud mutating calls. GitHub Actions runner is an isolated CI runner, not an authorized Production COPY of the private ledger.

## Actual CI execution (fresh run, not inferred from old CI)

GitHub Actions `offline-contract-tests` job ID **147205654520** at PR #185 commit `f5f19e9978abbaa74c292418ab894ce4a2ed47fe`, run 2026-12-08: 

| Run | Tests | Pass | Fail | Meaning |
| --- | ---: | ---: | ---: | --- |
| E8.14 original journal-model and recovery tests | 21 | 21 | 0 | Existing **synthetic** offline behavioral checks |
| New recovery-readiness adversarial cases | 14 | 14 | 0 | Includes 4 **NEGATIVE EVIDENCE** cases that intentionally expose in-memory deficiencies |
| **Total** | **35** | **35** | **0** | **Unit test suite pass, NOT Recovery Readiness PASS** |

Tests execute without GitHub Secrets, network provider invocations, PostgreSQL database, OpenMarket chart mutations or any Production writes.

## Verified positive behavior (bounded to one process / injected fake ports)

1. A single in-memory model grants exactly one claim across 64 racing same-key requests and exactly one across 32 different keys for the same workspace.
2. Expired `PENDING` and `UNKNOWN` states remain in quarantine **while the same in-memory model remains alive**, and refuse automatic same-key/different-key retry.
3. Invalid/stale fence cannot commit once the modeled lease expires.
4. A recovered mark with the correct author, label, anchors and membership yields `MATCH_FOUND_REVIEW_REQUIRED` rather than a durable COMMITTED status or automatic retry; a missing mark stays `QUARANTINED_UNRESOLVED`.
5. Conflicting author/human mark or membership drift yields `STOP_FOR_REVIEW`, without any calls to `chart.add/update/remove`.
6. Passing a non-durable in-memory model to the real recovery reader contract yields `DURABLE_JOURNAL_READER_NOT_VERIFIED` before chart reads.

## Negative evidence (four diagnostic tests PASS when unsafe behavior is reproduced)

| Failure exposed | Observed behavior in **test-only memory model** | Release consequence |
| --- | --- | --- |
| Restart/Crash | A second instance has no record of prior `UNKNOWN` and can claim another event | Fails durable quarantine across process restarts |
| Cross-worker ownership | Independent instances can both acquire the same event and issue the **same fence token** | Fails global atomic unique claim and monotonic fence guarantees |
| Expired `PENDING` abort | `markAborted` succeeds after lease expiry, then lets a different event acquire the workspace; model does not track an irreversible `ADD_DISPATCHED` phase | Could falsely release a workspace after an ambiguous add, if this model were ever used as a real journal; not an acceptable adapter |
| Unverified commit | Direct `markCommitted` accepts a fabricated drawing ID and workspace version from a trusted caller without provider receipt | Database contract alone cannot certify source of ADD success; E8.9 external readback remains mandatory |

**Clarification:** These are *test findings*, not actual Production duplicate drawings, broker activity, or evidence that the current Production system wrote anything. Their corresponding tests pass because they **assert the insufficiency** of this intentionally non-durable prototype.

## Live read-only boundary checked before test

- Supabase `technical-analysis-sidecar-v1`: ACTIVE with unchanged E8.11 bundle checksum `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`, `verify_jwt=true`. The deployment version counter by itself is not source proof.
- OpenMarket `Bff6ymmQ`: version **40**, original 2 drawing IDs **`976c16e352544ff49c156c5a60684c9d`** and **`565194a3873c435e964517d4bb448ada`** unchanged at read-only check.
- Read-only Supabase catalog name filters reported no matching chart/drawing/journal/lease/lock tables and no named chart/BOS/CHoCH Cron. This is a scoped name-filter result, not an exhaustive absence proof.
- Operator's most recent `FWIOS_E815_PROBE_ENABLED` runtime value remains not independently visible via the Supabase connector; keep/verify `false` outside this test.

## Mandatory next tests before any chart writer release

1. **Design and review** a private, persistent, least-privilege PostgreSQL journal+workspace-lease implementation, plus an `ADD_NOT_DISPATCHED`/irreversible dispatch-phase contract; never reinterpret offline memory semantics as durability. Separate approval required before any Production DDL.
2. Test on a genuinely isolated PostgreSQL instance/COPY-only setup: two simultaneous database sessions both racing the same event and different events, expected one global winner; monotonic fence after restart; PENDING/UNKNOWN cannot be released on lease expiry; only proven pre-dispatch abort; stale writer rejected at commit; no automatic resend of ambiguous ADD.
3. Inject lost ACK, timeout after possible server commit, restart between reserve/dispatch/readback and human drawing collision; inspect recovery without automatic add, delete or journal commit; reconcile only through an authorized operator and provider evidence. **No provider-issued idempotency/CAS/immutable operation lookup has been established** for current OpenMarket drawing endpoint.
4. Confirm actual new closed-candle BOS/CHoCH provenance and cloud chart-only identity binding independently, then separately authorize one controlled canary ADD/identity readback. No canary if no eligible genuine event.
5. Keep automation disabled until G1–G7 in E8.16, including secure kill switch, production recovery evidence, manual canary and separately authorized scheduler.

## Go/No-Go verdict

```
OFFLINE_RECOVERY_UNIT_TESTS: PASS_35_OF_35
ADVERSARIAL_NEGATIVE_FINDINGS: 4
SINGLE_PROCESS_MODEL_BEHAVIOR: PASS
REAL_POSTGRES_DURABILITY: NOT_TESTED
TWO_SESSION_CROSS_PROCESS_FENCING: NOT_VERIFIED
PERSISTENCE_AFTER_RESTART: FAIL_IN_IN_MEMORY_REFERENCE_MODEL
UNKNOWN_OUTCOME_AFTER_DISPATCH: BLOCKED
PROVIDER_OPERATION_RECEIPT_AND_CAS: NOT_VERIFIED
LIVE_CLOUD_DRAWING_CANARY: NOT_AUTHORIZED
PRODUCTION_CHART_WRITER: NO_GO
CRON: BLOCKED
auto_trade: false
portfolio_mutation: false
shadow_automation: OFF
capital_lineage_production_activation: BLOCKED
```

A **CI pass is not a Production release gate pass**. This report and test-only PR do not deploy code or approve new Supabase objects.
