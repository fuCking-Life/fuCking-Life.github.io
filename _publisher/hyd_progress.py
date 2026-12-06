"""Incremental industry share preview. Never writes the full-market archive."""
import argparse
import json
import math
import os
import sys
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile


def read(path, default):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default


def write(path, value):
    if read(path, None) == value:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as tmp:
        json.dump(value, tmp, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    os.replace(tmp.name, path)


def collect(snapshot, cache_dir, output, fetch):
    day, prev = snapshot['as_of'], snapshot['sse_corresponding']
    if date.fromisoformat(prev) >= date.fromisoformat(day):
        raise ValueError('Invalid snapshot dates')
    sectors = {s['sector']: [f['code'] for f in s['funds']] for s in snapshot['d1']['sectors']}
    codes = [c for group in sectors.values() for c in group]
    if not codes or len(codes) != len(set(codes)) or len(codes) != snapshot['universe_count']:
        raise ValueError('Expected the complete dated industry roster, not the arriving subset')
    path = cache_dir / f'{day}.json'
    state = read(path, dict(previous=prev, sectors=sectors, verified={}))
    if state['previous'] != prev or state['sectors'] != sectors:
        raise ValueError('Date or universe changed during collection')
    verified = state['verified']
    for code in codes:
        if code in verified:
            continue
        vals = {r['date']: r['shares'] for r in fetch(code) if r['code'] == code and
                r['date'] in (day, prev) and isinstance(r['shares'], (int,float)) and
                math.isfinite(r['shares']) and r['shares'] > 0}
        if day in vals and prev in vals:
            verified[code] = vals[day] - vals[prev]  # Raw unit: 10,000 shares.
            write(path, state)
    groups = []
    for name, members in sectors.items():
        known = [verified[c] for c in members if c in verified]
        groups.append(dict(name=name, count=len(known), total=len(members),
                           flow=sum(known)/10000 if known else None,
                           missing=[c for c in members if c not in verified]))
    summary = dict(day=day, previous=prev, count=len(verified), total=len(codes), sectors=groups)
    old = read(output, {})
    if verified and (old.get('day','') < day or (old.get('day') == day and old['count'] <= len(verified))):
        write(output, summary)
    return summary


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('snapshot','analysis','cache-dir'):
        p.add_argument('--'+name, type=Path, required=True)
    p.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1]/'hyd/progress.json')
    a = p.parse_args()
    sys.path.insert(0,str(a.analysis.resolve()))
    from fetcher import create_session, fetch_etf_history
    with create_session() as session:
        result = collect(read(a.snapshot, {}), a.cache_dir, a.output,
                         lambda c: fetch_etf_history(c, session=session, limit=50))
    print(f"{result['day']}: {result['count']}/{result['total']}")
