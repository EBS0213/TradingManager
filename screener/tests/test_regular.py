# -*- coding: utf-8 -*-
"""정규장 종가 맞추기 확인 — 인터넷 없이. 실행: python -m unittest tests.test_regular"""
import datetime as dt
import json
import os
import tempfile
import types
import unittest
from unittest import mock

import pandas as pd

from screener import data, regular


def bars(code, rows):
    return pd.DataFrame([{'date': pd.Timestamp(d), 'code': code, 'open': o, 'high': h, 'low': l, 'close': c,
                          'volume': 10, 'value': c * 10} for d, o, h, l, c in rows])


class Src:
    """23일 종가가 저녁 값(182,300)으로 바뀐 네이버."""
    def __init__(self, quote=None, daily=None, full=None):
        self.q, self.d, self.full, self.daily_calls = quote or {}, daily or {}, full or {}, []

    def quotes(self, codes):
        return {c: self.q[c] for c in codes if c in self.q}

    def daily_base(self, code, pages=1):
        self.daily_calls.append((code, pages))
        return self.d[code]

    def ohlcv(self, code, start, end):
        f = self.full[code]
        return f[(f['date'] >= pd.Timestamp(start)) & (f['date'] <= pd.Timestamp(end))].copy()


RAW = bars('005930', [('2026-12-22', 183900, 185600, 177500, 177600), ('2026-12-23', 180600, 185700, 179100, 182300),
                      ('2026-12-24', 184100, 184800, 181600, 183200)])
QUOTE = {'005930': {'date': '2026-12-24', 'open': 184100, 'high': 184400, 'low': 181600, 'close': 183100, 'base': 180800}}
D = pd.Timestamp
DAILY = {'005930': [{'date': D('2026-12-24'), 'close': 183200, 'base': 180800}, {'date': D('2026-12-23'), 'close': 182300, 'base': 178900},
                    {'date': D('2026-12-22'), 'close': 177600, 'base': 185600}]}


def closes(df):
    return dict(zip(df['date'].dt.strftime('%m%d'), df['close']))


