import fs from 'node:fs/promises'
import path from 'node:path'
import {catalog,dailyBars,dataRoot,saveJson,readJson,closedUsDate,usSessions,missingSessions} from '../lib/local-market.mjs'
const args=process.argv.slice(2),limit=Number(args[args.indexOf('--limit')+1])||0
const all=await catalog(),items=all.filter(x=>['CS','ETF'].includes(x.securityType))
const priority=new Set(['SPY','QQQ','DIA','IWM','AAPL','MSFT','NVDA','AMZN','GOOGL','META','TSLA'])
items.sort((a,b)=>Number(priority.has(b.symbol))-Number(priority.has(a.symbol))||Number(a.kind==='etf')-Number(b.kind==='etf')||a.symbol.localeCompare(b.symbol))
if(args.includes('--catalog-only')){console.log('미국 종목 목록 '+items.length);process.exit(0)}
const chosen=limit?items.slice(0,limit):items
const fillOnly=args.includes('--fill-gaps')   // 전체 수집 없이 빠진 거래일만 채웁니다
const pause=()=>new Promise(r=>setTimeout(r,350))
const barsFile=symbol=>path.join(dataRoot(),'us-bars',symbol+'.json'),statusFile=path.join(dataRoot(),'us-collection-status.json')
const lock=path.join(dataRoot(),'us-collection.lock')
await fs.mkdir(dataRoot(),{recursive:true})
try {await fs.writeFile(lock,String(process.pid),{flag:'wx',mode:0o600})}
catch(error) {
  if(error.code!=='EEXIST')throw error
  const pid=Number(await fs.readFile(lock,'utf8'))
  let alive=true
  try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')alive=false;else throw e}
  if(alive)throw new Error('미국 시세 수집이 이미 진행 중입니다.')
  await fs.unlink(lock);await fs.writeFile(lock,String(process.pid),{flag:'wx',mode:0o600})
}
let ok=0,checked=0,failed=[],stopped=false,previous=null
const startedAt=new Date().toISOString()
try {
  if(fillOnly){
    previous=await readJson(statusFile)
    if(!previous?.coverage||previous.day!==closedUsDate())throw new Error('오늘 회차의 전체 수집이 먼저 끝나야 합니다.')
    ;({checked,ok}=previous.coverage);failed=previous.failed||[]
  }
  else for(const [i,item] of chosen.entries()) {
    checked++
    try {await dailyBars(item.symbol,1300);ok++}
    catch(error){failed.push({symbol:item.symbol,error:error.message});if([401,403,429].includes(error.status)){stopped=true;break}}
    if(i%25===0) {
      await saveJson(statusFile,{startedAt,day:closedUsDate(),total:chosen.length,checked,ok,failed:failed.length,running:true})
      console.log(`미국 일봉 ${i+1}/${chosen.length} · 정상 ${ok} · 누락 ${failed.length}`)
    }
    await pause()
  }
  // 제공처가 최근 거래일을 빠뜨리면(2026-12-22 사례) 그 종목만 짧은 기간으로 다시 받습니다.
  const sessions=usSessions(5),before=usSessions(25).slice(0,20)
  const gapsOf=async item=>missingSessions((await readJson(barsFile(item.symbol)))?.bars,sessions,before)
  if(!limit&&!stopped) {
    const targets=[]
    for(const item of chosen)if((await gapsOf(item)).length)targets.push(item)
    if(targets.length)console.log(`최근 거래일이 빠진 ${targets.length}종목을 다시 받습니다`)
    for(const [i,item] of targets.entries()) {
      try{await dailyBars(item.symbol,1300,{force:true,range:'1mo'})}
      catch(error){if([401,403,429].includes(error.status)){console.log(`제공처 제한(HTTP ${error.status})으로 보충을 멈춥니다`);break}}
      if(i%200===0)console.log(`빠진 날 보충 ${i+1}/${targets.length}`)
      await pause()
    }
  }
  const gaps=Object.fromEntries(sessions.map(d=>[d,0]))
  // Build same-date cross sections. Missing symbols are never silently called "all stocks".
  const days={};let observed=0
  for(const item of items) {
    const saved=await readJson(barsFile(item.symbol))
    if(!saved?.bars?.length)continue
    observed++
    const rows=saved.bars,missing=missingSessions(rows,sessions,before)
    for(const d of missing)gaps[d]++
    for(let i=Math.max(1,rows.length-6);i<rows.length;i++) {
      const x=rows[i],last=rows[i-1],gap=missing.some(d=>d>last.d&&d<x.d),day=`${x.d.slice(0,4)}-${x.d.slice(4,6)}-${x.d.slice(6,8)}`
      ;(days[day]??={rows:[]}).rows.push({sym:item.symbol,o:x.o,h:x.h,l:x.l,c:x.c,v:x.v,rate:last.c&&!gap?(x.c/last.c-1)*100:null,amt:x.c*x.v})
    }
  }
  const coverage={expected:items.length,observed,checked,ok,failed:failed.length,partial:Boolean(limit||stopped||failed.length||observed<items.length)}
  if(Object.values(gaps).some(Boolean))console.log('남은 누락 '+JSON.stringify(gaps))
  for(const entry of Object.values(days))entry.coverage={expected:items.length,observed:entry.rows.length,partial:entry.rows.length<items.length}
  if(observed)await saveJson(path.join(dataRoot(),'us-market.json'),{source:'Yahoo Finance',fetchedAt:new Date().toISOString(),days,coverage})
  await saveJson(statusFile,{startedAt:previous?.startedAt||startedAt,day:closedUsDate(),finishedAt:new Date().toISOString(),running:false,coverage,failed,stopped,sessions,gaps})
  console.log(JSON.stringify(coverage));if(stopped)process.exitCode=2
}finally{await fs.unlink(lock)}
