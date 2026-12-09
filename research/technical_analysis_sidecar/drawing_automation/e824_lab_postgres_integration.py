#!/usr/bin/env python3
"""E8.24 REAL PostgreSQL CI sessions, COPY-ONLY, never Supabase Production.
Uses genuine E8.17 storage schema text renamed solely inside CI database
e824_lab_ci; tests writer transitions from e824_lab_transitions.sql with true
separate PostgreSQL connections and actual row-lock contention.
Not provider scope, real ADD receipt, operator-verified recovery, or DB restart.
"""
import concurrent.futures
import json
import os
from pathlib import Path
import threading
import time
import unittest

import psycopg
from psycopg.types.json import Jsonb

HERE = Path(__file__).resolve().parent
DSN = os.environ.get("E824_TEST_DATABASE_URL", "")
WORKSPACE = "Bff6ymmQ"
AGENT = "agent:e824-ci-mock"
BASE_TIME = 1796198400000


def conn(autocommit=True):
    if not DSN or "ysjbmeukwbfnxnwqchuq" in DSN.lower():
        raise RuntimeError("E824_COPY_ONLY_DATABASE_REQUIRED")
    c = psycopg.connect(DSN, autocommit=autocommit, connect_timeout=5)
    row = c.execute("select current_database(), current_user").fetchone()
    if row != ("e824_lab_ci", "postgres"):
        c.close()
        raise RuntimeError("E824_COPY_ONLY_DB_OR_OPERATOR_INVALID")
    return c


def key(tag="H", timeframe="4H"):
    return f"Bff6ymmQ|BYBIT_SPOT|BTCUSDT|{timeframe}|{timeframe}:{tag}:{BASE_TIME}:BREAK"


def intent(tag="H", timeframe="4H", price=60001):
    return {
        "chartIndex": 0 if timeframe == "4H" else 1,
        "tool": "HorizontalLine",
        "text": f"FWIOS BOS {timeframe} {timeframe}:{tag}:{BASE_TIME}:BREAK",
        "anchors": [{"time": BASE_TIME, "price": price}],
        "style": {"color": "#4089cd"},
    }


def invoke(c, action, event=None, payload=None, expected=40, chart_index=0,
           agent=AGENT, fence=None, drawing_id=None, confirmed_version=None):
    event = event or key()
    return c.execute(
        """select e824_lab.transition(
          %s,%s,%s::jsonb,%s,%s::smallint,%s,%s,%s,%s)""",
        (action, event, Jsonb(payload) if payload is not None else None,
         expected, chart_index, agent, fence, drawing_id, confirmed_version),
    ).fetchone()[0]


