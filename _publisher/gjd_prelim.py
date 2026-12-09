"""Build the partially reported close without changing the full-close dataset."""
import json
import re
import sqlite3
import sys
from datetime import date
from pathlib import Path


def build(db, blog, day):
    date.fromisoformat(day)
    page = (blog/'gjd/index.html').read_text(encoding='utf8')
    data = json.loads(re.search(r'id="data-json">(.*?)</script>', page, re.S)[1])
    if day <= data['updated']:
        return
    with sqlite3.connect(db.resolve().as_uri()+'?mode=ro', uri=True) as conn:
        prev, = conn.execute('select max(date) from shares where date<?', (day,)).fetchone()
        rows = []
        for e in data['etfs']:
            c = e['code']
            q = conn.execute('select close,vwap,amount_yi from kline where date=? and code=?', (day,c)).fetchone()
            if not q or not all(n and n>0 for n in q):
                raise ValueError(('missing quote',day,c))
            sizes = dict(conn.execute('select date,shares_yi from shares where code=? and date in (?,?) and shares_yi>0', (c,prev,day)))
            delta = sizes[day]-sizes[prev] if len(sizes)==2 else None
            rows.append(dict(code=c,index=e['index'],name=e['name'],close=q[0],amount=q[2],delta=delta,flow=None if delta is None else delta*q[1]))
        ranks = list(conn.execute('select product,contract,side,count(distinct rank),min(rank),max(rank),sum(chg) from futures_members where date=? group by product,contract,side',(day,)))
        futures = {}
        for product in ('IH','IF','IC','IM'):
            subset = [r for r in ranks if r[0]==product]
            if not subset or any(r[3:6]!=(20,1,20) for r in subset) or any({r[2] for r in subset if r[1]==k}!={'L','S'} for k in {r[1] for r in subset}):
                raise ValueError(('incomplete ranks',product))
            futures[product] = sum(r[6] if r[2]=='L' else -r[6] for r in subset)
    out = blog/'gjd/close-prelim.json'
    if out.exists():
        old=json.loads(out.read_text(encoding='utf8'))
        if old['day']>day or (old['day']==day and {r['code'] for r in old['rows'] if r['flow'] is not None}-{r['code'] for r in rows if r['flow'] is not None}):
            raise ValueError('Refusing to regress published coverage')
    out.write_bytes(json.dumps(dict(day=day,previous=prev,rows=rows,futures=futures),ensure_ascii=False,allow_nan=False,separators=(',',':')).encode())


if __name__=='__main__':
    build(Path(sys.argv[1]),Path(__file__).resolve().parents[1],sys.argv[2])
