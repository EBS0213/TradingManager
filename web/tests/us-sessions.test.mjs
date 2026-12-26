import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {usSessions,missingSessions,mergeBars,dailyBars,closedUsDate} from '../lib/local-market.mjs'

const bar=(d,c=100)=>({d,o:c,h:c,l:c,c,v:1})

test('미국 거래일은 주말과 휴장일을 건너뛴다',()=>{
  assert.deepEqual(usSessions(4,'2026-12-28'),['20261222','20261223','20261224','20261228'])
  const y26=new Set(usSessions(260,'2026-12-31').filter(d=>d.startsWith('2026')))
  for(const d of ['20260101','20260119','20260216','20260403','20260525','20260619','20260703','20260907','20261126','20261225'])assert.ok(!y26.has(d),d)
  assert.equal(y26.size,251)
  const y27=new Set(usSessions(270,'2027-12-31'))
  for(const d of ['20270326','20270618','20270705','20271224'])assert.ok(!y27.has(d),d)
  assert.ok(y27.has('20271231'),'2028-01-01은 토요일이라 전날은 거래일')
})
test('매일 거래되는 종목의 빠진 날만 찾는다',()=>{
  const days=usSessions(25,'2026-12-23'),recent=days.slice(-5),before=days.slice(0,20)
  const full=days.map(d=>bar(d))
  assert.deepEqual(missingSessions(full,recent,before),[])
  assert.deepEqual(missingSessions(full.filter(x=>x.d!=='20261222'),recent,before),['20261222'])
  assert.deepEqual(missingSessions(full.filter((_,i)=>i%2),recent,before),[],'거래가 뜸한 종목은 누락이 아니다')
})
test('새 자료에 빠진 날은 저장분을 지키고, 분할이면 새 자료만 쓴다',()=>{
  const saved=[bar('20261221'),bar('20261223',103)],fresh=[bar('20261221'),bar('20261222',101)]
  assert.deepEqual(mergeBars(saved,fresh).map(x=>x.d),['20261221','20261222','20261223'])
  assert.equal(mergeBars(saved,[bar('20261221',50),bar('20261222',51)]).length,2)
})
test('짧은 기간 재수집은 옛 이력을 잃지 않는다',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tm26-us-'));t.after(()=>fs.rm(dir,{recursive:true}))
  const env=process.env.TM26_LOCAL_DATA,original=globalThis.fetch;process.env.TM26_LOCAL_DATA=dir
  t.after(()=>{globalThis.fetch=original;if(env===undefined)delete process.env.TM26_LOCAL_DATA;else process.env.TM26_LOCAL_DATA=env})
  await fs.mkdir(path.join(dir,'us-bars'))
  await fs.writeFile(path.join(dir,'us-bars/AAA.json'),JSON.stringify({symbol:'AAA',checkedDay:closedUsDate(),bars:[bar('20200102'),bar('20201221'),bar('20201223',103)]}))
  const at=d=>Date.parse(`${d}T15:00:00Z`)/1000;let url=''
  globalThis.fetch=async u=>{url=String(u);const q=[100,101,null];return Response.json({chart:{result:[{meta:{symbol:'AAA'},timestamp:['2020-12-21','2020-12-22','2020-12-23'].map(at),indicators:{quote:[{open:q,high:q,low:q,close:q,volume:[1,1,1]}]}}]}})}
  assert.deepEqual((await dailyBars('AAA',10,{force:true,range:'1mo'})).map(x=>[x.d,x.c]),[['20200102',100],['20201221',100],['20201222',101],['20201223',103]])
  assert.match(url,/range=1mo/)
})
