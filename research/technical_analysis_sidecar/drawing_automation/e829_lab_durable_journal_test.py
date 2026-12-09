"""E8.29 PostgreSQL 16 COPY-only lab, no remote database or provider."""
import hashlib
import json
import os
from pathlib import Path
import sys
import unittest
import psycopg
from psycopg.types.json import Jsonb

HERE = Path(__file__).resolve().parent
DSN = "postgresql://postgres:e829_ci_only@127.0.0.1:5432/e829_lab_ci"
T = 1796198400000
AGENT = "agent:e829-copy-test"
W = "Bff6ymmQ"

def conn():
    if os.environ.get("E829_TEST_DATABASE_URL") != DSN:
        raise RuntimeError("FIXED_LOOPBACK_LAB_REQUIRED")
    c = psycopg.connect(DSN, autocommit=True, connect_timeout=5)
    if c.execute("select current_database(),current_user").fetchone() != ("e829_lab_ci","postgres"):
        c.close()
        raise RuntimeError("COPY_ONLY")
    return c

def key(tag="H"):
    return f"{W}|BYBIT_SPOT|BTCUSDT|4H|4H:{tag}:{T}:BREAK"

def intent(tag="H",price=60001):
    return {"event_key":key(tag),"agent_id":AGENT,"chartIndex":0,
            "tool":"HorizontalLine","text":f"FWIOS BOS 4H 4H:{tag}:{T}:BREAK",
            "anchors":[{"role":"point","time":T+14400000,"price":price}],"style":{"color":"#4089cd"},
            "engine_sha":"a"*40,"analysis_id":"ta-analysis-sha256-v1:"+"b"*64,
            "closed_at_ms":T+14400000}

def raw(tag="H",price=60001):
    return json.dumps(intent(tag,price),sort_keys=True,separators=(",",":"),ensure_ascii=False)

