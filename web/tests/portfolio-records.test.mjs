import test from 'node:test'
import assert from 'node:assert/strict'
import {parseLocalRecords,validPortfolioChange} from '../lib/portfolio-records.mjs'

const lot=(changes={})=>({id:'a',symbol:'TEST',name:'시험 종목',quantity:2,averageCost:10,acquiredOn:'2026-10-01',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',...changes})
const entry=(changes={})=>({id:'e',action:'add',at:'2026-10-01T00:00:00.000Z',position:lot(),...changes})

test('an empty browser store has no records and valid records are kept unchanged',()=>{
  assert.deepEqual(parseLocalRecords(null),{version:1,positions:[],events:[]})
  const saved={version:1,positions:[lot(),lot({id:'b'})],events:[entry()]}
  assert.deepEqual(parseLocalRecords(JSON.stringify(saved)),saved)
})
test('damaged local records raise an error instead of being partly imported',()=>{
  for(const raw of ['{',JSON.stringify({version:2,positions:[],events:[]}),
    JSON.stringify({version:1,positions:[lot(),lot({id:'b',quantity:0})],events:[]}),
    JSON.stringify({version:1,positions:[lot(),lot()],events:[]})])assert.throws(()=>parseLocalRecords(raw))
})
test('an edit must carry the version it replaces',()=>{
  assert.equal(validPortfolioChange(entry()),true)
  assert.equal(validPortfolioChange(entry({action:'remove'})),true)
  assert.equal(validPortfolioChange(entry({action:'edit'})),false)
  assert.equal(validPortfolioChange(entry({action:'edit',before:lot({id:'other'})})),false)
  assert.equal(validPortfolioChange(entry({action:'edit',before:lot()})),true)
  assert.equal(validPortfolioChange(entry({action:'clear'})),false)
})
