# Accounting Engine V2 — COPY-only implementation and live rehearsal (2026-12-09)

## Scope
User requested fixes for the five issues found by the 32-trade formula audit.
Implemented candidate formulas in existing designated COPY workbook
12swnGpGEeGjU7lhoBaDqY9ZRiNoUH8Kg_3iH7ZNz59g, NOT Production.
Formula manifest: accounting_v2_copy_formula_manifest.json (blob d61300deaa2f58f4869e00f968c7e33fe76e69c1).
Do not change the canonical A:V header or create a duplicate ledger.
Current main system/capital-lineage contracts and project instructions prohibit
rewriting production accounting formulas. No production release, merge, or deploy.

## Five issues
1. Uniform M/P formulas now support BUY, SELL, TRANSFER_IN in all 200 template rows.
   Transfer adds net asset quantity and carries input cost basis, with zero trade cash
   flow. Existing row 14 historical carried basis preserved, broker/destination
   evidence remains pending. Nonempty notes are only a presence check, not proof.
2. U validates Source ID pattern and prior-row duplicates, mandatory inputs, valid
   date serial/ISO date, known account, class, action, numbers, fee unit, asset
   precision, fee limits, currency/FX, transfer evidence presence, prior invalid
   account/asset rows, and pre-sale quantity/cost. Invalid rows do not calculate
   M:T. Checks B5 counts all nonempty error statuses including missing dates.
   First occurrence remains valid on later duplicate; human review required.
3. Strict Action dropdown F5:F204 allows BUY, SELL, TRANSFER_IN only. Other actions,
   including dividend, staking, interest, deposit and withdrawal, are blocked in
   this candidate pending explicit accounting policy. Existing Lists source
   entries remain unchanged; no other validation was modified.
4. R uses 8 decimal quantity precision; T leaves avg cost blank below 0.000001
   units, matching existing Holdings closed reporting convention. CRWD residual
   0.00000010 shares and THB 0.001350822659333062 remain in ledger; no writeoff.
   U rejects oversells at supported precision. No new dust settlement policy.
5. Y uses fixed structured FX evidence: provider, session, observed/ingested/exec
   UTC timestamps, observation UUID and rate. Z checks format, valid dates,
   Bangkok execution-date match, <=7-day session age, no future observation or
   ingestion and matching W. FORMAT_OK does not authenticate source or broker.
   External resolver check required before persistence; USDT normalized value is
   a ledger-rate estimate, not a USD peg. TRANSFER_BASIS_ONLY suppresses execution
   USD display for carry-in entries. X/Z status and proof formats differ from
   optional earlier Python runtime; do not reuse that runtime without changes.

## Live COPY tests
- Initial pilot 14/16 passed, valid FX references rejected because SPLIT coerced
  date tokens; exact formula readback also normalized decimal 0.000000000001
  to 1E-12. Inspected exact staged input/formula preimage, corrected manifest to
  fixed-position MID extraction, retested all 16 cases: PASS.
- Historical FX resolver read-only rechecked SRC-0032 34.055, session 2026-12-04,
  observed/ingested 2026-12-04T22:10:05.667186Z, observation
  2e8ec132-8533-49a5-b8b7-6309194a5928. Execution is ledger screenshot time,
  not independently authenticated broker time.
- Full candidate rollout on COPY: 2200/2200 formula cells readback match. 32
  historical trades including temporary original SRC-0032 fixture: 352/352
  comparisons against expected outcomes, with intentional differences for dust
  display (T25), transfer basis-only reporting (X14/Z14), and structured FX
  status (Z36). Monetary tolerance 1e-6 THB, quantity tolerance 1e-8 units.
  These are regression comparisons, not independent broker audit.
- 16 connector-backed cases (one real historical row plus 15 synthetic rows):
  BTC FX, transfer, buy/sell asset-unit fees, oversell, negative fee, duplicate,
  missing fee unit, invalid THB FX, unsupported action, missing date, malformed
  proof, future proof, rate mismatch, FX pending, USDT ledger-based estimate.
  7 invalid accounting records detected by Checks B5.
- Exact fixture preimage confirmed before restoration. All temporary A:L,V,W,Y
  inputs in rows 36:51 cleared; final COPY 31 original rows, source input parity
  with Production rows 5:35, 2200 formulas, all U OK, zero transaction data
  errors, strict dropdown verified across 200 rows. Original COPY BTC quantity
  0.00458541 and cost THB 10522.711013056 restored. COPY dashboard existing
  ATTENTION/BLOCKED #N/A remains; P&L -42772.44054823837 unchanged.
- Production read-only: 32 trades, BTC SRC-0032 qty .00291518 and cost THB 4484;
  Best BTC qty .00750059 cost 15006.711013056; Best portfolio 183414.70700171354,
  P&L -12589.902183797203. No Production writes or Supabase mutations.

## Release blockers
COPY dashboard price feed pre-existing BLOCKED; no full live E2E, no browser
render, no production formula migration authorized under current contracts,
no authenticated broker receipts, no server CAS/recovery certification. Need
contract-approved accounting change and compatibility review of strict parser
and optional Python runtime before any production formula release. No extra
unit-test cycles required just to claim live authorization. Production recovery
waiver remains SKIPPED_BY_USER_NOT_VERIFIED. auto_trade=false,
portfolio_mutation=false, Shadow Automation OFF, Capital Lineage activation BLOCKED.
