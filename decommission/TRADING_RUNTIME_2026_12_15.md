# Trading infrastructure decommission — 2026-12-15 ICT

User-authorized Trading-only decommission, distinct from the retained price and portfolio accounting service. This receipt records the observed live state; it is not a deployment script or a restorable backup.

## Verified production results
- Trading Cron #21 unscheduled, GPT BTC Signal Alerts paused. Cron #15–20 active.
- Four trading-only Edge deployments removed via the user-operated dashboard; live inventory contains only price-market-refresh-v1 v39 and price-sheet-sync-v1 v32.
- Migration 20261215044543 (decommission_trading_chart_internal_restrict): explicitly dropped the two tables and six functions and then the fwios_chart_internal schema, all with RESTRICT. Trading-only trigger/policy objects removed with their tables. No blind CASCADE.
- Migration 20261215044606 (decommission_trading_roles_and_vault): three dedicated chart roles removed, four E820/E841 Vault entries removed. No credential values inspected or copied. Removal of the local copy of a legacy anon JWT is not a global key rotation.
- Independent SQL readback: trading schema absent, chart roles 0, retired Vault entries 0, retained active Cron jobs 6. Price instruments 11, instrument_symbols 11, market_observations 1510, quota ledger 132 and isolated SEC captures 8 unchanged from baseline. No new price run or Sheet write performed; end-to-end portfolio acceptance is pending.
- Real drawing journal: one COMMITTED row; test journal: two COMMITTED and two UNKNOWN rows. Four lease rows, real lease IDLE. Sanitized evidence collected prior to removal; not a full recovery backup. Test UNKNOWN was not retried or recovered.
- PR #219 closed without merge. Pre-cleanup main a592031fc77dcd647750d38e80da2d293de28eca; historical code and SQL remain in Git history. Six legacy SQL source files copied to decommission/trading_history/ for historical reference only, never execute. The price migration directory is untouched.
- OpenMarket workspace and drawings intentionally preserved. Provider-side OpenMarket credential revocation and Edge environment secret deletion not attested; retain GPT connector, revoke only old dedicated runtime credentials after identity verification. Do not rotate shared price or Supabase keys.
- SEC-first isolated research prototype and existing eight SEC captures preserved pending separate decision. No new GPT research tasks yet.

## Safety
auto_trade=false; portfolio_mutation=false for trading/strategy; Shadow Automation OFF; Capital Lineage Production activation BLOCKED. No transaction rows, holdings formulas, price workers, quota or canonical market observations changed by this decommission. Production Recovery Drill remains SKIPPED_BY_USER_NOT_VERIFIED. D5/D6 final end-to-end acceptance and external credential cleanup remain pending. Never revive the retired technical runtime from historical commits or SQL without separate authorization.
