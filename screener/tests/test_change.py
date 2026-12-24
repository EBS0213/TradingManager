# -*- coding: utf-8 -*-
"""등락률·업종 갱신 확인 — 인터넷 없이. 실행: python -m unittest tests.test_change"""
import os
import tempfile
import unittest
import urllib.error
from unittest import mock

import numpy as np
import pandas as pd

from screener.rules import _change
from tools import fetch_wics

DAYS = pd.bdate_range('2026-11-02', periods=30)


def table(n=100):
    return pd.DataFrame({f'C{i}': np.arange(100.0, 130.0) for i in range(n)}, index=DAYS)


class Change(unittest.TestCase):
    def test_normal_and_single_halt(self):
        t = table()
        t.loc[DAYS[-2], 'C0'] = np.nan                       # 한 종목만 쉰 날 — 마지막 거래 가격과 견줍니다
        out = _change(t)
        self.assertAlmostEqual(out['C1'], 129 / 128 - 1)
        self.assertAlmostEqual(out['C0'], 129 / 127 - 1)

    def test_bulk_gap_is_blank(self):
        for day in (DAYS[-2], DAYS[-1]):
            t = table()
            t.loc[day, [f'C{i}' for i in range(40)]] = np.nan
            out = _change(t)
            self.assertTrue(out.iloc[:40].isna().all())
            self.assertTrue(out.iloc[40:].notna().all())

    def test_whole_day_missing(self):
        t = table().drop(DAYS[-2])
        self.assertTrue(_change(t.reindex(DAYS)).isna().all())


class Wics(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = os.path.join(self.tmp.name, 'w.parquet')
        for p in (mock.patch.object(fetch_wics, 'OUT', self.out), mock.patch.object(fetch_wics.time, 'sleep')):
            p.start()
            self.addCleanup(p.stop)

    def test_network_failure_keeps_old_file_and_does_not_walk_back(self):
        pd.DataFrame({'code': ['1']}).to_parquet(self.out)
        with mock.patch.object(fetch_wics.urllib.request, 'urlopen', side_effect=urllib.error.URLError('dns')) as u:
            self.assertEqual(fetch_wics.main(), 1)
        self.assertEqual(u.call_count, 3)
        self.assertEqual(len(pd.read_parquet(self.out)), 1)

    def test_retry_only_when_old(self):
        with mock.patch.object(fetch_wics, 'main') as run:
            fetch_wics.refresh_if_old()
            open(self.out, 'w').close()
            fetch_wics.refresh_if_old()
            self.assertEqual(run.call_count, 1)
            os.utime(self.out, (0, 0))
            fetch_wics.refresh_if_old()
            self.assertEqual(run.call_count, 2)


if __name__ == '__main__':
    unittest.main()
