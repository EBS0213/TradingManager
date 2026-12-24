# -*- coding: utf-8 -*-
"""한국 편입 기록(report.track_streak). 실행: python -m unittest tests.test_streak"""
import datetime as dt
import os
import tempfile
import unittest

import pandas as pd

from screener import config, report, rules


def run(levels, when, closed=True):
    df = pd.DataFrame({'코드': list(levels), '통과개수': list(levels.values())})
    return report.track_streak(df, now=dt.datetime.fromisoformat(when), closed=closed).set_index('코드')


class Streak(unittest.TestCase):
    def setUp(self):
        self.old = report.STREAK, report.CLOSING_HOUR
        self.dir = tempfile.TemporaryDirectory()
        report.STREAK, report.CLOSING_HOUR = os.path.join(self.dir.name, 'streak.csv'), 16

    def tearDown(self):
        report.STREAK, report.CLOSING_HOUR = self.old
        self.dir.cleanup()

    def test_only_closing_run_counts(self):
        run({'A': 8}, '2026-12-24T14:00')
        self.assertFalse(os.path.exists(report.STREAK))              # 장중에는 기록하지 않습니다
        a = run({'A': 8, 'B': 7, 'C': 5}, '2026-12-24T16:01')
        self.assertEqual(a['편입상태'].tolist(), ['시작', '시작', ''])   # 첫날은 NEW 가 아닙니다
        self.assertEqual(set(a['기록시작일']), {'2026-12-24'})
        self.assertEqual(run({'A': 5}, '2026-12-24T17:00').at['A', '편입상태'], '시작')   # 같은 날 두 번째
        self.assertEqual(run({'A': 8}, '2026-12-25T16:00', closed=False).at['A', '잔류일'], 0)   # 휴장일
        self.assertEqual(run({'A': 8}, '2026-12-28T10:00').at['A', '잔류일'], 0)
        b = run({'A': 8, 'B': 8, 'D': 7}, '2026-12-28T16:00')
        self.assertEqual([tuple(x) for x in b[['잔류일', '편입상태']].values], [(1, '유지'), (0, 'NEW'), (0, 'NEW')])
        self.assertEqual(set(b['기록시작일']), {'2026-12-24'})
        c = run({'A': 7, 'B': 4}, '2026-12-29T16:00')
        self.assertEqual(c['편입상태'].tolist(), ['DOWN', ''])

    def test_existing_us_record_is_unchanged(self):
        pd.DataFrame([{'코드': 'X', '단계': 8, '일수': 5, '표시': '유지', '갱신일': '2026-12-23'}]).to_csv(report.STREAK, index=False)
        a = run({'X': 8, 'Y': 8}, '2026-12-24T16:00')
        self.assertEqual([tuple(x) for x in a[['잔류일', '편입상태', '기록시작일']].values], [(6, '유지', ''), (0, 'NEW', '')])
        self.assertNotIn('시작일', pd.read_csv(report.STREAK))

    def test_score_grows_with_days(self):
        pts = [rules._stay_pts({'잔류일': d}, 12) for d in (0, 1, 20, 40, 60)]
        self.assertEqual([round(p, 2) for p in pts], [4.2, 4.39, 8.1, 12.0, 12.0])


if __name__ == '__main__':
    unittest.main()
