import test from 'node:test'
import assert from 'node:assert/strict'
import {sectorPeers} from '../lib/terminal/sector-peers.mjs'
const row=(코드,업종,종합점수,판정='통과',more={})=>({코드,업종,종합점수,판정,RS:80,종목명:코드+' Inc',현재가:10,등락률:.02,거래대금:5,...more})
const snap=rows=>({stamp:'s',rows:new Map(rows.map(r=>[r.코드,r]))})
const run=(rows,symbol,more={})=>sectorPeers({snapshot:snap(rows),quotes:new Map(),symbol,market:'US',...more})
test('same industry only, passing stocks first, then score',()=>{
  const data=run([row('A','오락',50),row('B','오락',99,'탈락'),row('C','오락',90),row('D','은행',95)],'A')
  assert.deepEqual(data.items.map(x=>x.symbol),['C','A','B']);assert.equal(data.passed,2);assert.equal(data.industry,'오락')
})
test('unfit stocks are left out unless clicked',()=>{
  const rows=[row('A','오락',50),row('B','오락',60,'통과',{부적합사유:'저가주'})]
  assert.deepEqual(run(rows,'A').items.map(x=>x.symbol),['A'])
  assert.deepEqual(run(rows,'B').items.map(x=>[x.symbol,x.passed]),[['A',true],['B',false]])
})
test('unclassified or missing stock is not grouped with other unclassified stocks',()=>{
  const rows=[row('A','기타',50),row('B','기타',60)]
  assert.deepEqual(run(rows,'A').items.map(x=>x.symbol),['A']);assert.equal(run(rows,'A').industryKnown,false)
  assert.deepEqual(run(rows,'ZZ').items.map(x=>x.symbol),['ZZ'])
})
test('opens the page that holds the clicked stock',()=>{
  const rows=Array.from({length:120},(_,i)=>row('S'+String(i).padStart(3,'0'),'은행',200-i))
  const data=run(rows,'S070');assert.equal(data.page,2);assert.ok(data.items.some(x=>x.symbol==='S070'))
  assert.equal(run(rows,'S070',{page:1}).page,1);assert.equal(run(rows,'S070',{page:9}).page,3)
})
test('quote wins over stored price; stored change is a fraction',()=>{
  const s=snap([row('A','오락',50)])
  assert.equal(run([row('A','오락',50)],'A').items[0].changePercent,2)
  const item=sectorPeers({snapshot:s,quotes:new Map([['A',{symbol:'A',name:'Alpha',price:12,changePercent:3,volume:4}]]),symbol:'A',market:'US'}).items[0]
  assert.deepEqual([item.price,item.changePercent,item.turnover,item.name],[12,3,48,'Alpha'])
})
