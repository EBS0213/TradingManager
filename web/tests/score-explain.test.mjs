import test from 'node:test'
import assert from 'node:assert/strict'
import {conditionList,excluded,penaltyReasons,scoreParts,summaryItems} from '../lib/score-explain.ts'

const failing={판정:'탈락',통과개수:5,RS:95,실적판정:'충족',종합점수:57.2,감점:5,감점사유:'20일선 +20% 확장 (−5)',점수내역:'[16,14,3,3,4.2,6,1,8,7]',
  현재가:80000,'50일선':60000,'150일선':58000,'200일선':64000,'200일선_1개월전':62000,저점대비:1.5,고점대비:-.3,EPS증가율:1.2,매출증가율:.5,수급판정:'기관',일중변동5:.065,범위10:.4,고가20근접:-.02,거래량5_50:.65,
  c1:true,c2:false,c3:true,c4:false,c5:true,c6:true,c7:false,c8:true}
const cell=(row,market,label)=>summaryItems(row,market).find(x=>x.label===label)
const part=(row,market,key)=>scoreParts(row,market).find(x=>x.key===key)

test('탈락 이유와 실제 값을 말로 보여 준다',()=>{
  assert.match(cell(failing,'KR','스크리닝').note,/②④⑦ 미통과/)
  assert.equal(cell(failing,'KR','추세 조건').value,'5/8')
  assert.match(cell(failing,'KR','RS 순위').note,/상위 약 4%/)
  assert.match(cell(failing,'KR','실적 판정').note,/EPS \+120%\(기준 \+20%\)\n매출 \+50%\(기준 \+15%\)/)
  const list=conditionList(failing,'KR');assert.equal(list.length,8)
  assert.equal(list[1].actual,'150일선 58,000원 · 200일선 64,000원');assert.equal(list[6].actual,'최고가보다 −30%');assert.equal(list[6].rule,'52주 최고가보다 −25% 이내')
  assert.deepEqual(penaltyReasons(failing),['주가가 20일 평균보다 20% 높아 단기에 많이 올랐습니다. 기준 15% 초과 (−5점)'])
})
test('없는 값은 지어내지 않고, 자료가 없어 받은 점수를 밝힌다',()=>{
  const none={...failing,EPS증가율:null,실적판정:'실적?',점수내역:'[8,14,3,3,4.2,6,1,8,7]',고가20근접:null,'50일선':null}
  assert.deepEqual([part(none,'KR','EPS').actual,part(none,'KR','EPS').assumed],['비교할 실적 없음. 배점의 50%만 받음',true])
  assert.equal(cell(none,'KR','실적 판정').value,'자료 없음')
  assert.equal(part(none,'KR','고가').actual,'표시할 값이 없습니다')
  assert.equal(conditionList(none,'KR')[3].actual,null)
  assert.match(part(failing,'KR','지속').actual,/아직 첫 기록 전/)
})
test('한국과 미국의 기준과 특수한 실적을 구분한다',()=>{
  const us={...failing,편입상태:'유지',잔류일:12,수축비:.9,EPS증가율:null,매출증가율:null,EPS상태:'적자확대',점수내역:'[2.4,0,12,6,2.18,14,8.8,4,1.9]'}
  assert.match(part(us,'US','변동').rule,/2% 이하면 만점, 7%/);assert.match(part(failing,'KR','변동').rule,/3% 이하면 만점, 10%/)
  assert.equal(part(us,'US','EPS').actual,'적자 확대 · 배점의 15%');assert.equal(part(us,'US','매출').actual,'매출이 없는 적자 회사라 0점')
  assert.match(part({...failing,EPS증가율:999},'KR','EPS').actual,/흑자로 전환/);assert.match(part({...failing,EPS증가율:2,EPS전년:50},'KR','EPS').actual,/60%까지만/)
  assert.equal(cell(us,'US','조건 유지').value,'12일');assert.match(cell({...us,판정:'통과'},'US','스크리닝').note,/미국은 실적으로 탈락시키지 않음/)
  assert.match(cell({...failing,판정:'실적탈락',실적판정:'미달'},'KR','스크리닝').note,/실적 기준에 못 미칩니다/)
})
test('제외 종목은 판정을 만들지 않는다',()=>{
  const row={제외사유:'ETF'};assert.equal(excluded(row),true);assert.deepEqual(conditionList(row,'KR'),[]);assert.deepEqual(scoreParts(row,'KR'),[])
})
test('한국 편입 기록: 시작일을 밝히고 기록에 없는 종목은 날수를 만들지 않는다',()=>{
  const start={...failing,편입상태:'시작',잔류일:0,기록시작일:'2026-12-24'}
  assert.equal(cell(start,'KR','편입 상태').value,'기록 시작');assert.equal(cell(start,'KR','조건 유지').value,'0일');assert.match(cell(start,'KR','조건 유지').note,/2026년 12월 24일부터 셉니다/)
  const out={...failing,편입상태:'',잔류일:0,기록시작일:'2026-12-24'}
  assert.equal(cell(out,'KR','조건 유지').value,'—');assert.match(cell(out,'KR','조건 유지').note,/7가지 이상/);assert.match(part(out,'KR','지속').actual,/기록 없음/)
  assert.match(cell(failing,'KR','조건 유지').note,/첫 기록 전/)
})
