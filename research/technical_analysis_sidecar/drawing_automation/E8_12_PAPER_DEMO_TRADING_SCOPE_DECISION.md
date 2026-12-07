# FWIOS E8.12 — Paper-Demo Trading Permission Intent (Design Only)

**Recorded:** 2026-12-07 (Asia/Bangkok). **State:** USER INTENT DOCUMENTED / NO OAUTH GRANT / NO TRADE EXECUTION / NO AUTOMATION RELEASE.

## User direction

User agreed that future OpenMarket integration may include trading permissions because they **intend to open a Paper Trading Demo account**. No demo account, broker identity, venue, trade API endpoint, server OAuth client, granted `mcp:trade` scope or verified demo-only execution boundary was provided or independently confirmed. A future intention is not proof that an account is live, nor authorization to submit orders.

## Permission separation and gating

1. **Chart Writer (E8.8–E8.10):** keep the independent service/client permission scope `mcp:read` + `mcp:chart` only. No trade scope is needed to draw BOS/CHoCH and no reason to expose it to a drawing scheduler. The existing code and safety gates remain unchanged.
2. **Dedicated Paper-Demo Trading Agent (future, separate integration):** a trade-capable scope such as `mcp:trade` may be considered **only** after authentic provider documentation verifies an exact Paper/Demo broker account and server-to-server OAuth support with an immutable **demo-only** account binding. The trade scope can be broader than expected, including live trading. Never allow an unverified live-account fallback, switching to live mode, withdrawal permission or trading via the chart writer.
3. **Isolation:** separate OAuth client or account identity, credentials, callback, token refresh, allowed account ID, explicit environment `PAPER_DEMO`, venue+symbol allowlist and revocable kill switch. Reject non-demo account identities regardless of human UI labels. The current ChatGPT OpenMarket tool inventory does **not** expose broker order execution or OAuth provisioning actions; a connected ChatGPT session is not Supabase Cloud authorization.
4. **Release gates:** confirm official OpenMarket trade permission and demo binding; verify actual demo account exists; build an independent dry-run adapter; run zero-money contract tests, account-routing negative tests and isolated test orders **only following separate explicit approval for submitting demo orders**; prove idempotency, concurrency, rate limits, unknown-result recovery and account ledger separation. Paper trading still requires correctness, as failures can hide risks or accidentally route to live accounts.
5. **No mutation from this decision:** do not enable `auto_trade`, do not change `portfolio_mutation`, do not update Supabase Edge Functions, create tables/functions/cron/secrets, initiate OAuth grant, switch broker account or place orders. Chart drawing automation itself remains blocked on Cloud OAuth plus durable drawing journal and recovery.

## Current authoritative controls

`auto_trade=false`; `portfolio_mutation=false`; `chart_annotations_allowed=false` in the read-only Sidecar; Shadow Automation OFF; Capital Lineage Production Activation BLOCKED. No real or paper broker orders are authorized to execute automatically at this stage.

**What the approval changes:** Future architecture is allowed to **evaluate** adding demo-only trading capabilities in a separate guarded integration. It does not grant live trading powers now or supersede existing production contracts.
