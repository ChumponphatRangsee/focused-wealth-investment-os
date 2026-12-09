# On-demand Connector mode — transaction USD reporting (2026-12-09)

Decision: use existing authenticated Google Sheets and Supabase connectors in an
active Investment Project chat for read-only currency reporting. Do not deploy
Python, a scheduled worker, a new DB object, a second ledger or broker orders.
This document is a reporting supplement, not an override of the Project's
DIME_SCREENSHOT_TRANSACTION_WORKFLOW_Update_11-20-2026.md or main contracts.

## Authority and mode
- Canonical posting remains the existing Project workflow for verified completed
  Dime executions, with its independent validation/deduplication/accounting
  readback gates. This reporting operation never posts a trade.
- Production workbook ID 1MUZD_nevvmH3yx972Ep6o8pCRmsdd_IgzSzjD6TPCjw:
  Transactions A:V remains authoritative. A separately user-approved, one-time
  reporting-only release on 2026-12-09 installed W:Z for rows 5–204 and neutral
  H/I number formats. No canonical input/formula values changed. This runbook
  remains READ-ONLY for future reporting; no ongoing W/Y write authorization.
  Do not rewrite H/K/L to normalize.
- Existing COPY ID 12swnGpGEeGjU7lhoBaDqY9ZRiNoUH8Kg_3iH7ZNz59g has W:Z
  formulas for rows 5–204. Do not write fixtures again merely to compute a
  report. COPY write tests require explicitly approved scope and safe readback.
- The local Python runtime and SQLite journal remain optional lab candidates,
  not dependencies of this read-only mode. This mode neither uses nor bypasses
  their write/recovery gates.

## Execute once during an active chat
1. Resolve current main contracts, verify workbook metadata and Transactions
   tab identity, read bounded relevant A:V records and Holdings/Dashboard/Checks.
   Reject duplicate Source IDs, unsupported currency, invalid numbers, missing
   execution accounting FX, and inconsistent gross/net ledger amounts.
2. USD: normalized price = H, with status USD_NATIVE.
3. THB or USDT: require an evidenced offset-aware timestamp matching the
   ledger date. A date-only record is FX_PENDING; never assume a time.
   Fetch pinned historical_usdthb_v1.sql (blob
   c5260bb4286b12bd7e5765f73dd1553830f4ec6d). Pass a validated timestamp
   literal for the single $1 parameter only if the connector lacks bind support.
   Use SELECT only. Validate single positive eligible FX reference, provider,
   observation ID, session and observed/ingested timestamps; neither timestamp
   may be after execution. Seven-day maximum age is a COPY/reporting policy.
4. THB native accounting FX must equal 1; reference USD price = H / USDTHB.
   USDT reference price = H * L / USDTHB (ledger-rate-based estimate, not
   independent USDT/USD quote or proof of peg). Missing FX -> FX_PENDING;
   ambiguous/conflicting evidence -> STOP_FOR_REVIEW. Never fill accounting
   FX or cash provenance from reporting FX.
5. Report source ID, native execution price/currency, quantity/fee, reporting
   USD price, FX date/provider/observation ID, accounting checks and Shadow
   status. Explicitly label reporting as READ_ONLY, not written. The real
   trade's broker timestamp and cash origin remain independently unverified
   unless separate evidence is available. Do not claim FWIOS sync without proof.
6. No automatic post-trade write of W/Y or further Production schema change.
   Future reference persistence needs separately scoped authorization, fresh
   destination/preimage checks, source evidence, backup and write/readback.
   Unknown ACK: stop and inspect; never retry blindly. Keep Shadow writes blocked.

## Verified on-demand evidence (2026-12-09)
- Production: 32 unique Source IDs in A4:V36; 22 USD, 9 USDT, 1 THB;
  all Data Check OK; core and Shadow checks OK; W:Z header absent.
- COPY: 31 transactions, existing extended W:Z header, row 36 empty;
  core check ATTENTION, Dashboard BLOCKED; Shadow check OK. Existing COPY
  write/readback and restoration from prior rehearsal are not a full E2E pass.
- Actual pinned SQL SELECT via Supabase connector returned exactly one
  FRANKFURTER_FX reference, 34.055, session 2026-12-04, observed/ingested
  2026-12-04 22:10:05.667186 UTC, for ledger screenshot timestamp
  2026-12-05 12:02:13+07. No broker authentication implied.
- SRC-0032 reference price 45166.802184 USD/BTC, native cost unchanged.
  This is read-only reporting, not a Production update.
- No new Sheets or Supabase writes in this run. No scheduled process.
- auto_trade=false; portfolio_mutation=false; Shadow Automation OFF;
  Capital Lineage Production Activation BLOCKED. Runtime-authenticated
  Python E2E remains unverified but is not necessary for this read-only mode.

## One-time Production reporting release receipt (2026-12-09)

User explicitly approved Production Sheet Release after the on-demand decision.
This is NOT a Capital Lineage activation, a new trade posting, a price-worker
change, a Python-runtime release, or authorization for future background writes.

- Production identity verified; owner plus one service-account writer
  (investment-portfolio-tracker). Current main price sync source and live
  deployed price-sheet-sync-v1 v24 write only _Market_Data, not Transactions.
  Manual bounded release used scope separation, fresh target preimages and
  unchanged modified-time checks. No server-side CAS or general concurrency
  guarantee is claimed; simultaneous owner edits remain a residual risk.
- Owner-only private backup created before write:
  1Chm8fAs2JifWlndpmWXe8MxVFqCaA_1zzmaUWNbRUH8 (BACKUP ONLY, NOT CANONICAL).
  Typed user-entered parity verified for nine bounded regions, including
  Transactions A4:V204, blank W1:Z1000, A205:A1000, Holdings, Dashboard,
  Checks, Performance and both lineage sheets.
- Existing W:Z blank, 32 unique Source IDs, all Data Checks OK. Verified
  200/200 COPY formula pairs against release formulas. One 18-request
  Sheets batch acknowledged all 18 replies. W:Z only for new reporting
  fields/formulas/provenance; H/I number formats only. No A:V values changed.
- Readback: 200 formula pairs, 22 USD_NATIVE, 9 FX_PENDING, 1 FX_REFERENCE_READY.
  SRC-0032 W=34.055, X=45166.802184029235, Y frozen Frankfurter observation
  2e8ec132-8533-49a5-b8b7-6309194a5928, Z=FX_REFERENCE_READY.
  Timestamp from ledger screenshot note, not independently authenticated
  broker execution; rate is historical reporting reference, not broker FX.
- Exact typed parity on seven protected bounded regions after write:
  Transactions A4:V204, Holdings, Dashboard, Checks, Performance, both lineage
  sheets. Canonical computed A:V, Holdings and Dashboard values unchanged.
  BTC Best qty 0.00750059, cost basis THB 15006.711013056;
  SRC-0032 cost THB 4484. Both Overall Operational and Shadow checks OK.
- No full Production recovery drill, server CAS, direct Python E2E, or visual
  browser inspection certified. COPY Dashboard remains BLOCKED. Prior
  Production recovery waiver SKIPPED_BY_USER_NOT_VERIFIED remains unchanged.
- Decision: PRODUCTION_REPORTING_RELEASE_VERIFIED, future automatic reference
  writes NOT ACTIVATED, auto_trade=false, portfolio_mutation=false,
  Shadow Automation OFF, Capital Lineage Production Activation BLOCKED.
