# -*- coding: utf-8 -*-
"""업종코드 받기(us_sic) 확인 — 인터넷 없이. 실행: python -m unittest tests.test_us_sic"""
import os
import tempfile
import unittest
from unittest import mock

import pandas as pd

from screener import us_details, us_sic


class UsSic(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.tmp.name
        for p in (mock.patch.object(us_sic, 'SIC', os.path.join(d, 's.parquet')),
                  mock.patch.object(us_sic, 'CIKS', os.path.join(d, 'c.json')),
                  mock.patch.object(us_sic, 'SLEEP', 0)):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)
        us_sic.save_ciks({'WELL': 1, 'BRK-B': 2, 'GOOG': 3, 'GOOGL': 3, 'BAD': 4})

    def test_fetch_once_per_company_and_resume(self):
        calls = []

        def fake(cik):
            calls.append(cik)
            if cik == 4:
                raise OSError('끊김')
            return {1: '6798', 2: '6331', 3: '7370'}[cik]

        codes = ['WELL', 'BRK.B', 'GOOG', 'GOOGL', 'BAD', 'NOCIK']
        with mock.patch.object(us_sic, '_fetch', fake):
            us_sic.update(codes)
            self.assertEqual(sorted(calls), [1, 2, 3, 4])
            calls.clear()
            us_sic.update(codes)               # 못 받은 회사만 다시 묻습니다
            self.assertEqual(calls, [4])
        got = dict(us_sic.load()[['code', 'sic']].values)
        self.assertEqual(got, {'WELL': '6798', 'BRK.B': '6331',
                               'GOOG': '7370', 'GOOGL': '7370'})

    def test_attach_gives_sector_without_details(self):
        with mock.patch.object(us_sic, '_fetch', lambda c: '6798'):
            us_sic.update(['WELL'])
        det = pd.DataFrame([{'code': 'TSM', 'sic': None, 'sector': '기타', 'shares': 10.0,
                             'marcap_at': None, 'list_date': None}])
        out = us_details.with_marcap(us_sic.attach(det, ['WELL', 'TSM']),
                                     {'WELL': 2.0, 'TSM': 3.0}).set_index('code')
        self.assertEqual(out.loc['WELL', 'sector'], '리츠·투자신탁')
        self.assertTrue(pd.isna(out.loc['WELL', 'marcap']))
        self.assertEqual(out.loc['TSM', 'marcap'], 30.0)


if __name__ == '__main__':
    unittest.main()
