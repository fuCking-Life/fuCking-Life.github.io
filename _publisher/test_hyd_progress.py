import tempfile
import unittest
from pathlib import Path
from hyd_progress import collect, read


class PreviewTests(unittest.TestCase):
    def test_incremental(self):
        snap = dict(as_of='2026-12-04',sse_corresponding='2026-12-03',universe_count=3,
                    d1={'sectors':[{'sector':'A','funds':[{'code':'1'}]}, {'sector':'B','funds':[{'code':'2'},{'code':'3'}]}]})
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); out=root/'out.json'; calls=[]; delayed=True
            def fetch(c):
                calls.append(c)
                return [dict(code=c,date=d,shares=v) for d,v in [('2026-12-02' if delayed and c=='3' else '2026-12-03',10000),('2026-12-04',20000 if c=='2' else 10000)]]
            def run():return collect(snap,root/'state',out,fetch)
            a=run();self.assertEqual((a['count'],a['sectors'][0]['flow'],a['sectors'][1]['flow'],a['sectors'][1]['missing']),(2,0,1,['3']))
            calls.clear();delayed=False;self.assertEqual(run()['count'],3);self.assertEqual(calls,['3']);calls.clear();run();self.assertFalse(calls)
            snap.update(as_of='2026-12-03',sse_corresponding='2026-12-02');run();self.assertEqual(read(out,{})['day'],'2026-12-04')