class E824RealPostgres(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with conn() as c:
            # Never create DB, schema or roles outside the unique CI database.
            for role in ("anon", "authenticated", "service_role"):
                c.execute(
                    "do $$ begin if not exists(select from pg_roles where rolname='"
                    + role + "') then create role " + role + " nologin; end if; end $$"
                )
            c.execute("create extension if not exists pgcrypto with schema public")
            original = (HERE / "E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql").read_text()
            assert "CREATE SCHEMA fwios_chart_internal AUTHORIZATION postgres" in original
            assert original.count("fwios_chart_internal") > 10
            # Test the exact production storage SHAPE, not a separate ledger design.
            c.execute(original.replace("fwios_chart_internal", "e824_lab"))
            c.execute((HERE / "e824_lab_transitions.sql").read_text())
            rows = c.execute("""
                select relname, relrowsecurity, relforcerowsecurity
                from pg_class where relnamespace='e824_lab'::regnamespace
                  and relname in ('drawing_journal','workspace_lease') order by relname
            """).fetchall()
            assert len(rows) == 2 and all(row[1] and row[2] for row in rows)
            c.execute("""insert into e824_lab.workspace_lease(
                workspace_id,is_test,lease_state,active_event_key,fence_counter
            ) values (%s,false,'IDLE',NULL,0)""", (WORKSPACE,))

    def setUp(self):
        with conn() as c:
            c.execute("delete from e824_lab.drawing_journal")
            c.execute("""update e824_lab.workspace_lease set
                lease_state='IDLE', active_event_key=null, fence_counter=0,
                lease_expires_at=null where workspace_id=%s""", (WORKSPACE,))

    def test_01_reserve_and_immutable_duplicate(self):
        with conn() as c:
            good = invoke(c, "RESERVE", payload=intent())
            self.assertEqual(good["status"], "RESERVED")
            self.assertEqual(good["fence"], 1)
            replay = invoke(c, "RESERVE", payload=intent())
            self.assertEqual(replay["reason"], "EXISTING_EVENT_NONREPLAYABLE")
            changed = invoke(c, "RESERVE", payload=intent(price=80002))
            self.assertEqual(changed["reason"], "EVENT_PAYLOAD_CHANGED")
            other = invoke(c, "RESERVE", key("L"), intent("L"))
            self.assertEqual(other["reason"], "WORKSPACE_BUSY_OR_QUARANTINED")
            row = c.execute("select count(*) from e824_lab.drawing_journal").fetchone()
            self.assertEqual(row[0], 1)

    def test_02_real_two_backend_row_lock_contention(self):
        locked = threading.Event()
        release = threading.Event()
        waiting_started = threading.Event()
        results = {}
        def first():
            with conn(autocommit=False) as a:
                results["pid_a"] = a.info.backend_pid
                a.execute("""select workspace_id from e824_lab.workspace_lease
                             where workspace_id=%s for update""", (WORKSPACE,))
                locked.set()
                try:
                    if not release.wait(timeout=8):
                        raise RuntimeError("race release timeout")
                    results["first"] = invoke(a, "RESERVE", key("H"), intent("H"))
                    a.commit()
                finally:
                    locked.set()
        def second():
            with conn() as b:
                results["pid_b"] = b.info.backend_pid
                waiting_started.set()
                results["second"] = invoke(b, "RESERVE", key("L"), intent("L"))
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(first)
            self.assertTrue(locked.wait(timeout=5))
            f2 = pool.submit(second)
            self.assertTrue(waiting_started.wait(timeout=5))
            try:
                # Independently OBSERVE PostgreSQL waiting on a genuine row lock
                # (not Promise.all or two sequential SQL calls).
                observed_wait = False
                with conn() as observer:
                    for _ in range(35):
                        status = observer.execute(
                            "select wait_event_type from pg_stat_activity where pid=%s",
                            (results["pid_b"],)
                        ).fetchone()
                        if status and status[0] == "Lock":
                            observed_wait = True
                            break
                        time.sleep(.08)
                self.assertTrue(observed_wait, "2nd backend never waited on real DB lock")
                self.assertNotEqual(results["pid_a"], results["pid_b"])
                self.assertFalse(f2.done(), "second claim should block until first commits")
            finally:
                release.set()
            f1.result(timeout=5)
            f2.result(timeout=5)
        self.assertEqual(results["first"]["status"], "RESERVED")
        self.assertEqual(results["second"]["reason"], "WORKSPACE_BUSY_OR_QUARANTINED")
        with conn() as c:
            self.assertEqual(c.execute(
                "select count(*) from e824_lab.drawing_journal").fetchone()[0], 1)

    def test_03_fence_and_dispatch_ack_are_required(self):
        with conn() as c:
            reserve = invoke(c, "RESERVE", payload=intent())
            fence = reserve["fence"]
            wrong = invoke(c, "DISPATCH", payload=intent(), fence=fence + 1)
            self.assertEqual(wrong["reason"], "STALE_FENCE_OR_EVENT")
            mismatch = invoke(c, "DISPATCH", payload=intent(price=88), fence=fence)
            self.assertEqual(mismatch["reason"], "DISPATCH_PHASE_LEASE_OR_ACTION_INVALID")
            okay = invoke(c, "DISPATCH", payload=intent(), fence=fence)
            self.assertEqual(okay["status"], "DISPATCHED")
            self.assertEqual(okay["fence"], fence)
            twice = invoke(c, "DISPATCH", payload=intent(), fence=fence)
            self.assertEqual(twice["status"], "BLOCKED")
            self.assertEqual(c.execute(
                "select status from e824_lab.drawing_journal").fetchone()[0],
                "ADD_DISPATCHED")

    def test_04_unknown_is_permanent_even_after_expiry(self):
        with conn() as c:
            fence = invoke(c, "RESERVE", payload=intent())["fence"]
            self.assertEqual(invoke(c, "DISPATCH", payload=intent(), fence=fence)["status"],
                             "DISPATCHED")
            self.assertEqual(invoke(c, "UNKNOWN", fence=fence)["status"],
                             "QUARANTINED_UNRESOLVED")
            # Simulate clock/lease expiry on the isolated lab only; not a
            # provider HTTP timeout test and never a reason to re-ADD.
            c.execute("""update e824_lab.workspace_lease
                    set lease_expires_at=clock_timestamp()-interval '10 seconds'""")
            c.execute("""update e824_lab.drawing_journal
                    set lease_expires_at=clock_timestamp()-interval '10 seconds'""")
            retry = invoke(c, "RESERVE", payload=intent())
            another = invoke(c, "RESERVE", key("L"), intent("L"))
            self.assertEqual(retry["reason"], "EXISTING_EVENT_NONREPLAYABLE")
            self.assertEqual(another["reason"], "WORKSPACE_BUSY_OR_QUARANTINED")
            self.assertEqual(invoke(c, "COMMIT", fence=fence, drawing_id="fake_receipt1",
                                    confirmed_version=41)["status"], "BLOCKED")

    def test_05_pending_does_not_falsify_provider_dispatch(self):
        with conn() as c:
            fence = invoke(c, "RESERVE", payload=intent())["fence"]
            bad = invoke(c, "UNKNOWN", fence=fence)
            self.assertEqual(bad["reason"], "UNKNOWN_ONLY_AFTER_DISPATCH")
            status = c.execute(
                "select status,dispatched_at from e824_lab.drawing_journal").fetchone()
            self.assertEqual(status[0], "PENDING")
            self.assertIsNone(status[1])
            self.assertEqual(invoke(c, "RESERVE", key("L"), intent("L"))["status"],
                             "STOP_FOR_REVIEW")
            self.assertEqual(invoke(c, "ABORT", fence=fence)["status"],
                             "ABORTED_BEFORE_ADD")
            new = invoke(c, "RESERVE", key("L"), intent("L"))
            self.assertEqual(new["status"], "RESERVED")
            self.assertGreater(new["fence"], fence)

    def test_06_fake_receipt_is_only_lab_state(self):
        with conn() as c:
            fence = invoke(c, "RESERVE", payload=intent())["fence"]
            self.assertEqual(invoke(c, "COMMIT", fence=fence,
                                    drawing_id="fake_receipt1",
                                    confirmed_version=41)["status"], "BLOCKED")
            self.assertEqual(invoke(c, "DISPATCH", payload=intent(), fence=fence)["status"],
                             "DISPATCHED")
            committed = invoke(c, "COMMIT", fence=fence, drawing_id="lab_only_0001",
                               confirmed_version=41)
            self.assertEqual(committed["status"], "COMMITTED_TEST_ONLY")
            replay = invoke(c, "RESERVE", payload=intent())
            self.assertEqual(replay["status"], "DUPLICATE_NOOP")
            self.assertEqual(c.execute(
                "select count(*) from e824_lab.drawing_journal").fetchone()[0], 1)

    def test_07_actual_backend_termination_after_durable_dispatch(self):
        writer = conn()
        try:
            fence = invoke(writer, "RESERVE", payload=intent())["fence"]
            self.assertEqual(invoke(writer, "DISPATCH", payload=intent(), fence=fence)["status"],
                             "DISPATCHED")
            pid = writer.info.backend_pid
            with conn() as operator:
                killed = operator.execute(
                    "select pg_terminate_backend(%s)", (pid,)).fetchone()[0]
                self.assertTrue(killed)
            # Genuine PostgreSQL backend killed; committed journal survives
            # and must NOT be treated as permission for another ADD.
            with conn() as recovered:
                row = recovered.execute(
                    "select status,fence_token from e824_lab.drawing_journal").fetchone()
                self.assertEqual(row, ("ADD_DISPATCHED", fence))
                retry = invoke(recovered, "RESERVE", payload=intent())
                self.assertEqual(retry["reason"], "EXISTING_EVENT_NONREPLAYABLE")
                no_other = invoke(recovered, "RESERVE", key("L"), intent("L"))
                self.assertEqual(no_other["reason"], "WORKSPACE_BUSY_OR_QUARANTINED")
                self.assertEqual(invoke(recovered, "UNKNOWN", fence=fence)["status"],
                                 "QUARANTINED_UNRESOLVED")
        finally:
            writer.close()

    def test_08_database_privileges_are_closed_in_lab(self):
        with conn() as c:
            roles = c.execute("""
                select has_schema_privilege('anon','e824_lab','USAGE'),
                       has_schema_privilege('authenticated','e824_lab','USAGE'),
                       has_schema_privilege('service_role','e824_lab','USAGE'),
                       has_function_privilege('anon',
                         'e824_lab.transition(text,text,jsonb,bigint,smallint,text,bigint,text,bigint)',
                         'EXECUTE')
            """).fetchone()
            self.assertEqual(roles, (False, False, False, False))
            no_direct = c.execute("""
              select relname,relrowsecurity,relforcerowsecurity
              from pg_class where relnamespace='e824_lab'::regnamespace
                and relname in ('drawing_journal','workspace_lease')
              order by relname
            """).fetchall()
            self.assertTrue(all(x[1] and x[2] for x in no_direct))

    def test_09_db_version_and_marker(self):
        with conn() as c:
            self.assertEqual(
                c.execute("select current_database()").fetchone()[0], "e824_lab_ci")
            self.assertEqual(c.execute(
                "select count(*) from e824_lab.drawing_journal").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