class Regular(unittest.TestCase):
    def test_previous_close_is_the_regular_session(self):
        src = Src(QUOTE, DAILY)
        out = regular.apply(RAW, pd.DataFrame(), src, now=dt.datetime(2026, 12, 24, 14, 0), verbose=False)
        self.assertEqual(closes(out), {'1222': 178900, '1223': 180800, '1224': 183100})
        self.assertAlmostEqual(183100 / 180800 - 1, 0.0127, places=4)
        self.assertEqual(out['official'].tolist(), [True, True, False])       # 장중 값은 굳히지 않습니다
        self.assertEqual(out['high'].iloc[-1], 184400)                         # 오늘 고가도 정규장 값

    def test_settled_day_is_not_overwritten_next_day(self):
        have = regular.apply(RAW, pd.DataFrame(), Src(QUOTE, DAILY), now=dt.datetime(2026, 12, 24, 15, 45), verbose=False)
        self.assertTrue(have['official'].all())
        evening = RAW.copy()
        evening.loc[2, ['high', 'close']] = [190000, 189000]
        src = Src()                                                            # 시세를 못 받아도
        out = regular.apply(evening, have, src, now=dt.datetime(2026, 12, 28, 10, 0), verbose=False)
        self.assertEqual((closes(out)['1224'], out['high'].iloc[-1]), (183100, 184400))
        self.assertEqual(src.daily_calls, [])

    def test_after_hours_uses_the_regular_session(self):
        # 16시부터 시세는 시간외 가격으로 움직입니다 — 동시호가 종가를 분봉에서 가져옵니다.
        src = Src(QUOTE, DAILY)
        src.session = lambda code, day: {'high': 185000, 'low': 181600, 'close': 183700}
        out = regular.apply(RAW, pd.DataFrame(), src, now=dt.datetime(2026, 12, 24, 16, 1), verbose=False)
        self.assertEqual(closes(out)['1224'], 183700)
        self.assertTrue(out['official'].all())

        src.session = lambda code, day: 1 / 0                     # 못 받으면 확정하지 않습니다
        again = regular.apply(RAW, pd.DataFrame(), src, now=dt.datetime(2026, 12, 24, 16, 1), verbose=False)
        self.assertEqual(again.sort_values('date')['official'].tolist()[-1], False)

        later = regular.apply(RAW, out, src, now=dt.datetime(2026, 12, 24, 19, 0), verbose=False)
        self.assertEqual(closes(later)['1224'], 183700)           # 굳힌 값은 저녁에도 그대로

    def test_unknown_day_stays_unconfirmed(self):
        out = regular.apply(RAW, pd.DataFrame(), Src(QUOTE, {'005930': []}), now=dt.datetime(2026, 12, 24, 14, 0), verbose=False)
        self.assertEqual(out['official'].tolist(), [False, True, False])

    def test_split_scales_the_daily_page(self):
        # 2:1 분할일(23일). 일봉은 소급 조정, 일별 시세는 옛 가격 그대로, 분할일의 기준가만 새 척도입니다.
        rows = [{'date': D('2026-12-21'), 'close': 1010, 'base': 990}, {'date': D('2026-12-22'), 'close': 1040, 'base': 1000},
                {'date': D('2026-12-23'), 'close': 530, 'base': 510}]
        self.assertEqual(regular.from_daily(rows, {D('2026-12-21'): 505, D('2026-12-22'): 520}),
                         {D('2026-12-21'): 500, D('2026-12-22'): 510})

    def test_adjusted_history_is_downloaded_again(self):
        old = bars('111111', [('2026-08-03', 1000, 1010, 990, 1000), ('2026-12-22', 1000, 1010, 990, 1000), ('2026-12-23', 1000, 1010, 990, 1000)])
        full = bars('111111', [('2026-08-03', 500, 505, 495, 500), ('2026-12-22', 500, 505, 495, 500), ('2026-12-23', 500, 505, 495, 500),
                               ('2026-12-24', 510, 515, 505, 510)])
        src = Src({'111111': {'date': '2026-12-24', 'open': 510, 'high': 515, 'low': 505, 'close': 510, 'base': 500}},
                  {'111111': [{'date': D('2026-12-23'), 'close': 1000, 'base': 1000}, {'date': D('2026-12-24'), 'close': 510, 'base': 500}]}, {'111111': full})
        with tempfile.TemporaryDirectory() as tmp:
            cache = os.path.join(tmp, 'o.parquet')
            old.to_parquet(cache, index=False)
            s = types.SimpleNamespace(max_workers=2, keep_days=0)
            with mock.patch.object(data, 'CACHE', cache), mock.patch.object(data, 'REGULAR', os.path.join(tmp, 'web')), mock.patch.object(data, 'source', return_value=src), \
                    mock.patch.object(data, '_prefilter', return_value=['111111']):
                out = data.update_ohlcv(s, verbose=False, tickers=pd.DataFrame())
                with open(os.path.join(tmp, 'web', '111111.json')) as f:
                    self.assertEqual(json.load(f)[-1], ['20261223', 500, 505, 495, 500])
        self.assertEqual(closes(out)['0803'], 500)
        self.assertEqual(len(out), 4)

    def test_cache_saved_before_the_update_is_corrected_once(self):
        # 예전 판이 저장한 10월 종가(1,100)는 시간외 가격입니다. 업데이트 뒤 첫 회차에서 정규장 종가(1,050)로 바뀌어야 합니다.
        full = pd.concat([bars(c, [('2026-08-03', 1000, 1010, 990, 1000), ('2026-10-01', 1000, 1100, 990, 1100), ('2026-10-02', 1060, 1070, 1040, 1060),
                                   ('2026-12-23', 1060, 1070, 1040, 1060), ('2026-12-24', 1060, 1070, 1040, 1065)]) for c in ('111111', '222222')])
        daily = [{'date': D('2026-10-01'), 'close': 1100, 'base': 1000}, {'date': D('2026-10-02'), 'close': 1060, 'base': 1050},
                 {'date': D('2026-12-23'), 'close': 1060, 'base': 1060}, {'date': D('2026-12-24'), 'close': 1065, 'base': 1060}]
        quote = {'date': '2026-12-24', 'open': 1060, 'high': 1070, 'low': 1040, 'close': 1065, 'base': 1060}
        by_code = {c: g for c, g in full.groupby('code')}
        src = Src({c: quote for c in by_code}, {c: daily for c in by_code}, dict(by_code))
        src.session = lambda code, day: {'high': 1070, 'low': 1040, 'close': 1065}
        real, starts = src.ohlcv, []

        def ohlcv(code, start, end):
            starts.append((code, start))
            return real(code, start, end)
        src.ohlcv = ohlcv
        with tempfile.TemporaryDirectory() as tmp:
            cache = os.path.join(tmp, 'o.parquet')
            full.to_parquet(cache, index=False)
            s = types.SimpleNamespace(max_workers=1, keep_days=0)
            old = lambda df, code: df[(df['code'] == code) & (df['date'] == D('2026-10-01'))]['close'].item()
            with mock.patch.object(data, 'CACHE', cache), mock.patch.object(data, 'REGULAR', os.path.join(tmp, 'web')), \
                    mock.patch.object(data, 'source', return_value=src), mock.patch.object(data, '_prefilter', return_value=['111111', '222222']):
                src.full.pop('222222')                                      # 업데이트한 날 한 종목은 받지 못했습니다
                first = data.update_ohlcv(s, verbose=False, tickers=pd.DataFrame())
                self.assertEqual((old(first, '111111'), old(first, '222222')), (1050, 1100))
                src.full['222222'] = by_code['222222']                      # 다음 회차에 이어서 바로잡습니다
                second = data.update_ohlcv(s, verbose=False, tickers=pd.DataFrame())
                self.assertEqual((old(second, '111111'), old(second, '222222')), (1050, 1050))
                self.assertEqual(second[second['date'] < D('2026-09-14')]['close'].tolist(), [1000, 1000])
                starts.clear()
                data.update_ohlcv(s, verbose=False, tickers=pd.DataFrame())
                self.assertTrue(all(start > dt.date(2026, 10, 2) for _, start in starts))   # 그 뒤로는 최근 며칠만 받습니다


if __name__ == '__main__':
    unittest.main()