def digest(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def call(c,op,tag="H",body=None,fence=None,receipt=None,expected=40):
    s = raw(tag) if body is None else body
    return c.execute("select e829_lab.transition(%s,%s,%s,%s,%s,%s::jsonb)",
                     (op,key(tag),s,expected,fence,Jsonb(receipt) if receipt is not None else None)).fetchone()[0]

def reserve(c):
    ack = call(c,"RESERVE")
    assert ack["status"]=="PENDING",ack
    assert ack["hash"]==digest(raw()) and ack["event_key"]==key() and ack["lab_only"] is True
    return int(ack["fence"])

def fixture():
    with conn() as c:
        for role in ("anon","authenticated","service_role"):
            c.execute("do $$ begin if not exists(select from pg_roles where rolname='"+role+"') then create role "+role+" nologin; end if; end $$")
        ddl = (HERE/"E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql").read_text()
        assert "CREATE SCHEMA fwios_chart_internal AUTHORIZATION postgres" in ddl
        c.execute(ddl.replace("fwios_chart_internal","e829_lab"))
        c.execute((HERE/"e829_lab_durable_journal.sql").read_text())
        c.execute("insert into e829_lab.workspace_lease(workspace_id,is_test) values (%s,false)",(W,))

def reset(c):
    c.execute("delete from e829_lab.drawing_journal")
    c.execute("update e829_lab.workspace_lease set lease_state='IDLE',active_event_key=null,lease_expires_at=null")

def fake_receipt():
    return {"kind":"SYNTHETIC_LAB_ONLY","event_key":key(),"hash":digest(raw()),
            "agent_id":AGENT,"drawing_id":"lab_only_abcdefgh","version":41}

class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixture()
    def setUp(self):
        self.c=conn()
        self.addCleanup(self.c.close)
        reset(self.c)
    def test_01_full_bytes_and_hash(self):
        f=reserve(self.c)
        row=self.c.execute("select action_bytes,payload_sha256,action_encoding,fence_token from e829_lab.drawing_journal").fetchone()
        self.assertEqual(row,(raw(),digest(raw()),"UTF8_JSON_BYTES_V1",f))
        self.assertEqual(call(self.c,"RESERVE",body=raw(price=60002))["reason"],"INTENT_CHANGED")
        with self.assertRaises(psycopg.Error):
            self.c.execute("update e829_lab.drawing_journal set action_bytes=action_bytes||' '")
    def test_02_hold_and_abort(self):
        f=reserve(self.c)
        self.assertEqual(call(self.c,"HOLD",fence=f)["status"],"PENDING")
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["reason"],"HELD_OR_SHORT_LEASE")
        self.assertEqual(call(self.c,"UNKNOWN",fence=f)["status"],"BLOCKED")
        self.assertEqual(self.c.execute("select status,dispatched_at from e829_lab.drawing_journal").fetchone(),("PENDING",None))
        self.assertEqual(call(self.c,"ABORT",fence=f)["status"],"ABORTED")
        self.assertEqual(call(self.c,"RESERVE")["status"],"STOP_FOR_REVIEW")
        nxt=call(self.c,"RESERVE",tag="L")
        self.assertEqual(nxt["status"],"PENDING")
        self.assertGreater(int(nxt["fence"]),f)
    def test_03_fence_dispatch_unknown(self):
        f=reserve(self.c)
        self.assertEqual(call(self.c,"DISPATCH",fence=f+1)["status"],"STOP_FOR_REVIEW")
        self.assertEqual(call(self.c,"DISPATCH",fence=f,body=raw(price=1))["status"],"STOP_FOR_REVIEW")
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["status"],"ADD_DISPATCHED")
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["status"],"BLOCKED")
        self.assertEqual(call(self.c,"UNKNOWN",fence=f)["status"],"UNKNOWN")
        self.c.execute("update e829_lab.workspace_lease set lease_expires_at=clock_timestamp()-interval '1 second'")
        self.assertEqual(call(self.c,"RESERVE",tag="L")["status"],"STOP_FOR_REVIEW")
        self.assertEqual(call(self.c,"COMMIT",fence=f,receipt=fake_receipt())["status"],"BLOCKED")
    def test_04_commit_exact_synthetic_receipt(self):
        f=reserve(self.c)
        self.assertEqual(call(self.c,"COMMIT",fence=f,receipt=fake_receipt())["status"],"BLOCKED")
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["status"],"ADD_DISPATCHED")
        bad=fake_receipt(); bad["hash"]="0"*64
        self.assertEqual(call(self.c,"COMMIT",fence=f,receipt=bad)["status"],"STOP_FOR_REVIEW")
        self.assertEqual(call(self.c,"COMMIT",fence=f,receipt=fake_receipt())["status"],"COMMITTED_TEST_ONLY")
        self.assertEqual(call(self.c,"RESERVE")["status"],"DUPLICATE_NOOP")
        row=self.c.execute("select status,lab_receipt,action_bytes from e829_lab.drawing_journal").fetchone()
        self.assertEqual(row,("COMMITTED",fake_receipt(),raw()))
    def test_05_missing_bad_action(self):
        for k in ("anchors","agent_id","engine_sha","closed_at_ms"):
            a=intent(); del a[k]
            self.assertEqual(call(self.c,"RESERVE",body=json.dumps(a))["status"],"BLOCKED")
        self.assertEqual(call(self.c,"RESERVE",body="not json")["status"],"BLOCKED")
        self.assertEqual(self.c.execute("select count(*) from e829_lab.drawing_journal").fetchone()[0],0)
    def test_06_privileges(self):
        for role in ("anon","authenticated","service_role"):
            self.assertEqual(self.c.execute("select has_schema_privilege(%s,'e829_lab','USAGE'),has_function_privilege(%s,'e829_lab.transition(text,text,text,bigint,bigint,jsonb)','EXECUTE')",(role,role)).fetchone(),(False,False))
        self.assertEqual(self.c.execute("select count(*) from pg_class where relnamespace='e829_lab'::regnamespace and relname in ('drawing_journal','workspace_lease') and relrowsecurity and relforcerowsecurity").fetchone()[0],2)
    def test_07_ambiguous_dispatch_ack_no_replay(self):
        f=reserve(self.c)
        # Discard the ACK, simulating a transport failure after commit.
        call(self.c,"DISPATCH",fence=f)
        with conn() as recovered:
            self.assertEqual(call(recovered,"RESERVE")["status"],"STOP_FOR_REVIEW")
            self.assertEqual(call(recovered,"DISPATCH",fence=f)["status"],"BLOCKED")
            self.assertEqual(call(recovered,"RESERVE",tag="L")["status"],"STOP_FOR_REVIEW")
            self.assertEqual(recovered.execute("select status,action_bytes from e829_lab.drawing_journal").fetchone(),("ADD_DISPATCHED",raw()))
    def test_08_expired_pending(self):
        f=reserve(self.c)
        self.c.execute("update e829_lab.workspace_lease set lease_expires_at=clock_timestamp()-interval '1 second'")
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["reason"],"HELD_OR_SHORT_LEASE")
        self.assertEqual(call(self.c,"RESERVE",tag="L")["status"],"STOP_FOR_REVIEW")
    def test_10_read_status_is_consistent_and_private(self):
        state=lambda:self.c.execute("select e829_lab.read_status()").fetchone()[0]
        self.assertEqual(state()["status"],"CLEAR")
        for role in ("anon","authenticated","service_role"):
            self.assertFalse(self.c.execute("select has_function_privilege(%s,'e829_lab.read_status()','EXECUTE')",(role,)).fetchone()[0])
        f=reserve(self.c)
        self.assertEqual((state()["status"],state()["unresolved_count"],state()["lease_state"]),("REVIEW_REQUIRED",1,"PENDING"))
        self.assertEqual(call(self.c,"DISPATCH",fence=f)["status"],"ADD_DISPATCHED")
        self.assertEqual(state()["lease_state"],"ADD_DISPATCHED")
        self.assertEqual(call(self.c,"UNKNOWN",fence=f)["status"],"UNKNOWN")
        self.assertEqual(state()["lease_state"],"UNKNOWN")
        self.c.execute("update e829_lab.workspace_lease set lease_expires_at=clock_timestamp()-interval '1 second'")
        self.assertEqual(state()["status"],"REVIEW_REQUIRED")
        self.c.execute("update e829_lab.drawing_journal set status='CONFLICT'")
        self.c.execute("update e829_lab.workspace_lease set lease_state='CONFLICT'")
        self.assertEqual(state()["lease_state"],"CONFLICT")
    def test_09_rollback_is_not_ack(self):
        with self.c.transaction(force_rollback=True):
            f=reserve(self.c)
            self.assertEqual(call(self.c,"DISPATCH",fence=f)["status"],"ADD_DISPATCHED")
        self.assertEqual(self.c.execute("select count(*) from e829_lab.drawing_journal").fetchone()[0],0)

