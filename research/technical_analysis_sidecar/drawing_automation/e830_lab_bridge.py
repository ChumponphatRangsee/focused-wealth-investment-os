"""Local CI bridge only. No network provider, no production credentials.
Each invocation uses E8.29's exact loopback DB and committed autocommit SQL."""
import json
import sys
from psycopg.types.json import Jsonb
from e829_lab_durable_journal_test import conn, reset

def main():
    request=json.load(sys.stdin)
    if not isinstance(request,dict):
        raise RuntimeError("INVALID_TEST_REQUEST")
    with conn() as c:
        if request.get("op")=="RESET":
            reset(c)
            return {"lab_only":True}
        if request.get("op")=="READ_STATUS":
            return c.execute("select e829_lab.read_status()").fetchone()[0]
        if request.get("op")=="STATE":
            rows=c.execute("""select event_key,status,action_bytes,payload_sha256,
                fence_token::text,expected_workspace_version,drawing_id,lab_receipt,
                dispatched_at is not null
                from e829_lab.drawing_journal order by event_key""").fetchall()
            return {"lab_only":True,"rows":[dict(zip(("key","status","raw","hash",
                "fence","expected","drawing_id","receipt","dispatched"),r)) for r in rows]}
        if request.get("op") not in ("RESERVE","HOLD","DISPATCH","ABORT","UNKNOWN","COMMIT"):
            raise RuntimeError("UNSUPPORTED_TEST_OPERATION")
        # The query result is returned only AFTER the autocommit transaction.
        ack=c.execute("select e829_lab.transition(%s,%s,%s,%s,%s,%s::jsonb)",
            (request["op"],request["key"],request["raw"],request["expected"],
             request.get("fence"),Jsonb(request["receipt"]) if request.get("receipt") is not None else None)).fetchone()[0]
        if ack.get("status")=="PENDING":
            # Translate duration rather than mixing historical fixture clock and DB wall time.
            row=c.execute("""select greatest(0,floor(extract(epoch from
                (lease_expires_at-clock_timestamp()))*1000))::bigint
                from e829_lab.workspace_lease where workspace_id='Bff6ymmQ' and active_event_key=%s""",
                (request["key"],)).fetchone()
            if row is None:
                raise RuntimeError("PENDING_LEASE_MISSING")
            ack["remaining_ms"]=row[0]
        return ack

if __name__=="__main__":
    print(json.dumps(main(),separators=(",",":")))
