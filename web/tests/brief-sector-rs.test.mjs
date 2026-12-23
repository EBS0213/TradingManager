import test from 'node:test'
import assert from 'node:assert/strict'
import {numberOrNull,sectorRsLeaders} from '../lib/brief-sector-rs.mjs'

const rows=(sector,values)=>values.map(RS=>({업종:sector,RS}))

test('missing RS is not a number while a real zero is kept',()=>{
  for(const value of [null,undefined,'','  ','-','N/A'])assert.equal(numberOrNull(value),null)
  assert.equal(numberOrNull(0),0);assert.equal(numberOrNull('0'),0);assert.equal(numberOrNull('1,234'),1234)
})
test('missing RS values do not lower the sector median or inflate its count',()=>{
  assert.deepEqual(sectorRsLeaders(rows('반도체',[80,82,84,86,88,null,'',undefined,''])),[{업종:'반도체',RS중앙값:84,종목수:5}])
})
test('real zeroes stay in the median',()=>{
  assert.deepEqual(sectorRsLeaders(rows('은행',[0,0,0,50,60])),[{업종:'은행',RS중앙값:0,종목수:5}])
})
test('a sector without enough confirmed RS is omitted instead of reported as zero',()=>{
  assert.deepEqual(sectorRsLeaders([...rows('조선',[null,'',undefined,null,'']),...rows('화학',[90,91,92,93,null])]),[])
})
