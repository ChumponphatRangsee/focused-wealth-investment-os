"""Local COPY-only dispatch journal. Not a production database or distributed lock.

A single operator must retain the same private SQLite file across runs.
Missing/deleted files, other hosts and direct Sheets edits are NOT covered.
An unresolved dispatch blocks ALL new writes; no automatic expiration or retry.
"""
import sqlite3
import os
from pathlib import Path
from uuid import uuid4

class LocalCopyJournal:
    def __init__(self, path, *, initialize=False):
        self.path = Path(path).resolve()
        if self.path.suffix != ".sqlite3":
            raise ValueError("LOCAL_JOURNAL_PATH_REQUIRED")
        if initialize:
            # Exclusive creation avoids silently replacing an existing journal.
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
            with self._connect() as db:
                db.execute("""CREATE TABLE dispatch (
                    token TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('PENDING','VERIFIED')),
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)""")
                db.execute("CREATE UNIQUE INDEX one_pending ON dispatch(status) WHERE status='PENDING'")
        if not self.path.is_file():
            raise ValueError("JOURNAL_MISSING_DO_NOT_RECREATE")
        with self._connect() as db:
            db.execute("SELECT token, fingerprint, status FROM dispatch LIMIT 1").fetchall()

    def _connect(self):
        db = sqlite3.connect(self.path.as_uri()+"?mode=rw", uri=True, timeout=2)
        db.execute("PRAGMA synchronous=FULL")
        return db

    def pending(self):
        with self._connect() as db:
            return db.execute("SELECT token,fingerprint FROM dispatch WHERE status='PENDING'").fetchone()

    def reserve(self, fingerprint):
        if not isinstance(fingerprint,str) or len(fingerprint)!=64:
            raise ValueError("INVALID_INTENT")
        token = uuid4().hex
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM dispatch WHERE status='PENDING'").fetchone():
                raise ValueError("UNRESOLVED_DISPATCH_HOLD")
            db.execute("INSERT INTO dispatch(token,fingerprint,status) VALUES (?,?,'PENDING')",(token,fingerprint))
        return token

    def verify(self, token, fingerprint):
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            changed = db.execute("UPDATE dispatch SET status='VERIFIED' WHERE token=? AND fingerprint=? AND status='PENDING'",(token,fingerprint)).rowcount
            if changed != 1:
                raise ValueError("JOURNAL_VERIFICATION_CONFLICT")

    # No automatic ABORT/clear function. A pending record remains quarantined.
    # Manual investigation and separately reviewed recovery policy required.
