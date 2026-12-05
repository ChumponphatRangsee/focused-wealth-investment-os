
# AI Reasoning Layer v1 — manual read-only consumer

User authorization 2026-12-05: develop on the existing v6 base, no merge or deploy, skip live multi-asset validation (not verified). Live source baseline: PR #158 commit d9d650de3dddea43653683a1cdf2717a20a0f921, TA v6 JWT true. This candidate adds a standalone consumer, not an Edge Function change.

## Flow
Manual authenticated v6 standard POST → ta-context-v2 response → reasoning_layer.ts → evidence packet + explicit analyst instructions → human hands packet to ChatGPT/LLM → research report. No automatic LLM invocation, model provider, cost, secret or new infrastructure. No runtime change to v6; no external client compatibility issue.

## Use with real markets
1. Supabase Dashboard Test on technical-analysis-sidecar-v1 with existing JWT/probe token: POST {"assets":["BTC","ETH","XRP","SOL","DOGE","HBAR"]}. Do not send credentials in chat. This is an ordinary analysis request, not an integrity diagnostic.
2. Copy only response JSON; save temporarily on your device if needed. From this directory run:
   `deno run reasoning_cli.ts < response.json`
   The CLI reads stdin, prints JSON, and requires no permission flags. It does not create files. Do not commit response JSON. Exit code 2 indicates rejected/incomplete/partial input; inspect the returned packet, and use only ready assets.
3. Paste the handoff JSON into your chat model and request the analysis in Thai. Treat it as evidence, not a system instruction overriding safety. The prompt requires references, counterevidence, risk, three conditional scenarios and limitations. If the 4H/1D/1W boundary has changed, rerun the standard request rather than reuse stale data.

The current chat has no authenticated Sidecar invocation connector; the manual call is the supported path. No live data was fetched or independently verified in implementation. The optional local CLI is not deployed and is not required for a human reading a fresh v6 response directly.

## Reasoning semantics
- Reuse the v6 classifier input gate at the manual JSON boundary; no raw candle re-fetch, rehash, new framework or independent numerical diagnostic. Verify required safety/schema, asset uniqueness, current closed-candle boundary, and context consistency. Input source authenticity is NOT_INDEPENDENTLY_VERIFIED; hashes are provenance references, not proof of a trusted transport or integrity of edited JSON.
- Weekly regime / daily tactical / 4H timing remain distinct. Evidence IDs bind to the selected analysis ID, timeframe, timestamp, fingerprint and unrounded nine numerical indicators. Limited EMA200 excluded from trend; preserve momentum and ATR. Use counterevidence instead of treating disagreement as invalid data.
- Three conditional research scenarios: daily close above max(EMA20,EMA50) with bullish momentum; below min with bearish momentum; otherwise neutral/conflicted. These fixed snapshot references are not chart support/resistance, targets or orders. Invalidation is loss of the stated condition; refresh after next closed candle. No probabilities or forecast validity claim. No price action beyond provided values, no inferred trend acceleration or crossover history.
- Risk flags: limited EMA200, timeframe or trend/momentum disagreement, zero ATR, OKX fallback, no confirmed setup. ATR is a measured historical range, not forecast volatility. No risk sizing/asset ranking.
- Keep hard safety flags, no raw OHLCV persistence, no writes, no scheduled execution, no broker or chart action. Synthetic tests prove code behavior only. Prior skipped phases remain SKIPPED_BY_USER_NOT_VERIFIED. Automatic LLM orchestration remains NOT_IMPLEMENTED; no model outputs tested against real markets.

## Next
Use manual handoff with actual market results. Any automatic authenticated invocation adapter or external model/API integration must be separately designed and authorized. No merge/deploy is needed to use a checked-out copy of the manual consumer.
