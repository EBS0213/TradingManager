# -*- coding: utf-8 -*-
"""
한국거래소 정규장 가격으로 맞추기.

네이버 일봉은 2026-09-14 부터 **지난날의 종가(일부 날은 고가·저가도)에 저녁 시간외 가격**을 담습니다.
장중·장마감 직후에 받을 때는 맞지만, 다음 날 다시 받으면 바뀌어 있어 등락률의 기준이 틀어집니다
(2026-12-23 삼성전자 180,800 → 182,300). 거래량은 정규장 그대로입니다.

  · 오늘과 전 거래일 — 네이버 실시간 시세(50종목씩)의 정규장 시·고·저·종가와 전일 기준가로 맞춥니다.
  · 16시부터는 시간외 거래가 시세와 일봉의 오늘 값도 움직입니다. 그때는 정규장 분봉(09:00~15:59)으로
    고·저·종가를 정합니다(종가 = 15:30 동시호가 체결가).
  · 장이 끝난 뒤 받아 둔 날은 official=True 로 굳혀, 다음부터 다시 덮지 않습니다.
  · 놓친 날 — 일별 시세의 '전일 대비' 로 그 전날의 정규장 종가를 되짚습니다.
"""
from __future__ import annotations
import concurrent.futures as cf
import datetime as dt
import pandas as pd

SINCE = pd.Timestamp('2026-09-14')     # 이날부터 시간외 가격이 섞입니다
CLOSE_AT = dt.time(15, 31)             # 정규장 종가가 정해지는 시각
AFTER_HOURS = dt.time(16, 0)            # 이때부터 시세에 시간외 가격이 섞입니다
SAME = 0.005                           # 시가가 이만큼 안쪽으로 같으면 가격 조정(분할·감자 등)이 없던 것
LOW, HIGH = 0.53, 1.87                 # 시간외와 정규장 종가의 비율이 가질 수 있는 범위(하한가 대 상한가). 벗어나면 다른 척도로 봅니다


def adjusted_codes(new: pd.DataFrame, have: pd.DataFrame) -> set:
    """같은 날의 시가가 저장된 값과 달라진 종목 — 분할·감자·권리락으로 과거 가격이 다시 조정된 것입니다."""
    if not len(new) or not len(have):
        return set()
    m = new[['code', 'date', 'open']].merge(have[['code', 'date', 'open']], on=['code', 'date'], suffixes=('', '_old'))
    m = m[(m['open'] > 0) & (m['open_old'] > 0) & (m['date'] < m['date'].max())]
    return set(m.loc[(m['open'] / m['open_old'] - 1).abs() > SAME, 'code'])


def from_daily(rows: list, close: dict) -> dict:
    """일별 시세 → {날짜: 정규장 종가}.

    어떤 날의 정규장 종가 = 다음 거래일의 (종가 − 전일 대비). 일별 시세는 분할을 소급하지 않으므로
    일봉(close, 소급 조정)과의 배율을 곱합니다. 권리락일의 기준가는 이미 조정된 값이라, 둘 중 가까운 쪽을 씁니다.
    """
    rows = sorted(rows, key=lambda r: r['date'])
    out = {}
    for a, b in zip(rows, rows[1:]):
        ref = close.get(a['date'])
        if not ref or not a['close']:
            continue
        cand = [b['base'] * ref / a['close'], b['base']]
        best = min(cand, key=lambda v: abs(v / ref - 1))
        if LOW <= best / ref <= HIGH:
            out[a['date']] = round(best)
    return out


