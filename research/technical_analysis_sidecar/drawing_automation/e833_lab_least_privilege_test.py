"""E8.33 COPY-only capability test. Never execute against a remote server.
Uses an isolated e829_lab_ci fixture; no production credentials or provider calls.
"""
import unittest
import psycopg
from psycopg.types.json import Jsonb
from e829_lab_durable_journal_test import conn, fixture, reset, raw, key, fake_receipt, HERE

OWNER = "e833_lab_owner"
WRITER = "e833_lab_writer"
WRITER_DSN = "postgresql://e833_lab_writer:e833_ci_only@127.0.0.1:5432/e829_lab_ci"

def setup():
    fixture()
    with conn() as c:
        with c.transaction():
            assert c.execute("select current_database(),current_user,to_regnamespace('fwios_chart_internal')").fetchone() == ("e829_lab_ci","postgres",None)
            c.execute("""
                CREATE ROLE e833_lab_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
                CREATE ROLE e833_lab_writer LOGIN PASSWORD 'e833_ci_only' NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
                REVOKE CREATE,TEMPORARY ON DATABASE e829_lab_ci FROM PUBLIC;
                REVOKE ALL ON SCHEMA public FROM PUBLIC;
                GRANT CONNECT ON DATABASE e829_lab_ci TO e833_lab_writer;
                GRANT USAGE,CREATE ON SCHEMA e829_lab TO e833_lab_owner;
                GRANT USAGE ON SCHEMA e829_lab TO e833_lab_writer;
                GRANT SELECT ON e829_lab.drawing_journal,e829_lab.workspace_lease TO e833_lab_owner;
                GRANT INSERT(event_key,workspace_id,is_test,status,fence_token,expected_workspace_version,lease_expires_at,chart_index,agent_id,payload_sha256,action_encoding,action_bytes,incident_reason)
                    ON e829_lab.drawing_journal TO e833_lab_owner;
                GRANT UPDATE(status,incident_reason,updated_at,dispatched_at,drawing_id,confirmed_workspace_version,lab_receipt)
                    ON e829_lab.drawing_journal TO e833_lab_owner;
                GRANT UPDATE(fence_counter,active_event_key,lease_state,lease_expires_at,updated_at)
                    ON e829_lab.workspace_lease TO e833_lab_owner;
                CREATE POLICY e833_j_read ON e829_lab.drawing_journal FOR SELECT TO e833_lab_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test);
                CREATE POLICY e833_j_insert ON e829_lab.drawing_journal FOR INSERT TO e833_lab_owner WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test AND agent_id='agent:e829-copy-test');
                CREATE POLICY e833_j_update ON e829_lab.drawing_journal FOR UPDATE TO e833_lab_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test) WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test AND agent_id='agent:e829-copy-test');
                CREATE POLICY e833_l_read ON e829_lab.workspace_lease FOR SELECT TO e833_lab_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test);
                CREATE POLICY e833_l_update ON e829_lab.workspace_lease FOR UPDATE TO e833_lab_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test) WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test);
                INSERT INTO e829_lab.workspace_lease(workspace_id,is_test) VALUES ('__FWIOS_RECOVERY_PROBE__',true);
            """)
            # Recompile only the exact lab transition/read bodies. No production source is changed.
            src=(HERE/"e829_lab_durable_journal.sql").read_text()
            for start,end in (("CREATE FUNCTION e829_lab.transition(", "END $$;"),
                              ("CREATE FUNCTION e829_lab.read_status()", "$read$;")):
                part=src[src.index(start):]
                part=part[:part.index(end)+len(end)]
                assert part.count("SECURITY INVOKER")==1
                assert part.count("current_user<>'postgres'")==1
                part=part.replace("CREATE FUNCTION","CREATE OR REPLACE FUNCTION",1)
                part=part.replace("SECURITY INVOKER","SECURITY DEFINER",1)
                part=part.replace("current_user<>'postgres'","current_user<>'e833_lab_owner' OR session_user<>'e833_lab_writer'",1)
                c.execute(part)
            c.execute("""
                ALTER FUNCTION e829_lab.transition(text,text,text,bigint,bigint,jsonb) OWNER TO e833_lab_owner;
                ALTER FUNCTION e829_lab.read_status() OWNER TO e833_lab_owner;
                REVOKE CREATE ON SCHEMA e829_lab FROM e833_lab_owner;
                REVOKE ALL ON FUNCTION e829_lab.transition(text,text,text,bigint,bigint,jsonb),e829_lab.read_status()
                    FROM PUBLIC,anon,authenticated,service_role;
                GRANT EXECUTE ON FUNCTION e829_lab.transition(text,text,text,bigint,bigint,jsonb),e829_lab.read_status()
                    TO e833_lab_writer;
            """)

def writer():
    # The existing operator connection checks the fixed environment before any login.
    with conn(): pass
    c=psycopg.connect(WRITER_DSN,autocommit=True,connect_timeout=5)
    assert c.execute("select current_database(),current_user,session_user").fetchone()==("e829_lab_ci",WRITER,WRITER)
    return c

