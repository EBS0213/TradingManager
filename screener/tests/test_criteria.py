# -*- coding: utf-8 -*-
"""화면의 기준값(web/lib/screening-criteria.json)이 실제 계산과 같은지. 실행: python -m unittest tests.test_criteria"""
import json
import os
import unittest

import pandas as pd

from screener import config, rules

with open(os.path.join(config.BASE_DIR, '..', 'web', 'lib', 'screening-criteria.json'), encoding='utf-8') as f:
    WEB = json.load(f)
S = config.load()
FIELD = {'EPS': 'EPS증가율', '매출': '매출증가율', '고점': '고점대비', 'VCP': '수축비', '지속': '잔류일',
         '변동': '일중변동5', '범위': '범위10', '고가': '고가20근접', '마름': '거래량5_50'}
ADD = {'KR': rules.add_score, 'US': rules.add_score_us}
PARTS = {'KR': rules.PARTS_KR, 'US': rules.PARTS_US}


def parts(market, **row):
    out = ADD[market](pd.DataFrame([{'매출당분기': 1.0, **row}]), S)
    return dict(zip(PARTS[market], out['점수내역'].iloc[0]))


class Criteria(unittest.TestCase):
    def test_score_items(self):
        for market, items in WEB['score'].items():
            self.assertEqual([i['key'] for i in items], PARTS[market])
            self.assertEqual(sum(i['weight'] for i in items), 100)
            empty = parts(market)
            for i in items:
                with self.subTest(market=market, item=i['key']):
                    k, w = i['key'], i['weight']
                    self.assertAlmostEqual(empty[k], w * i['missing'], places=2)
                    if k == '수급':
                        for state, share in WEB['supply'].items():
                            self.assertAlmostEqual(parts(market, 수급판정=state)[k], w * share, places=2)
                        continue
                    full = i.get('full', WEB['earnings'].get({'EPS': 'eps', '매출': 'sales'}.get(k)))
                    zero = i.get('zero', WEB['growth']['zero'] if k in ('EPS', '매출') else None)
                    self.assertAlmostEqual(parts(market, **{FIELD[k]: full})[k], w, places=2)
                    # 만점 기준 바로 안쪽은 만점이 아니어야 기준값이 정확한 것입니다
                    toward = zero if zero is not None else 0
                    self.assertLess(parts(market, **{FIELD[k]: full + (toward - full) * 0.05})[k], w)
                    if zero is not None:
                        self.assertAlmostEqual(parts(market, **{FIELD[k]: zero})[k], 0, places=2)
                        self.assertGreater(parts(market, **{FIELD[k]: zero + (full - zero) * 0.05})[k], 0)

    def test_growth_special_cases(self):
        g = WEB['growth']
        self.assertAlmostEqual(parts('KR', EPS증가율=999.0)['EPS'], 16 * g['turnaround'])
        self.assertAlmostEqual(parts('KR', EPS증가율=1.5, EPS전년=g['smallBase'] - 1)['EPS'], 16 * g['smallBaseCap'])
        self.assertAlmostEqual(parts('KR', EPS증가율=1.5, EPS전년=g['smallBase'])['EPS'], 16)
        self.assertEqual(g['loss'], rules.LOSS_SCORE)

    def test_conditions_and_config(self):
        c = WEB['conditions']
        self.assertEqual((c['low52'], c['high52'], c['rs'], c['maLookback']),
                         (S.above_52w_low, S.below_52w_high, S.rs_min, S.ma_long_lookback))
        self.assertEqual((S.ma_short, S.ma_mid, S.ma_long), (50, 150, 200))
        self.assertEqual((WEB['earnings']['eps'], WEB['earnings']['sales']), (S.eps_growth_min, S.sales_growth_min))
        self.assertTrue(S.fundamentals_as_filter and S.pass_when_unknown)

    def test_penalty(self):
        p = WEB['penalty']
        pen = lambda **r: rules._drop_penalty(r)[0]
        self.assertEqual(p['max'], rules.DROP_MAX)
        self.assertEqual((-p['dropFrom'], p['dropVolume']), (rules.DEPTH_ON, rules.VOL_ON))
        self.assertEqual(pen(현재가=99, **{'20일선': 100}), p['belowMa20'])
        for limit, points in p['extended']:
            self.assertEqual(pen(현재가=100 * (1 + limit + .01), **{'20일선': 100}), points)
            self.assertLess(pen(현재가=100 * (1 + limit - .01), **{'20일선': 100}), points)
        limit, points = p['fromHigh5']
        self.assertEqual(rules._drop_penalty({'5일고점대비': limit, '피벗상태': '돌파'})[0], points)

    def test_values_reach_the_web(self):
        from screener.report import CSV_COLS
        self.assertFalse({'현재가', '50일선', '150일선', '200일선', '200일선_1개월전', 'EPS상태', '수급판정', *FIELD.values()} - set(CSV_COLS))


if __name__ == '__main__':
    unittest.main()
