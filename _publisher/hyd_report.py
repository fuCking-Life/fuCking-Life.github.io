"""Publish the original dated ETF report separately from recomputed history."""
import csv
import json
import re
import shutil
from collections import defaultdict
from html import escape


def table(header, rows):
    def cells(tag, row):
        return '<tr>' + ''.join(f'<{tag}>{escape(v)}</{tag}>' for v in row) + '</tr>'
    return ('<div class="scroll"><table><thead>' + cells('th', header) + '</thead><tbody>'
            + ''.join(cells('td', row) for row in rows) + '</tbody></table></div>')


def publish(src, dest, day, shell, css):
    src_file = src / 'csv' / f'daily_quick_{day}.csv'
    sections = defaultdict(list)
    contra = []
    active = None
    summary = None
    with src_file.open(encoding='utf-8-sig', newline='') as handle:
        for row in csv.reader(handle):
            if not any(row):
                active = None
                continue
            key, *values = row
            if key:
                active = key
            if key == '市场概览':
                summary = re.fullmatch(r'监控ETF(\d+);份额增加(\d+);份额减少(\d+);无变动(\d+);全市场净份额\(万\)([+-]?\d+)', values[0])
            elif not key and active == '逆势吸筹':
                name, units, _ = values[0].rsplit(' ', 2)
                contra.append([name, units.removesuffix('亿')])
            elif key:
                sections[key].append(values)
    if not summary:
        raise ValueError(f'{src_file}: unexpected market summary')
    n, up, down, flat, net = map(int, summary.groups())
    if n != up + down + flat:
        raise ValueError(f'{day}: inconsistent ETF counts')
    overview = f'{n} 只 ETF · 份额增加 {up} 只、减少 {down} 只、持平 {flat} 只 · 合计 {net/10000:+.2f} 亿份'
    highlights = []
    parts = [f'<article class="review"><a href="/hyd/">返回行业 ETF 复盘</a><h1>{day} 板块资金日报</h1><p>{overview}</p>']
    def block(slug, title, note, header, rows, teaser=None):
        if teaser is not None:
            highlights.append(dict(title=title, anchor=slug, count=len(rows), leaders=teaser))
        parts.append(f'<section id="{slug}"><h2>{title}</h2><p>{note}</p>' + (table(header, rows) if rows else '<p>原日报无此项记录。</p>') + '</section>')
    block('contra', '当日逆势吸筹', '全市场份额净减超过 5 亿份时，列出份额仍增加的板块。不要求板块下跌，也不能识别买方身份。', ['板块','当日净增（亿份）'], contra, contra[:3])
    for slug, title in [('inflow','5日净流入TOP10'), ('outflow','5日净流出TOP10')]:
        rows = [[r[i] for i in (0,2,1,4)] for r in sections[title][1:]]
        block(slug,title,'按原日报的 5 日份额净变化排序，单位为亿份，不是亿元。',['板块','5日','3日','10日'],rows,[r[:2] for r in rows[:3]])
    for slug, key, note in [('turn','方向反转','3 日和 5 日份额净变化异号，且 5 日净变化的绝对值超过 1 亿份。'), ('rotation','资金轮动','两侧各取近 5 日排名前五，同一行不代表同一笔钱发生了转移。'), ('signals','信号榜','建仓、抱团、出货为模型标签；累计份额保留信号模型口径，不与上方流向榜拼接。'), ('changes','信号变化','各类信号发生变化的 ETF 只数。'), ('broad','【宽基指数】','分类沿用原日报。'), ('industry','【行业板块】','分类沿用原日报。')]:
        vals = sections[key]
        if not vals:
            continue
        header = [v.replace('(亿)','(亿份)') for v in vals[0] if v]
        if slug == 'rotation':
            header = ['流出板块','净变化（亿份）','流入板块','净变化（亿份）']
        if slug in ('broad','industry'):
            header = header[:6]  # Exclude the unverified price-return column.
        rows = [r[:len(header)] for r in vals[1:]]
        if slug == 'rotation':
            rows = [[v.removesuffix('亿') if i in (1,3) else v for i,v in enumerate(r)] for r in rows]
        block(slug,key.strip('【】'),note,header,rows)
    dest.mkdir(parents=True,exist_ok=True)
    links = []
    for prefix, label in [('daily_quick','完整板块日报 TXT'),('etf_signals','逐只 ETF 信号 TXT')]:
        file = src/'reports'/f'{prefix}_{day}.txt'
        if file.exists():
            shutil.copyfile(file, dest/file.name)
            links.append(f'<a href="{file.name}">{label}</a>')
    nav = ' · '.join(f'<a href="#{a}">{label}</a>' for a,label in [('contra','逆势吸筹'),('inflow','5日流入'),('outflow','5日流出'),('turn','反转'),('rotation','轮动'),('signals','信号榜'),('changes','信号变化')] if any(f'id="{a}"' in p for p in parts))
    parts.insert(1,'<p>'+nav+'</p><p>'+' · '.join(links)+'</p>')
    path = f'/hyd/reports/{day}/'
    page = shell.page(title=f'{day} 板块资金日报',description=overview,path=path,current='hyd',body=''.join(parts)+'</article>',extra_head=css)
    (dest/'index.html').write_text(page,encoding='utf-8')
    (dest/'summary.json').write_text(json.dumps(dict(path=path,overview=overview,highlights=highlights),ensure_ascii=False),encoding='utf-8')
