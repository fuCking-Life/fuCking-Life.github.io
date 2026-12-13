"""Build the independent /hyd/ page from a published universe and local Jisilu history."""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path
from sitegen import Shell, build_nav
from hyd_report import publish

ROOT = Path(__file__).resolve().parents[1]

def build(db, snapshot, report_dir=None):
    source = json.loads(snapshot.read_text(encoding='utf-8'))
    end = source['as_of']
    sectors = {s['sector']: [(f['code'], f['name']) for f in s['funds']] for s in source['d1']['sectors']}
    names = {code for funds in sectors.values() for code, _ in funds}
    if len(names) != source['universe_count'] or len(names) != sum(map(len, sectors.values())):
        raise ValueError('Universe count or ETF uniqueness mismatch')
    con = sqlite3.connect(db.resolve().as_uri()+'?mode=ro', uri=True)
    try:
        dates = sorted(r[0] for r in con.execute('SELECT DISTINCT 日期 FROM etf_daily WHERE 日期<=? ORDER BY 日期 DESC LIMIT 42',(end,)))
        if len(dates)<22 or dates[-1]!=end or dates[-2]!=source['sse_corresponding']:
            raise ValueError('Missing history or snapshot date mismatch')
        series = {c:[None]*len(dates) for c in sorted(names)}
        pos = {d:i for i,d in enumerate(dates)}
        for code,d,units,price,amount,nav,nav_date in con.execute('SELECT ETF代码,日期,"总份额(万份)",现价,"成交额(万)",基金净值,净值日期 FROM etf_daily WHERE 日期 BETWEEN ? AND ?', (dates[0],end)):
            if code in series:
                series[code][pos[d]]=[units if units and units>0 else None,price if price and price>0 else None,
                                      amount if amount and amount>0 else None,nav if nav_date==d and nav and nav>0 else None]
    finally:
        con.close()
    def version(p):return hashlib.sha256((ROOT/p).read_bytes()).hexdigest()[:10]
    shell=Shell(version('css/site.css'),int(end[:4]),build_nav())
    css=f'<link rel="stylesheet" href="/hyd/review.css?v={version("hyd/review.css")}">'
    reports={}
    # Keep a link to the last verified archive even if it predates the chart.
    prior=sorted(p for p in (ROOT/'hyd/reports').glob('*/summary.json') if p.parent.name < dates[20])
    if prior:
        reports[prior[-1].parent.name]=json.loads(prior[-1].read_text(encoding='utf8'))
    for day in dates[20:]:
        dest=ROOT/'hyd/reports'/day
        if report_dir and (report_dir/'csv'/f'daily_quick_{day}.csv').is_file():
            publish(report_dir,dest,day,shell,css)
        if (dest/'summary.json').is_file():
            reports[day]=json.loads((dest/'summary.json').read_text(encoding='utf-8'))
    payload=json.dumps(dict(dates=dates,sectors=sectors,series=series,reports=reports),ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    body=(ROOT/'_publisher/templates/hyd.html').read_text(encoding='utf-8').replace('<!--DATA-->',f'<script type="application/json" id="records">{payload}</script>')
    def script(p):return f'<script defer src="/{p}?v={version(p)}"></script>\n'
    page=Shell(version('css/site.css'),int(end[:4]),build_nav()).page(title='行业 ETF 复盘',description='行业与主题 ETF 的价格、份额变化和参与广度',path='/hyd/',current='hyd',body=body,extra_head=f'<link rel="stylesheet" href="/hyd/review.css?v={version("hyd/review.css")}">',extra_body=''.join(script(p) for p in ['gjd/echarts.min.js','hyd/review-math.js','hyd/review.js']))
    (ROOT/'hyd/index.html').write_bytes(page.encode('utf-8'));print(end,len(sectors),len(names),len(dates))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--db',type=Path,required=True);parser.add_argument('--snapshot',type=Path,required=True);parser.add_argument('--report-dir',type=Path,help='Analysis output folder containing csv/ and reports/');a=parser.parse_args();build(a.db,a.snapshot,a.report_dir)
