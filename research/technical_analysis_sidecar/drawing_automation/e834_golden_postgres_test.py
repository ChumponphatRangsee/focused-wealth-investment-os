"""Independent canonical wire implementation and hash vectors; COPY-only PostgreSQL."""
import hashlib
import json
import re
import unittest
from decimal import Decimal
from pathlib import Path
from e829_lab_durable_journal_test import conn

HERE = Path(__file__).resolve().parent
VECTORS = json.loads((HERE/"e834_golden_vectors.json").read_text(), parse_float=Decimal)
def reject(): raise ValueError("INVALID_E834_CANONICAL_ACTION")
def pairs(items):
    out = {}
    for k,v in items:
        if k in out: reject()
        out[k] = v
    return out
def exact(o, keys): return type(o) is dict and set(o) == set(keys.split())
def integer(n): return type(n) is int and 0 <= n <= 9007199254740991
def ms(n): return integer(n) and 10**12 <= n < 10**13
def text(o):
    if type(o) is str:
        if not re.fullmatch(r"[\x20-\x7e]+",o): reject()
        return json.dumps(o,ensure_ascii=True,separators=(",",":"))
    if integer(o): return str(o)
    if type(o) is Decimal and o.is_finite() and 0 < o <= 10**7:
        s = format(o,"f")
        if "." in s: s = s.rstrip("0").rstrip(".")
        if "." in s and len(s.split(".")[1]) > 8: reject()
        return s
    if type(o) is list: return "["+",".join(map(text,o))+"]"
    if type(o) is dict: return "{"+",".join(text(k)+":"+text(o[k]) for k in sorted(o))+"}"
    reject()
def encode(a):
    if not exact(a,"event_key agent_id chartIndex tool text anchors style engine_sha analysis_id closed_at_ms"): reject()
    m=re.fullmatch(r"Bff6ymmQ\|BYBIT_SPOT\|BTCUSDT\|(4H|1D)\|(4H|1D):([HL]):([0-9]{13}):BREAK",a["event_key"])
    if not m or m[1]!=m[2] or a["agent_id"]!="agent:e829-copy-test" or a["engine_sha"]!="c9389300541f66e973b6ecd1d9be986c768162a7": reject()
    if not re.fullmatch(r"ta-analysis-sha256-v1:[0-9a-f]{64}",a["analysis_id"]): reject()
    if not integer(a["chartIndex"]) or a["chartIndex"]!=(0 if m[1]=="4H" else 1) or a["tool"]!="HorizontalLine": reject()
    t=a["closed_at_ms"]; period=14400000 if m[1]=="4H" else 86400000
    if not ms(t) or not ms(int(m[4])) or t%period or int(m[4])>=t: reject()
    suffix=f" {m[1]} {m[2]}:{m[3]}:{m[4]}:BREAK"
    kind=next((k for k in ("BOS","CHOCH") if a["text"]=="FWIOS "+k+suffix),None)
    if not kind or type(a["anchors"]) is not list or len(a["anchors"])!=1: reject()
    p=a["anchors"][0]
    if not exact(p,"role time price") or p["role"]!="point" or not integer(p["time"]) or p["time"]!=t: reject()
    n=p["price"]
    if type(n) not in (int,Decimal) or not Decimal(n).is_finite() or not 0<n<=10**7: reject()
    s=a["style"]
    if not exact(s,"color lineStyle lineWidth") or not integer(s["lineWidth"]) or s["lineWidth"]!=2: reject()
    if s["lineStyle"]!=("dashed" if kind=="CHOCH" else "solid") or s["color"]!=("#E49A34" if kind=="CHOCH" else "#2EAB64" if m[3]=="H" else "#D95763"): reject()
    return text(a)
def parse(raw):
    if type(raw) is not str or len(raw)>16384 or not re.fullmatch(r"[\x20-\x7e]+",raw): reject()
    a=json.loads(raw,object_pairs_hook=pairs,parse_float=Decimal,parse_constant=lambda _:reject())
    if raw!=encode(a): reject()
    return raw
class Golden(unittest.TestCase):
    def test_python_postgres_hashes(self):
        with conn() as c:
            for v in VECTORS:
                raw=encode(v["action"])
                self.assertEqual(parse(raw),raw)
                self.assertEqual(hashlib.sha256(raw.encode("utf8")).hexdigest(),v["sha256"])
                self.assertEqual(c.execute("select encode(sha256(convert_to(%s,'UTF8')),'hex')",(raw,)).fetchone()[0],v["sha256"])
    def test_duplicate_and_numeric_aliases(self):
        s=encode(VECTORS[0]["action"])
        for bad in (s.replace('"chartIndex":0','"chartIndex":0,"chartIndex":0'),
                    s.replace('"chartIndex":0','"chartIndex":0,"chart\\u0049ndex":0'),
                    s.replace('"price":60001.125','"price":60001.125,"price":60001.125'),
                    s.replace("60001.125","60001.1250"),s.replace("60001.125","6.0001125e4"),
                    s.replace("60001.125","60001.12500000000001"),s.replace('"chartIndex":0','"chartIndex":-0')," "+s):
            with self.subTest(raw=bad), self.assertRaises(ValueError): parse(bad)
if __name__=="__main__": unittest.main(verbosity=2)
