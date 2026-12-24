import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {overlayRegular,closesFromDaily,regularBars,regularPriceInfos} from '../lib/kr-regular.mjs'

const rows=[{d:'20261222',o:183900,h:185600,l:177500,c:177600,v:1},{d:'20261223',o:180600,h:185700,l:179100,c:182300,v:1},{d:'20261224',o:184100,h:184400,l:181600,c:183100,v:1}]
const daily=[['2026-12-24','183,100','2,300'],['2026-12-23','182,300','3,400'],['2026-12-22','177,600','-8,000']].map(([localTradedAt,closePrice,compareToPreviousClosePrice])=>({localTradedAt,closePrice,compareToPreviousClosePrice}))

test('저장된 정규장 값을 덮고 분할이면 척도를 맞춘다',()=>{
  const saved=[['20261223',180600,185000,179200,180800]]
  assert.deepEqual(overlayRegular(rows,saved).map(x=>x.c),[177600,180800,183100])
  assert.deepEqual(overlayRegular([{d:'20261223',o:90300,h:1,l:1,c:1}],saved)[0],{d:'20261223',o:90300,h:92500,l:89600,c:90400})
})
test('저장된 값이 없으면 전일 대비로 정규장 종가를 되짚는다',()=>{
  assert.deepEqual(closesFromDaily(rows,daily).map(x=>x.c),[178900,180800,183100])
  const split=closesFromDaily([{d:'20261222',o:500,h:530,l:490,c:520}],[{localTradedAt:'2026-12-22',closePrice:'1,040',compareToPreviousClosePrice:'0'},{localTradedAt:'2026-12-23',closePrice:'530',compareToPreviousClosePrice:'20'}])
  assert.equal(split[0].c,510)
})
test('파일을 먼저 쓰고, 없으면 받아 오며, 실패하면 그대로 둔다',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tm26-kr-')),env=process.env.TM26_LOCAL_DATA,original=globalThis.fetch
  process.env.TM26_LOCAL_DATA=dir
  t.after(async()=>{globalThis.fetch=original;if(env===undefined)delete process.env.TM26_LOCAL_DATA;else process.env.TM26_LOCAL_DATA=env;await fs.rm(dir,{recursive:true})})
  let calls=0;globalThis.fetch=async()=>{calls++;return Response.json(daily)}
  assert.equal((await regularBars('005935',rows))[1].c,180800);assert.equal(calls,1)
  globalThis.fetch=async()=>{throw new Error('offline')}
  assert.deepEqual(await regularBars('005935',rows),rows)
  await fs.mkdir(path.join(dir,'kr-regular'));await fs.writeFile(path.join(dir,'kr-regular/005930.json'),JSON.stringify([['20261223',180600,185700,179100,180800]]))
  const infos=await regularPriceInfos('005930',rows.map(x=>({localDate:x.d,openPrice:x.o,highPrice:x.h,lowPrice:x.l,closePrice:x.c,accumulatedTradingVolume:7})))
  assert.deepEqual([infos[1].closePrice,infos[1].accumulatedTradingVolume],[180800,7])
  assert.equal(await regularBars('KOSPI',rows),rows)
})