def apply(new: pd.DataFrame, have: pd.DataFrame, src, now=None, workers: int = 6, verbose=True) -> pd.DataFrame:
    """새로 받은 일봉(new)을 정규장 가격으로 맞춰 official 칸과 함께 돌려줍니다."""
    now = now or dt.datetime.now()
    today = pd.Timestamp(now.date())
    new = new.drop_duplicates(['code', 'date'], keep='last').reset_index(drop=True)
    new['official'] = new['date'] < SINCE
    prices = ['open', 'high', 'low', 'close']
    new[prices] = new[prices].astype(float)

    # ① 정규장 값으로 굳혀 둔 날은 그대로 둡니다
    if len(have) and 'official' in have:
        old = have.loc[have['official'].eq(True) & (have['date'] >= SINCE), ['code', 'date', *prices]]
        m = new[['code', 'date', 'open']].merge(old, on=['code', 'date'], how='left', suffixes=('', '_old'))
        hit = (m['close'].notna() & ((m['open'] == m['open_old']) | ((m['open'] / m['open_old'] - 1).abs() <= SAME))).to_numpy()
        for c in ('high', 'low', 'close'):
            new.loc[hit, c] = m.loc[hit, c].to_numpy()
        new.loc[hit, 'official'] = True

    # ② 오늘과 전 거래일 — 실시간 시세
    quotes = src.quotes(sorted(new['code'].unique()))
    q = new['code'].map(quotes)
    day = pd.to_datetime(q.map(lambda x: x['date'] if isinstance(x, dict) else None))
    live = day.notna() & (new['date'] == day)
    for c in prices:
        v = q.map(lambda x: x.get(c) if isinstance(x, dict) else None).astype(float)
        use = live & (v > 0) & ~new['official']
        new.loc[use, c] = v[use]
    late = live & ~new['official'] & ((day < today) | (now.time() >= AFTER_HOURS))
    new.loc[live & ~late & (now.time() >= CLOSE_AT), 'official'] = True
    before = new[day.notna() & (new['date'] < day)]
    last = before.loc[before.groupby('code')['date'].idxmax()]
    base = q.map(lambda x: x.get('base') if isinstance(x, dict) else None).astype(float)
    ok = last.index[(base[last.index] / last['close']).between(LOW, HIGH)]
    new.loc[ok, 'close'] = base[ok]
    new.loc[ok, 'official'] = True

    # 시간외 거래가 시작된 뒤라면 정규장 분봉으로 정합니다. 못 받으면 미확인으로 두고 다음 거래일의 기준가로 고칩니다.
    if late.any():
        def session(i):
            try:
                return i, src.session(new.at[i, 'code'], new.at[i, 'date'])
            except Exception:
                return i, None
        with cf.ThreadPoolExecutor(max_workers=workers) as ex:
            for i, bar in ex.map(session, list(new.index[late])):
                if bar:
                    new.loc[i, ['high', 'low', 'close']] = [bar['high'], bar['low'], bar['close']]
                    new.loc[i, 'official'] = True
                elif bar == {} and not new.at[i, 'volume']:      # 정규장 거래가 없던 종목은 기준가 그대로입니다
                    new.loc[i, 'close'] = base[i] if base[i] > 0 else new.at[i, 'close']
                    new.loc[i, 'official'] = True
        if verbose:
            print(f'[정규장] 분봉으로 종가 확정 {int(new.loc[late, "official"].sum()):,} / {int(late.sum()):,}종목')

    # ③ 그래도 확인되지 않은 지난날 — 일별 시세로 되짚습니다
    todo = new[~new['official'] & (new['date'] < today)]
    if len(todo):
        def one(item):
            code, rows = item
            try:
                span = len(new[(new['code'] == code) & (new['date'] >= rows['date'].min())])
                pages = -(-(span + 1) // 60)
                return code, from_daily(src.daily_base(code, pages),
                                        dict(zip(rows['date'], rows['close'])))
            except Exception:
                return code, {}
        with cf.ThreadPoolExecutor(max_workers=workers) as ex:
            found = dict(ex.map(one, list(todo.groupby('code'))))
        for i, r in todo.iterrows():
            v = found.get(r['code'], {}).get(r['date'])
            if v:
                new.loc[i, 'close'] = v
                new.loc[i, 'official'] = True
    left = new[~new['official'] & (new['date'] < today)]
    if verbose:
        print(f'[정규장] 시세 {len(quotes):,}종목 확인 · 되짚은 종목 {todo["code"].nunique():,} · '
              f'확인 못 한 날 {len(left):,}건({left["code"].nunique():,}종목)')

    # 고가·저가가 종가를 감싸지 못하면 맞춥니다
    traded = new['open'] > 0
    new.loc[traded, 'high'] = new.loc[traded, prices].max(axis=1)
    new.loc[traded, 'low'] = new.loc[traded, prices].min(axis=1)
    new['value'] = new['close'] * new['volume']
    return new