def restart_prepare():
    with conn() as c:
        reset(c)
        f=reserve(c)
        assert call(c,"DISPATCH",fence=f)["status"]=="ADD_DISPATCHED"
        marker={"fence":f,"start":str(c.execute("select pg_postmaster_start_time()").fetchone()[0]),"hash":digest(raw())}
        Path(os.environ["E829_RESTART_MARKER"]).write_text(json.dumps(marker))
        print("Prepared committed dispatch with no actual ADD; marker recorded.")

def restart_verify():
    marker=json.loads(Path(os.environ["E829_RESTART_MARKER"]).read_text())
    with conn() as c:
        assert str(c.execute("select pg_postmaster_start_time()").fetchone()[0])!=marker["start"],"POSTMASTER_NOT_RESTARTED"
        assert c.execute("select status,fence_token,payload_sha256,action_bytes from e829_lab.drawing_journal").fetchone()==("ADD_DISPATCHED",marker["fence"],marker["hash"],raw())
        assert call(c,"RESERVE")["status"]=="STOP_FOR_REVIEW"
        assert call(c,"RESERVE",tag="L")["status"]=="STOP_FOR_REVIEW"
        assert call(c,"DISPATCH",fence=marker["fence"])["status"]=="BLOCKED"
        print("Actual isolated PostgreSQL server restart verified; persisted dispatch and no replay.")

if __name__=="__main__":
    if sys.argv[1:]==["prepare-restart"]:
        restart_prepare()
    elif sys.argv[1:]==["verify-restart"]:
        restart_verify()
    else:
        unittest.main(verbosity=2)