def invoke(c, op, fence=None, receipt=None, event=None, body=None):
    return c.execute("select e829_lab.transition(%s,%s,%s,%s,%s,%s::jsonb)",
        (op,event or key(),body or raw(),40,fence,Jsonb(receipt) if receipt is not None else None)).fetchone()[0]

class LeastPrivilege(unittest.TestCase):
    @classmethod
    def setUpClass(cls): setup()
    def setUp(self):
        with conn() as c: reset(c)
        self.w=writer()
        self.addCleanup(self.w.close)
    def test_allowed_lifecycle(self):
        self.assertEqual(self.w.execute("select e829_lab.read_status()").fetchone()[0]["status"],"CLEAR")
        ack=invoke(self.w,"RESERVE")
        self.assertEqual(ack["status"],"PENDING")
        f=int(ack["fence"])
        self.assertEqual(invoke(self.w,"DISPATCH",f)["status"],"ADD_DISPATCHED")
        self.assertEqual(invoke(self.w,"COMMIT",f,fake_receipt())["status"],"COMMITTED_TEST_ONLY")
        self.assertEqual(invoke(self.w,"RESERVE")["status"],"DUPLICATE_NOOP")
        self.assertEqual(self.w.execute("select e829_lab.read_status()").fetchone()[0]["status"],"CLEAR")
        with conn() as c:
            self.assertEqual(c.execute("select status,lab_receipt from e829_lab.drawing_journal").fetchone(),("COMMITTED",fake_receipt()))
    def test_denied_direct_access(self):
        for sql in (
            "select * from e829_lab.drawing_journal",
            "select * from e829_lab.workspace_lease",
            "insert into e829_lab.drawing_journal(event_key) values ('forbidden')",
            "update e829_lab.workspace_lease set fence_counter=99",
            "delete from e829_lab.drawing_journal",
            "truncate e829_lab.workspace_lease",
            "create table e829_lab.forbidden(id int)",
            "create temporary table forbidden(id int)",
            "set role e833_lab_owner",
            "set role postgres",
            "set session authorization postgres",
        ):
            with self.subTest(sql=sql), self.assertRaises(psycopg.errors.InsufficientPrivilege):
                self.w.execute(sql)
    def test_denied_wrong_scope_and_stale_fence(self):
        self.assertEqual(invoke(self.w,"RESERVE",event="__FWIOS_RECOVERY_PROBE__")["status"],"BLOCKED")
        f=int(invoke(self.w,"RESERVE")["fence"])
        self.assertEqual(invoke(self.w,"DISPATCH",f+1)["status"],"STOP_FOR_REVIEW")
        self.assertEqual(invoke(self.w,"HOLD",f)["status"],"PENDING")
        self.assertEqual(invoke(self.w,"DISPATCH",f)["status"],"STOP_FOR_REVIEW")
        self.assertEqual(invoke(self.w,"ABORT",f)["status"],"ABORTED")
    def test_unknown_never_replays(self):
        f=int(invoke(self.w,"RESERVE")["fence"])
        self.assertEqual(invoke(self.w,"DISPATCH",f)["status"],"ADD_DISPATCHED")
        self.assertEqual(invoke(self.w,"UNKNOWN",f)["status"],"UNKNOWN")
        self.assertEqual(invoke(self.w,"RESERVE")["status"],"STOP_FOR_REVIEW")
        self.assertEqual(self.w.execute("select e829_lab.read_status()").fetchone()[0]["status"],"REVIEW_REQUIRED")
    def test_role_metadata_and_nonwriter_denied(self):
        with conn() as c:
            rows=c.execute("select rolname,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolinherit,rolcanlogin from pg_roles where rolname in (%s,%s) order by rolname",(OWNER,WRITER)).fetchall()
            self.assertEqual(rows,[(OWNER,False,False,False,False,False,False,False),(WRITER,False,False,False,False,False,False,True)])
            for role in ("anon","authenticated","service_role"):
                for signature in ("e829_lab.read_status()","e829_lab.transition(text,text,text,bigint,bigint,jsonb)"):
                    self.assertFalse(c.execute("select has_function_privilege(%s,%s,'EXECUTE')",(role,signature)).fetchone()[0])
                self.assertFalse(c.execute("select has_schema_privilege(%s,'e829_lab','USAGE')",(role,)).fetchone()[0])
            self.assertFalse(c.execute("select pg_has_role(%s,%s,'MEMBER')",(WRITER,OWNER)).fetchone()[0])
            self.assertFalse(c.execute("select has_schema_privilege(%s,'e829_lab','CREATE')",(OWNER,)).fetchone()[0])
            c.execute("set role e833_lab_owner")
            try:
                self.assertEqual(c.execute("select workspace_id from e829_lab.workspace_lease").fetchall(),[("Bff6ymmQ",)])
                self.assertFalse(c.execute("select has_table_privilege(current_user,'e829_lab.drawing_journal','DELETE')").fetchone()[0])
                self.assertFalse(c.execute("select has_column_privilege(current_user,'e829_lab.drawing_journal','action_bytes','UPDATE')").fetchone()[0])
            finally: c.execute("reset role")

if __name__=="__main__":
    unittest.main(verbosity=2)
