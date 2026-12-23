#!/usr/bin/env python3
"""미국 주식 상장주식수를 네이버 월드스톡에서 받아 data/us-shares.json 에 저장한다(주 1회 갱신이면 충분).
시가총액이 비어 있는 종목을 화면에서 '주가 × 상장주식수'(추정)로 채우는 데 쓴다. 키 없이 공개 API 만 쓴다."""
import json, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data/us-shares.json'
H = {'User-Agent': 'Mozilla/5.0', 'Referer': 'https://stock.naver.com/'}
MAX_AGE = 7 * 86400


def shares(sym):
    for code in (sym, sym + '.O'):
        try:
            r = requests.get(f'https://api.stock.naver.com/stock/{code}/basic', headers=H, timeout=8)
            if r.status_code == 200:
                n = r.json().get('countOfListedStock')
                if isinstance(n, (int, float)) and n > 0:
                    return int(n)
        except Exception:
            pass
        time.sleep(0.05)
    return None


def implied(sym):
    """Yahoo 'Implied Shares Outstanding'(주식 종류 전체 합계). 알파벳처럼 종류가 여럿인 회사의 시가총액을 맞추는 데 쓴다."""
    import re
    try:
        r = requests.get(f'https://finance.yahoo.com/quote/{sym.replace(".", "-")}/key-statistics/', headers={'User-Agent': 'Mozilla/5.0'}, timeout=12)
        if r.status_code != 200:
            return None
        m = re.search(r'Implied Shares Outstanding[\s\S]{0,200}?(\d+(?:\.\d+)?)([BMK])', re.sub(r'<[^>]+>', ' ', r.text))
        if not m:
            return None
        return int(float(m.group(1)) * {'B': 1e9, 'M': 1e6, 'K': 1e3}[m.group(2)])
    except Exception:
        return None


def top_symbols(n=200):
    out = []
    for page in range(1, n // 100 + 1):
        d = requests.get(f'http://127.0.0.1:8766/api/terminal/equities?market=US&kind=stock&sort=marketCap&pageSize=100&page={page}', timeout=120).json()
        out += [r['symbol'] for r in d['items']]
    return out


def main():
    cat = json.loads((ROOT / 'data/us-catalog.json').read_text(encoding='utf8'))['items']
    syms = [x['symbol'] for x in cat if x.get('kind') == 'stock']
    old = json.loads(OUT.read_text(encoding='utf8')) if OUT.exists() else {'items': {}}
    items = old.get('items', {})
    now = time.time()
    todo = [s for s in syms if s not in items or now - items[s].get('at', 0) > MAX_AGE]
    print(f'대상 {len(syms)}개 중 갱신 {len(todo)}개', file=sys.stderr)
    with ThreadPoolExecutor(6) as ex:
        for s, n in zip(todo, ex.map(shares, todo)):
            items[s] = {'n': n, 'at': now}
    # 시가총액 상위 종목은 Yahoo 의 전체 종류 합계 주식수(imp)를 따로 받는다(하루 이상 지난 값만 다시)
    try:
        top = [x for x in top_symbols() if now - items.get(x, {}).get('impAt', 0) > 86400]
    except Exception as e:
        top = []
        print('상위 종목 조회 실패:', e, file=sys.stderr)
    for sym in top:
        n = implied(sym)
        items.setdefault(sym, {'n': None, 'at': now})
        if n:
            items[sym]['imp'] = n
        items[sym]['impAt'] = now
        time.sleep(0.4)
    OUT.write_text(json.dumps({'updatedAt': now, 'items': items}), encoding='utf8')
    ok = sum(1 for v in items.values() if v.get('n'))
    print(f'주식수 확보 {ok}/{len(items)}')


if __name__ == '__main__':
    main()
