// Daily, personal-use observations. No paid API keys or cloud database.
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

export const dataRoot = () => process.env.TM26_LOCAL_DATA || path.resolve(process.cwd(), '../data')
const validSymbol = /^[A-Z][A-Z0-9.\-]{0,14}$/
const pending = new Map()
const writes = new Map()
export async function saveJson(file, value) {
  file = path.resolve(file)
  const key = process.platform === 'win32' ? file.toLowerCase() : file
  // Windows cannot always replace a destination while another replacement is
  // pending. Queue writers for this file; unrelated files remain independent.
  const previous = writes.get(key) || Promise.resolve()
  const work = previous.catch(() => {}).then(async () => {
    await fs.mkdir(path.dirname(file), {recursive:true})
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temporary, JSON.stringify(value), {mode:0o600, flag:'wx'})
      for (let attempt = 0; ; attempt++) {
        try { await fs.rename(temporary, file); break }
        catch (error) {
          // Readers in another process or antivirus can briefly hold the file.
          // Keep the old cache intact and stop retrying persistent failures.
          if (process.platform !== 'win32' || attempt >= 7 ||
              !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
          await delay(Math.min(10 * 2 ** attempt, 200))
        }
      }
    } finally {
      await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error })
    }
  })
  writes.set(key, work)
  try {
    await work
  } finally {
    if (writes.get(key) === work) writes.delete(key)
  }
}
export async function readJson(file) { try { return JSON.parse(await fs.readFile(file,'utf8')) } catch { return null } }
export function closedUsDate(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]))
  const d = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00Z`)
  // Wait until 18:00 ET; never persist an unfinished daily candle as a close.
  if(Number(parts.hour)<18)d.setUTCDate(d.getUTCDate()-1)
  while([0,6].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()-1)
  return d.toISOString().slice(0,10)
}
/* 뉴욕증권거래소 휴장일 — 규칙으로 정해지는 날만 셉니다(국장·재해로 인한 임시 휴장은 없음). */
function usHolidays(year) {
  const iso=d=>d.toISOString().slice(0,10),at=(m,d)=>new Date(Date.UTC(year,m-1,d))
  const nth=(m,week,n)=>{const d=at(m,1);d.setUTCDate(1+(week-d.getUTCDay()+7)%7+(n-1)*7);return iso(d)}
  const last=(m,week)=>{const d=new Date(Date.UTC(year,m,0));d.setUTCDate(d.getUTCDate()-(d.getUTCDay()-week+7)%7);return iso(d)}
  const observed=(m,d)=>{const x=at(m,d),w=x.getUTCDay();if(w===0)x.setUTCDate(x.getUTCDate()+1);if(w===6)x.setUTCDate(x.getUTCDate()-1);return iso(x)}
  const a=year%19,b=Math.floor(year/100),c=year%100,h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30
  const l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7,m=Math.floor((a+11*h+22*l)/451),k=h+l-7*m+114
  const goodFriday=at(Math.floor(k/31),k%31+1);goodFriday.setUTCDate(goodFriday.getUTCDate()-2)
  // 1월 1일이 토요일이면 전날(12/31)은 쉬지 않습니다.
  return new Set([...(at(1,1).getUTCDay()===6?[]:[observed(1,1)]),nth(1,1,3),nth(2,1,3),iso(goodFriday),last(5,1),observed(6,19),observed(7,4),nth(9,1,1),nth(11,4,4),observed(12,25)])
}
/** end(포함)까지 최근 count 거래일 — 오래된 날부터 'YYYYMMDD'. */
export function usSessions(count=5, end=closedUsDate()) {
  const out=[],d=new Date(`${end}T12:00:00Z`)
  while(out.length<count){
    const day=d.toISOString().slice(0,10)
    if(![0,6].includes(d.getUTCDay())&&!usHolidays(d.getUTCFullYear()).has(day))out.unshift(day.replaceAll('-',''))
    d.setUTCDate(d.getUTCDate()-1)
  }
  return out
}
/** 거의 매일 거래되는 종목인데 최근 거래일 자료가 빠졌으면 그 날짜들. 원래 거래가 뜸한 종목은 빈 목록입니다. */
export function missingSessions(bars, recent=usSessions(5), before=usSessions(25).slice(0,20)) {
  if(!bars?.length)return []
  const have=new Set(bars.slice(-40).map(x=>x.d))
  if(before.filter(d=>have.has(d)).length<18)return []
  return recent.filter(d=>!have.has(d))
}
/** 새로 받은 일봉에 빠진 날이 있으면 저장해 둔 값을 지킵니다. 분할로 과거 가격이 바뀌었으면 새 자료만 씁니다. */
export function mergeBars(saved, fresh) {
  if(!saved?.length)return fresh
  const now=new Map(fresh.map(x=>[x.d,x])),shared=saved.filter(x=>now.has(x.d)).slice(-10)
  if(!shared.length||shared.some(x=>Math.abs(now.get(x.d).c/x.c-1)>.005))return fresh
  const first=fresh[0].d
  return [...fresh,...saved.filter(x=>x.d>=first&&!now.has(x.d))].sort((a,b)=>a.d.localeCompare(b.d))
}
export function parseYahooBars(body, symbol, cutoff=closedUsDate()) {
  const r=body?.chart?.result?.[0]
  if(body?.chart?.error || !r || String(r.meta?.symbol).toUpperCase()!==symbol.replaceAll('.','-').toUpperCase())throw new Error('Yahoo 종목 확인 실패')
  const q=r.indicators?.quote?.[0]
  if(!q)throw new Error('Yahoo 일봉 없음')
  const finite=x=>typeof x==='number'&&Number.isFinite(x)
  const rows=(r.timestamp||[]).map((stamp,i)=>({d:new Intl.DateTimeFormat('en-CA',{timeZone:r.meta.exchangeTimezoneName||'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp*1000)).replaceAll('-',''),o:q.open?.[i],h:q.high?.[i],l:q.low?.[i],c:q.close?.[i],v:q.volume?.[i]}))
    .filter(x=>x.d<=cutoff.replaceAll('-','')&&[x.o,x.h,x.l,x.c,x.v].every(finite)&&x.c>0&&x.v>=0)
  if(!rows.length)throw new Error('완료된 미국 일봉이 없습니다')
  // Yahoo chart OHLC is split adjusted; do not mix dividend-adjusted Close with raw OHL.
  return rows.sort((a,b)=>a.d.localeCompare(b.d))
}
export async function dailyBars(symbol, count=520, {force=false,range='5y'}={}) {
  symbol=String(symbol).toUpperCase()
  if(!validSymbol.test(symbol))throw new Error('종목코드 형식 확인 실패')
  const file=path.join(dataRoot(),'us-bars',symbol+'.json'),saved=await readJson(file)
  if(!force&&saved?.checkedDay===closedUsDate()&&saved?.bars?.length)return saved.bars.slice(-count)
  if(pending.has(symbol))return (await pending.get(symbol)).slice(-count)
  const work=(async()=>{
    const response=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol.replaceAll('.','-'))}?range=${range}&interval=1d`,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(20000),cache:'no-store'})
    if(!response.ok){const error=new Error(`Yahoo HTTP ${response.status}`);error.status=response.status;throw error}
    const body=await response.json(),fresh=parseYahooBars(body,symbol)
    // 짧은 기간만 받았으면 앞쪽 이력은 저장분을 그대로 씁니다. 분할이 있었다면 전체를 다시 받습니다.
    let bars=mergeBars(saved?.bars,fresh)
    if(range!=='5y'&&saved?.bars?.length){
      if(bars===fresh)throw new Error('과거 가격이 조정되어 전체 이력이 필요합니다')
      bars=[...saved.bars.filter(x=>x.d<fresh[0].d),...bars]
    }
    await saveJson(file,{symbol,source:'Yahoo Finance',checkedDay:closedUsDate(),fetchedAt:new Date().toISOString(),bars})
    return bars
  })().finally(()=>pending.delete(symbol))
  pending.set(symbol,work)
  return (await work).slice(-count)
}
export async function catalog({refresh=false}={}) {
  const file=path.join(dataRoot(),'us-catalog.json'),saved=await readJson(file)
  if(!refresh&&saved?.items?.length&&Date.now()-Date.parse(saved.fetchedAt)<86400000)return saved.items
  if(pending.has('catalog'))return pending.get('catalog')
  const task=(async()=>{
  try {
    const r=await fetch('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt',{signal:AbortSignal.timeout(30000)})
    if(!r.ok)throw new Error(`Nasdaq HTTP ${r.status}`)
    const [header,...lines]=(await r.text()).trim().split(/\r?\n/),keys=header.split('|')
    const items=lines.map(line=>Object.fromEntries(line.split('|').map((v,i)=>[keys[i],v])))
      .filter(x=>x['Test Issue']==='N'&&validSymbol.test(x.Symbol)&&x['Security Name'])
      .map(x=>({symbol:x.Symbol,name:x['Security Name'],kind:x.ETF==='Y'?'etf':'stock',securityType:x.ETF==='Y'?'ETF':/warrant|preferred|depositary shares|rights|units\b/i.test(x['Security Name'])?'OTHER':'CS',exchange:x['Listing Exchange'],value:1,status:'available'}))
    if(items.length<1000)throw new Error('미국 종목 목록이 불완전합니다')
    await saveJson(file,{fetchedAt:new Date().toISOString(),source:'Nasdaq Trader',items});return items
  } catch(error) { if(saved?.items?.length)return saved.items;throw error }
  })().finally(()=>pending.delete('catalog'))
  pending.set('catalog',task)
  return task
}
export async function marketDay(day=closedUsDate()) {
  const payload=await readJson(path.join(dataRoot(),'us-market.json'))
  const entry=payload?.days?.[day]
  if(!entry?.rows?.length)throw new Error(`${day} 미국 일봉 수집이 아직 완료되지 않았습니다`)
  return {...entry,day,total:entry.rows.length,coverage:entry.coverage||payload.coverage}
}
