# Agent Instructions — Asset Price Data Service v1.0.0

## 2026-12-28 Capital Lineage manual-policy boundary

The user separately authorized defining a conditional, human-operated policy for already-posted SELL lineage reconciliation in `contracts/capital-lineage-contract.yaml` and `docs/CAPITAL_LINEAGE.md`. It applies only to an explicitly case-approved manual Google Sheets connector operation on `_Capital Lots` and `_Capital Allocations`, subject to the contract's preflight/readback and quarantine safeguards; it is not a price worker responsibility or automatic activation. No canonical accounting, price service, deployments, Supabase, Cron, broker actions or unattended portfolio mutations are authorized. The existing automated/integrated Capital Lineage writers remain blocked. This is a policy/docs exception, not blanket live-write approval; the older price-only and decommission boundaries remain in force.

## 2026-12-15 Trading decommission boundary

The user authorized retirement of the technical-analysis / drawing runtime. Do not restore its Edge functions, chart schema, roles, Cron, or old workflows from Git history. Keep Price Service and canonical Sheet accounting separate; preserve SEC-first offline research unless separately authorized to remove it. GPT Scheduled Tasks investment research is outside this production repository; do not deploy it here. See decommission/TRADING_RUNTIME_2026_12_15.md.

## 2026-11-10 explicitly authorized isolated SEC Research MVP exception

The user **separately authorized starting SEC-first Research MVP implementation** on 2026-11-10 after planned DB-ARCH-2.0 documentation. This grants **code-only, offline-first research prototyping** exclusively in `research/sec_first_mvp/`, `tests/research/` and a dedicated research contract/workflow. Its read-only SEC HTTP collector is **manual opt-in only**; no provider requests are performed by CI. This is not authorization to expand or repurpose the existing price Edge Functions, Cron, Database, Google Sheet, portfolio-accounting or trading. No research tables/migrations/deployments, public gateway, new API key, paid service, automated research schedule or backtest certification are authorized. Production **remains price-only** and all prohibitions below continue to apply to Production and its existing workers. The new isolated contract is `contracts/sec-first-research-mvp-v0.yaml`; the planned architecture remains NOT_DEPLOYED.


**This contract replaces the old FWIOS investment agent instructions.** Current project purpose: **Crypto + USD/THB FX prices → Supabase → Google Sheet**. Never initiate or revive Stock Discovery, technical screening, thesis research, fair-value calculation, investment decisions, portfolio analytics, stock rankings or automated trading.

## Authority

- **Google Sheets:** authoritative transactions, open holdings, cost basis, portfolio value and formulas. Read open crypto symbols; never copy transactions or Holdings into a Supabase ledger.
- **Supabase:** canonical price/FX observations with provider, timestamps, source identity and validation.
- **GitHub:** source code, active contract, tests and database migration history.
- **Live deployments and readbacks take precedence** over dated docs or draft PRs.

## Allowed work

1. Collect supported native USD CoinGecko crypto prices and a valid USD/THB FX quote; fail closed for missing, malformed, stale or ambiguous inputs.
2. Persist only market price/FX observations in the approved gateway.
3. Write only the designated `_Market_Data` price/FX range and read it back; preserve other Google Sheet tabs and all formulas.
4. Maintain authentication, Vault secrets, source provenance, quota/freshness, service health and regression tests necessary for those features.

## Forbidden work

No research, valuation, decision, thesis, trading, securities discovery, portfolio MTM, portfolio ledger updates, manual price overrides, or future roadmap. No broker orders; `auto_trade=false`. Do not add unrelated scope.

Never commit credentials, service-account JSON or access tokens. Use Vault. Before dropping legacy tables, functions, views, triggers or schedules, inspect live Dependencies and retain price ingestion dependencies; never use blind `CASCADE`. Preserve any uniquely held historical accounting data until Sheet source-ID parity or verified recoverable backup is confirmed.

A manually invoked HTTP 200 does not prove the next scheduled Cron succeeded. Report tests separately: provider → Supabase observation → Sheet write/readback → formula use, plus any active legacy services. Some old Edge slugs are inert 410 tombstones despite their ACTIVE deployment metadata.

Always read `contracts/system-contract.yaml`, `docs/CURRENT_STATUS.md`, and `docs/PRICE_PIPELINE.md` before execution.
