# FWIOS E8.5 — Production Sidecar Manual Read-only Release

**Intent explicitly approved by user on 2026-12-07:** overwrite current Production Sidecar with the Manual ATR(14)/Volume code candidate, accepting that the old endpoint might break and require a later manual repair.

**Safety scope:** Only technical indicators on manual authenticated request. No trading, portfolio accounting, chart drawings, changes to market price workers, Supabase tables, database functions or cron jobs. `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, Shadow Automation OFF and Capital Lineage Production Activation BLOCKED. BOS/CHoCH remain `UNAVAILABLE` until independently verified native engine is merged.

## Release bundle

Directory `e8_5_prod/` contains the full pinned 11-file Sidecar bundle (10 executable/configuration files plus one type declaration) for tool deployment with `verify_jwt=true`, `entrypoint_path="index.ts"`, `import_map_path="deno.json"`.

- `index.ts` differs from E8.2 candidate by **only** passing `true` as the optional final `manualContextEnabled` parameter to the original `handler` call. Retains existing `FWIOS_TA_PROBE_TOKEN` read from Edge runtime secrets, existing JWT platform boundary and integrity diagnostic.
- `sidecar.ts` differs from E8.2 candidate by **only** changing bridge import to `./v6_bridge.mjs`, so all imports are inside the Supabase function bundle.
- `v6_bridge.mjs` and `v6_bridge.d.mts` are exact pinned E8.1 pure adapter sources. All original v6 helper files are byte-identical to E8.2 snapshots.
- `openmarket_consistency.ts` is a **pinned dependency copied from the unmerged Draft PR #158**, Git blob `f2b5bb9216bb26c09ea155d8c201d885a28561be`. It was absent from the `get_edge_function` returned v6 file list despite `visualization_layer.ts` importing it. **Production deployment provenance of this file is not independently proven.** This is a conscious release risk accepted by the user, not a verified dependency chain.

## Preflight and limitations

- E8.2 staged handler synthetic cases 12/12 and E8.3 offline preflight cases 17/17 previously passed. E8.4 authenticated smoke utility 16/16 offline tests passed, but **no actual authenticated live HTTP request** could be made from current Supabase connector because no user JWT and no `FWIOS_TA_PROBE_TOKEN` secret are exposed for invocation.
- The E8.3 fail-closed research preflight will continue to show `RELEASE_BLOCKED` until canonical source dependency, authenticated live smoke and separate release evidence are independently verified. **Never change this source report to PASS to hide missing evidence**. The user's explicit release request is a risk-acceptance decision; it does **not** turn missing evidence into a verified fact.
- E8.5 offline tests only prove code compilation and deterministic mocked provider request behavior. They do not prove live provider networking, platform JWT authentication, a working manual Production route, or safe rollback. Full failure containment/readback must be reported honestly.

## Deployment restrictions and verification

1. Recheck the **live** Supabase project, function name, version and immutable current hash before writing. Expected baseline `technical-analysis-sidecar-v1`, v6, SHA-256 `295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d`, `verify_jwt=true`. STOP on drift.
2. Require release-branch PR CI all SUCCESS, merge candidate to GitHub main, read back exact content, then upload exactly the pinned 11-file bundle to the existing Edge Function with `verify_jwt=true` and no unrelated API modifications.
3. After deployment, read back `get_edge_function` version/status/hash and compare every uploaded file's bytes where returned. Verify the `index.ts` flag and app-probe-token gate remain intact. No automatic retries or rollback.
4. **Do not claim live ATR/Volume verified or usable** without real authorized end-to-end invocation. If no operator JWT/probe secret path, state `PRODUCTION_DEPLOYED_RUNTIME_SMOKE_UNVERIFIED`, and mark full release acceptance pending. Do not invent prices, indicator results or BOS/CHoCH events.

**User-directed skips remain:** Backtest `SKIPPED_BY_USER`, OpenMarket timeout/recovery `SKIPPED_BY_USER_NOT_VERIFIED`, Concurrency `SKIPPED_BY_USER_UNRESOLVED`.
