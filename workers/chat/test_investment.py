from contextlib import closing
from datetime import date,timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import investment as i


class Investment(unittest.TestCase):
    def test_chat_team_charter_is_optional_and_logged(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'CHAT_TEAM',Path(tmp)/'absent'):
            self.assertEqual(i.team_policy(),'')
            i.team_log({'event':'answer'})
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'CHAT_TEAM',Path(tmp)):
            (Path(tmp)/'charter.json').write_text(json.dumps({'name':'TradingManager 채팅반','version':2,'role_prompt':'정확성 우선','checklist':['출처']},ensure_ascii=False))
            text=i.team_policy();self.assertIn('TradingManager 채팅반 헌장 v2',text);self.assertIn('정확성 우선',text)
            i.team_log({'event':'answer','seconds':1.5})
            self.assertEqual(json.loads((Path(tmp)/'history.jsonl').read_text())['seconds'],1.5)
    def test_plain_lookups_skip_the_model_but_analysis_does_not(self):
        item={'symbol':'005930','name':'삼성전자','currency':'KRW','price':200500,'changePercent':2.56,'asOf':'2026-12-03','marketCap':1.17e15,
              'history':[{'time':(date(2026,1,1)+timedelta(days=n)).isoformat(),'close':100+n} for n in range(80)],'fundamentals':{'per':6.3,'pbr':2.16}}
        with patch.object(i,'remote',return_value={'item':item}):
            r=i.quick_facts('삼성전자 현재가 얼마야?','005930');self.assertTrue(r['simple']);self.assertIn('삼성전자 현재가는 200,500원이고, 어제보다 2.56% 올랐어요.',r['text']);self.assertIn('출처: TradingManager 종목 자료 (시세 12월 3일 기준)',r['text']);self.assertNotIn('[E',r['text'])
            self.assertIn('PER은 6.30배예요.',i.quick_facts('삼성전자 PER','005930')['text'])
            self.assertTrue(i.quick_facts('AAPL 현재 데이터 알려줘','005930')['simple'])
            self.assertFalse(i.quick_facts('삼성전자 최근 모멘텀 어때?','005930')['simple'])
            self.assertFalse(i.quick_facts('삼성전자 주가 전망 분석해줘','005930')['simple'])
            self.assertIsNone(i.quick_facts('시장 어때?',None))
        with patch.object(i,'remote',return_value={'item':{'symbol':'OTHER','price':1}}):
            self.assertIsNone(i.quick_facts('삼성전자 현재가','005930'))
    def test_model_draft_is_cleaned_for_chat(self):
        draft="<think>계산부터 하자</think>**결론:** 좋아요 [E1].\n### 1. 단기\n- **수익률:** 2026년 9분기 +1%예요 [E1, E2].\n\n질문 처리일: 2026-12-03\n관측일: 2026-12-03\n자료에서 확인되지 않는 항목: 200일선\n\n**근거**\n[E1] 종목 자료"
        out=i.tidy(draft,[{'id':'E1','title':'삼성전자 종목 자료','asOf':'2026-12-03T12:26:21+09:00'},{'id':'E2','title':'완료 일봉 모멘텀 계산'}])
        for junk in ('<think>','계산부터','**','###','[E','질문 처리일','관측일','확인되지 않는 항목','근거'):self.assertNotIn(junk,out)
        self.assertTrue(out.startswith('결론: 좋아요.'));self.assertIn('• 수익률: 2026년 3분기 +1%예요.',out)
        self.assertTrue(out.endswith('출처: 삼성전자 종목 자료 (12월 3일 12:26), 일봉 계산'))
    def test_chart_features_do_not_use_future_outcomes(self):
        rows=[[(date(2024,1,1)+timedelta(days=n)).isoformat(),0,0,0,100+n,1] for n in range(90)]
        a=i.chart_case(rows,30);rows[40][4]=99999;b=i.chart_case(rows,30)
        self.assertEqual(a['featuresKnownAtCutoff'],b['featuresKnownAtCutoff'])
        self.assertEqual(a['featuresKnownAtCutoff']['close'],130)
        self.assertAlmostEqual(a['subsequentObservedOutcomes']['20TradingDays']['closeReturnPct'],15.3846)
        with self.assertRaises(ValueError):i.chart_case(rows,True)
    def test_valuation_requires_explicit_valid_assumptions(self):
        self.assertEqual(i.valuation(5,20)['conditionalValue'],100)
        for a,b in [(0,10),(-1,10),(float('nan'),10),(True,10)]:
            with self.assertRaises(ValueError):i.valuation(a,b)
        result=i.dcf([100],.1,0,0,10)
        self.assertAlmostEqual(result['perShare'],100)
        with self.assertRaises(ValueError):i.dcf([100],.02,.03,0,10)
    def test_old_news_and_wrong_company_are_not_retrieved(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'DATA',Path(tmp)),patch.object(i,'DB',Path(tmp)/'k.sqlite3'),patch.object(i,'LEGACY',Path(tmp)/'absent.sqlite3'):
            with closing(i.connect()) as con,con:
                i.put(con,'old','news','성장 뉴스','오래된 성장', '2020-01-01')
                i.put(con,'apple','report','애플 성장','애플 성장',symbol='AAPL')
                i.put(con,'tesla','report','테슬라 성장','테슬라 성장',symbol='TSLA')
            rows=i.retrieve('성장','AAPL')
            self.assertEqual([r['title'] for r in rows],['애플 성장'])
    def test_changed_source_replaces_old_passages(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'DATA',Path(tmp)),patch.object(i,'DB',Path(tmp)/'k.sqlite3'),patch.object(i,'LEGACY',Path(tmp)/'absent.sqlite3'):
            with closing(i.connect()) as con,con:
                i.put(con,'same','report','report','olduniquetext')
                i.put(con,'same','report','report','newuniquetext')
            self.assertFalse(i.retrieve('olduniquetext'));self.assertTrue(i.retrieve('newuniquetext'))
    def test_wrong_citation_is_rejected(self):
        with patch.object(i.fcntl,'flock'),patch.object(i,'evidence',return_value=[{'id':'E1','title':'test'}]),patch.object(i,'ollama',return_value={'message':{'content':'허위출처 [E1, E99]'}}):
            with self.assertRaises(ValueError):i.answer('질문')
    def test_assumption_question_does_not_pull_unrelated_companies(self):
        with patch.object(i,'retrieve',side_effect=AssertionError('No unrelated reports')):
            sources=i.evidence('EPS 5 PER 20 조건부 가치')
        self.assertEqual(len(sources),1);self.assertEqual(sources[0]['data']['conditionalValue'],100)
        self.assertIn('미지정',sources[0]['data']['currency'])
    def test_industry_archive_is_searchable_for_lectures_and_impacts(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'DATA',Path(tmp)),patch.object(i,'DB',Path(tmp)/'k.sqlite3'),patch.object(i,'LEGACY',Path(tmp)/'absent.sqlite3'),patch.object(i,'INDUSTRY_ARCHIVE',Path(tmp)/'archive.jsonl'):
            stamp=date.today().isoformat()
            row={'title':'최태원 서울대 특강 AI 투자와 시장 변동성 경계','url':'https://www.news1.kr/example','source':'뉴스1','publishedAt':stamp,'sectors':['semiconductor'],'kind':'leadership','speakers':['최태원'],'companies':['SK하이닉스·SK'],'summary':'AI 투자 방향과 변동성에 관한 경영진의 진단'}
            i.INDUSTRY_ARCHIVE.write_text(json.dumps(row,ensure_ascii=False)+'\n')
            self.assertEqual(i.sync_industry()['changed'],1)
            self.assertEqual(i.sync_industry()['changed'],0)
            sources=i.evidence('최태원 서울대 강연이 반도체에 미칠 영향은?')
            self.assertTrue(any(r['kind']=='leadership' for r in sources))
            self.assertIn('기사일:',sources[0]['text']);self.assertIn('경영진',sources[0]['text'])
            i.INDUSTRY_ARCHIVE.write_text('')
            i.sync_industry();self.assertFalse(i.retrieve('최태원'))
    def test_headline_only_and_old_industry_news_have_explicit_limits(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(i,'DATA',Path(tmp)),patch.object(i,'DB',Path(tmp)/'k.sqlite3'),patch.object(i,'LEGACY',Path(tmp)/'absent.sqlite3'):
            with closing(i.connect()) as con,con:
                i.put(con,'old-sector','industry_news','반도체 수요','반도체 수요','2020-01-01')
                i.put(con,'old-ceo','leadership','최태원 강연','최태원 강연','2020-01-01')
            self.assertFalse(i.retrieve('반도체 최태원 강연'))
            self.assertIn('제목·링크만 확보',i.POLICY)
            self.assertIn('전달 경로',i.POLICY)
            self.assertIn('추정/조건부',i.POLICY)
    def test_ceo_is_not_misread_as_a_stock_ticker(self):
        import chat_worker as c
        self.assertIsNone(c.symbol_for('CEO 인터뷰의 산업 영향은?'))

    def test_exact_company_name_resolution(self):
        import chat_worker as c
        with patch.object(c,'remote',side_effect=[{'items':[{'name':'피델릭스','symbol':'032580'}]},{'items':[]}]):
            self.assertEqual(c.resolve_company('피델릭스에 대해 설명해봐'),'032580')
        with patch.object(c,'remote',return_value={'items':[{'name':'다른 피델릭스','symbol':'000001'}]}):
            self.assertIsNone(c.resolve_company('피델릭스에 대해 설명해봐'))


if __name__=='__main__':unittest.main()
