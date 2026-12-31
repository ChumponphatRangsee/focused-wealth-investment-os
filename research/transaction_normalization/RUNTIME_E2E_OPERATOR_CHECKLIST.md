# COPY-only Runtime E2E operator checklist (2026-12-09)

Scope: existing COPY workbook only; never Production, never canonical trade
posting, broker orders, Shadow writes, migrations or Cron. The current runtime
accepts a Google Sheets v4 client and a dedicated read-only DB-API connection
injected by an authorized operator. Chat connector success does not establish
that Python has either credential. Do not export tokens from chat connectors
or reuse broad Production service credentials.

## Runtime prerequisites
- Use a private local environment with independently provisioned Google
  authorization limited to the COPY workbook, and an idle dedicated DB
  connection whose role is allowed only the necessary FX reads.
- Keep one stable private local SQLite journal path across invocations.
  Explicitly initialize once using `LocalCopyJournal(path, initialize=True)`;
  subsequent runs must use `LocalCopyJournal(path)`. Never recreate a missing
  journal to bypass a pending dispatch.
- Authenticate the actual execution timestamp and canonical posting separately.
  Historical reference FX is reporting data, not broker conversion evidence.
- Verify the COPY workbook ID/title and exact A:V + W:Z header. Restore any
  approved fixture after readback. A missing posted Source ID is not eligible.

## Minimal invocation (operator supplies authenticated clients)
```python
from capital_lineage.normalization_runtime import (
    SheetsCopyPort, HistoricalFxPort, run_copy_normalization,
)
from capital_lineage.normalization_journal import LocalCopyJournal

port = SheetsCopyPort(authorized_copy_sheets_service)
lookup = HistoricalFxPort(dedicated_read_only_db_connection)
journal = LocalCopyJournal(private_existing_journal_path)
args = dict(source_id=verified_posted_source_id,
            executed_at=verified_offset_aware_execution_time,
            timestamp_evidence=execution_evidence_reference,
            fx_lookup=lookup, journal=journal)
preview = run_copy_normalization(port, **args)
# Explicit operator approval of the COPY preview required before apply:
# result = run_copy_normalization(port, **args, apply=True)
```

## Release evidence and recovery
1. Require COPY_DRY_RUN_READY, then exactly one explicitly approved COPY apply.
2. Require COPY_WRITTEN_VERIFIED, readback X/Z, W/Y and unchanged A:V,
   plus independent Holdings/Dashboard/Checks verification.
3. Repeat with identical inputs: DUPLICATE_NOOP and no new write.
4. An ambiguous ACK or readback leaves the journal PENDING. Stop all subsequent
   writes even after restart. Inspect the journal and read Sheets only; never
   blindly retry, clear the record or revert third-party data.
5. Local crash test covers an actual subprocess termination after reservation.
   It does not establish remote Sheets failure, server CAS, distributed safety
   or operator recovery of a real ambiguous request. The journal stores only
   token, intent fingerprint and status; it is not an accounting ledger.
6. COPY Dashboard was already BLOCKED in prior checks; full live E2E cannot
   pass until independently verified. Production remains blocked pending a
   separately authorized release, runtime auth, actual COPY runtime E2E and
   an approved recovery procedure. No scheduled worker is proposed.
