"""Build the public status page from the actual published payloads, not job dates."""
import json
import re
from html import escape

import sitegen
from hyd_progress import read, write


def embedded(path, key):
    text = path.read_text(encoding='utf8')
    return json.loads(re.search(fr'id="{key}">(.*?)</script>', text, re.S)[1])


def complete_minutes(item, base):
    slots = base['slots']
    names = {c['name'] for c in base['channels'] if c['type'] != '护盘核心'}
    series = [item] + [item.get('channels', {}).get(n, {}) for n in names]
    return (len(slots) == len(set(slots)) == 48 and len(series) == 5 and
            all([r['t'] for r in s.get('timeline', [])] == slots for s in series))


def build(site):
    gjd = embedded(site/'gjd/index.html', 'data-json')
    industry = embedded(site/'hyd/index.html', 'records')
    ex = read(site/'hyd/exchange.json', {})
    home = read(site/'_publisher/hyd-home.json', {})
    day = gjd['updated']
    snap = industry['dates'][-1]
    if not (day == gjd['dates'][-1] == gjd['futures']['dates'][-1] == gjd['members']['date']
            == read(site/'_publisher/gjd-home.json', {})['date'] and home['as_of'] == snap):
        raise ValueError('homepage and dashboard dates differ')
    etfs = gjd['etfs']
    if len({e['code'] for e in etfs}) != 18 or any(gjd['series'][e['code']]['flow'][-1] is None for e in etfs):
        raise ValueError('incomplete ETF close')
    intr = gjd['intraday']
    base = intr['base']
    complete = [d for d,t in intr['timelines'].items() if complete_minutes(t,base)]
    missing = [d for d in gjd['dates'][-5:] if d not in complete]
    report = max(industry['reports'], default='')
    data = dict(close=day, futures=gjd['members']['date'], baseline=base['asof'],
                intraday=max(complete,default=''), gaps=missing, exchange=ex['day'],
                covered=ex['count'], total=ex['total'], roster=ex['roster'],
                jisilu=snap, archive=report,
                validation=min((g['to'] for g in intr['validation'].values()),default=''),
                first_alert=min((r['to'] for g in gjd['first_alert'].values() for r in g.values()),default=''))
    latest = max(day,ex['day'])
    blocks = []

    def row(name, date, note, path, pending=False):
        cls = 'pending' if pending else ''
        blocks.append(f'<div class="series {cls}"><a href="{escape(path)}">{name}</a>'
                      f'<time>{escape(date or "暂无")}</time><span>{escape(note)}</span></div>')

    blocks.append('<h2>追踪国家队</h2>')
    row('宽基 ETF 盘后',day,f"18/18 只 · {len({e['index'] for e in etfs})} 个指数，份额、价格和成交额齐全",'/gjd/#close',day<latest)
    prelim = read(site/'gjd/close-prelim.json',{})
    if prelim.get('day','')>day:
        n = sum(r['flow'] is not None for r in prelim['rows'])
        row('盘后初报',prelim['day'],f'{n}/18 只可比，未计入完整复盘','/gjd/',True)
    row('股指期货',day,'IH、IF、IC、IM · 已披露合约多空前 20 名','/gjd/',day<latest)
    row('五分钟归档',data['intraday'],'近 5 日缺口：'+'、'.join(missing) if missing else '近 5 个交易日 · 每日 5 组各 48 个时点','/gjd/',bool(missing))
    row('盘中基线',base['asof'],'前 20 个交易日，用于下一交易日评分','/gjd/',base['asof']<latest)
    blocks.append('<h2>行业 ETF</h2>')
    row('交易所盘后',ex['day'],f"{ex['count']}/{ex['total']} 只可比 · 固定名单取自 {ex['roster']}",'/hyd/#exchange',ex['day']<latest or ex['count']<ex['total'])
    progress = read(site/'hyd/progress.json',{})
    if progress.get('day','')>snap:
        row('集思录初报',progress['day'],f"{progress['count']}/{progress['total']} 只，未并入完整榜单",'/hyd/',True)
    row('集思录盘前',snap,'对应盘后约为 '+home['sse_corresponding'],'/hyd/',home['sse_corresponding']<latest)
    row('全市场日报',report,'5 日流入流出、逆势吸筹等 · 最近完整期',f'/hyd/reports/{report}/' if report else '/hyd/',report<snap)
    blocks.append('<h2>历史研究</h2>')
    for key,name in [('validation','观察组验证'),('first_alert','首次预警研究')]:
        row(name,data[key],'历史研究样本截至日，独立于盘中归档','/gjd/',data[key]<latest)
    body = '<section class="health"><h1>ETF 数据状态</h1><p>日期为各项数据的实际截止日。橙色表示覆盖不全或落后于可比数据。</p>'+''.join(blocks)+'</section>'
    css = '''<style>
.health{max-width:850px;margin:36px auto 64px;font-variant-numeric:tabular-nums}
.health h1{font-size:26px;margin-bottom:8px}.health h2{font-size:18px;margin:28px 0 8px}
.health p,.series span{color:var(--ink-2);font-size:14px}.series{display:grid;grid-template-columns:150px 120px auto;gap:8px;border-top:1px solid var(--rule);padding:13px 0;align-items:baseline}
.series time{color:var(--key);font-weight:600}.series.pending time{color:var(--ask)}
@media(max-width:690px){.series{grid-template-columns:auto max-content;gap:4px}.series span{grid-column:1/-1}}
</style>'''
    shell = sitegen.Shell(sitegen.asset_version(site),int(latest[:4]),sitegen.build_nav())
    page = shell.page(title='ETF 数据状态',description='交易所、盘中归档与行业榜单的覆盖情况',path='/status/',body=body,extra_head=css)
    write(site/'status/data.json',data)
    (site/'status/index.html').write_bytes(page.encode())
    return data
