import {equityComparator} from './equity-sort.mjs'
import {yahooEquityStatistics} from './yahoo-equity'
import {yahooEtfProfile} from './yahoo-etf'
import {isharesEtfProfile} from './ishares-etf'
import {issuerEtfProfile,BLOCKED_ISSUERS} from './issuer-etf'
import {leverageInfo} from './etf-profile-data.mjs'
import {enrichUsEquity} from './yahoo-equity-data.mjs'
import {getSql} from '@/lib/db'
import {fetchUsDay,fetchUsOhlcv,lastUsDay,hasUS,usKey} from '@/lib/massive'
import {cachedEconomy} from './economy-cache'
import {equitySymbol,numeric,marketRows,financialProjection} from './equities-data.mjs'
import {sectorEtfCatalog} from './sector-etfs-data.mjs'

import {sectorPeers} from './sector-peers.mjs'
import {catalog} from '../local-market.mjs'
import {candidateCodes,liveQuotes} from './live-quotes-data.mjs'
import {readFileSync,statSync} from 'node:fs'
import path from 'node:path'
// 시가총액 순위는 화면에 보이는 최신 시세(네이버 현재가)로 계산한다. 상위 후보만 받아 5분 동안 보관한다.
const liveMemo=new Map()
async function livePrices(symbols){
  const now=Date.now(),need=symbols.filter(x=>!(liveMemo.get(x)&&now-liveMemo.get(x).at<300000))
  for(let i=0;i<need.length;i+=50){
    const batch=need.slice(i,i+50)
    try{
      const res=await fetch('https://polling.finance.naver.com/api/realtime/worldstock/stock/'+batch.flatMap(candidateCodes).join(','),{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0',Referer:'https://stock.naver.com/'},signal:AbortSignal.timeout(6500)})
      if(!res.ok)continue
      const fresh=liveQuotes(await res.json(),batch)
      for(const sym of batch)liveMemo.set(sym,{at:now,price:fresh[sym]?.price>0?Number(fresh[sym].price):null})
    }catch{/* 실패하면 저장된 종가로 계산 */}
  }
  return liveMemo
}
function applyLive(rows,memo){
  for(const row of rows){
    const live=memo.get(row.symbol)?.price,stored=numeric(row.price)
    if(row.marketCap>0&&live>0&&stored>0){row.marketCap=row.marketCap*live/stored;row.marketCapLivePrice=live}
  }
}
// 시가총액이 비어 있는 종목은 '주가 × 상장주식수'로 추정해 채운다(주식수: screener/tools/fill_us_shares.py 가 data/us-shares.json 에 저장).
let sharesMemo=null
function sharesTable(){
  try{
    const file=path.join(process.cwd(),'..','data','us-shares.json'),mtime=statSync(file).mtimeMs
    if(!sharesMemo||sharesMemo.mtime!==mtime)sharesMemo={mtime,items:JSON.parse(readFileSync(file,'utf8')).items||{}}
    return sharesMemo.items
  }catch{return {}}
}
// 저장된 시가총액이 있어도, 전체 주식 종류 합계(Yahoo implied)로 계산한 값이 더 크면(알파벳 A·C 등) 그 값을 쓴다.
function fullCap(stored,meta,price){
  if(meta.kind!=='stock')return {value:stored,estimated:false}
  const est=estimatedCap(meta.symbol,price)
  if(est===null)return {value:stored,estimated:false}
  if(stored===null)return {value:est,estimated:true}
  return est>stored*1.05?{value:est,estimated:true}:{value:stored,estimated:false}
}
function estimatedCap(symbol,price){
  const row=sharesTable()[symbol],n=Math.max(row?.n||0,row?.imp||0),p=numeric(price)
  return n>0&&p!==null&&p>0?n*p:null
}
const SOURCE={name:'Yahoo Finance',url:'https://finance.yahoo.com'}
let snapshotMemo=null,snapshotPending=null
async function snapshot() {
  if(snapshotMemo&&Date.now()-snapshotMemo.at<300000)return snapshotMemo
  if(!snapshotPending)snapshotPending=(async()=>{
    let timer
    try {
      const data=await Promise.race([(async()=>{
        if(!process.env.DATABASE_URL)return null
        const sql=await getSql()
        return (await sql`SELECT stamp,payload FROM screener_snapshot WHERE market='US' ORDER BY created_at DESC LIMIT 1`)[0]
      })(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),12000)})])
      const rows=typeof data?.payload==='string'?JSON.parse(data.payload):data?.payload
      if(!data||!Array.isArray(rows))return {stamp:null,rows:new Map()}
      return snapshotMemo={at:Date.now(),stamp:data?.stamp||null,rows:new Map((Array.isArray(rows)?rows:[]).map(row=>[String(row['코드']||''),row]))}
    }catch{return {stamp:null,rows:new Map()}}finally{clearTimeout(timer)}
  })().finally(()=>{snapshotPending=null})
  return snapshotPending
}
async function universe() {
  if(!hasUS())throw new Error('미국 시세 연결이 설정되지 않았습니다.')
  return cachedEconomy('equity_universe_v1',3600000,async()=>{
    const days=[...new Set(Array.from({length:10},(_,i)=>lastUsDay(i)))].slice(0,6)
    let current=null,previous=null
    for(const day of days) {
      try {
        const observed=await fetchUsDay(day,{timeoutMs:6500})
        if(!current)current=observed;else {previous=observed;break}
      }catch{/* A holiday has no observation; try an earlier trading day. */}
    }
    if(!current)throw new Error('최근 미국장 시세를 받지 못했습니다.')
    const meta=await snapshot()
    return {series:marketRows(current,previous,meta.rows),day:current.day,previousDay:previous?.day||null,
      coverage:current.coverage,source:SOURCE,status:'delayed',fetchedAt:new Date().toISOString(),note:'로컬 수집이 완료된 미국 종목 일별 종가 · ETF 포함. 등락률은 직전 거래일 종가 대비입니다.'}
  })
}
async function securityCatalog(kind='all') {
 const items=await catalog();return {series:items.filter(x=>kind!=='etf'||x.kind==='etf'),fetchedAt:new Date().toISOString()}
}

function emptyQuote(meta,day) {
  return {...meta,value:null,price:null,open:null,high:null,low:null,volume:null,previousClose:null,change:null,changePercent:null,asOf:null,currency:'USD',source:SOURCE,status:'unavailable',history:[]}
}
export async function equityList({q='',page=1,pageSize=50,sort='volume',kind='all',sector=null}={}) {
  const [data,catalog,metaSnapshot]=await Promise.all([universe(),securityCatalog(kind==='stock'?'all':kind),snapshot()]),needle=q.trim().toUpperCase()
  const quotes=new Map(data.series.map(row=>[row.symbol,{...row,turnover:numeric(row.price)!==null&&numeric(row.volume)!==null?numeric(row.price)*numeric(row.volume):null,turnoverBasis:'close-times-volume'}]))
  const sectors=sector===null?null:sectorEtfCatalog(catalog.series)
  const all=(sectors?.items||catalog.series).map(meta=>({...emptyQuote(meta,data.day),...quotes.get(meta.symbol),marketCap:fullCap(numeric(metaSnapshot.rows.get(meta.symbol)?.['시가총액']),meta,quotes.get(meta.symbol)?.price).value,marketCapEstimated:fullCap(numeric(metaSnapshot.rows.get(meta.symbol)?.['시가총액']),meta,quotes.get(meta.symbol)?.price).estimated,name:meta.name,exchange:meta.exchange,kind:meta.kind,securityType:meta.securityType,sector:meta.sector||null}))
  const rows=all.filter(row=>(kind!=='stock'||row.kind==='stock')&&(sector===null||sector==='all'||row.sector===sector)&&`${row.symbol} ${row.name}`.toUpperCase().includes(needle))
  if(sort==='marketCap'||page===1){const top=[...rows].filter(r=>r.marketCap>0).sort((a,b)=>b.marketCap-a.marketCap).slice(0,300).map(r=>r.symbol);applyLive(rows,await livePrices(top))}
  const cmp=equityComparator(sort)
  rows.sort((a,b)=>Number(b.symbol===needle)-Number(a.symbol===needle)||cmp(a,b)||a.symbol.localeCompare(b.symbol))
  const pages=Math.max(1,Math.ceil(rows.length/pageSize)),actualPage=Math.min(page,pages)
  return {items:rows.slice((actualPage-1)*pageSize,actualPage*pageSize).map(({value,...row})=>row),total:all.length,matched:rows.length,
    page:actualPage,pageSize,pages,market:'US',kind,coverage:data.coverage,source:SOURCE,asOf:data.day,status:data.stale||catalog?.stale?'stale':data.status,
    ...(sectors?{sector,sectorGroups:sectors.groups,totalEtfs:catalog.series.length}:{}),
    note:sectors?'미국 ETF 중 이름으로 산업·산업 테마를 식별한 목록입니다. 편입 종목이나 공식 산업 분류를 검증한 결과는 아닙니다. 시세는 Yahoo 일별 종가입니다.':`미국 전체 상장 ${kind==='etf'?'ETF':'주식·ETF'} 목록 · Yahoo 일별 종가 · 미관측 가격은 — 표시`}
}
// 검색용 이름·코드 목록. 시가총액은 저장된 값만 쓰고 시세를 새로 부르지 않습니다.
export async function usSearchRows(){
  const [names,meta]=await Promise.all([securityCatalog(),snapshot()])
  return names.series.map(row=>{const saved=meta.rows.get(row.symbol);return {...row,marketCap:fullCap(numeric(saved?.['시가총액']),row,saved?.['현재가']).value}})
}
export async function equityPeers({symbol,page,pageSize}){
  const [data,names,meta]=await Promise.all([universe(),securityCatalog('stock'),snapshot()]),byName=new Map(names.series.map(row=>[row.symbol,row.name]))
  const quotes=new Map(data.series.map(row=>[row.symbol,{...row,name:byName.get(row.symbol)||row.name}]))
  return {...sectorPeers({snapshot:meta,quotes,symbol,market:'US',page,pageSize}),source:SOURCE,asOf:data.day,status:data.stale?'stale':data.status}
}
const PHYSICAL={silver:'은',gold:'금',platinum:'백금',palladium:'팔라듐'}
function holdingsReason(name,leverage,blocked=false){
 const phys=String(name).match(/\b(Silver|Gold|Platinum|Palladium)\s+(Trust|Shares)\b/i)
 if(phys)return {status:'none-by-design',text:`실물 ${PHYSICAL[phys[1].toLowerCase()]}을(를) 보유하는 신탁형 상품이라 개별 편입 종목이 없습니다. 보유 자산: ${PHYSICAL[phys[1].toLowerCase()]}`}
 if(leverage)return {status:'none-by-design',text:`${leverage.label} 상품입니다. 스왑·선물 같은 파생상품으로 기초자산(${leverage.underlying||'미확인'})을 추종해서 개별 편입 종목을 공시하지 않습니다.`}
 const hit=BLOCKED_ISSUERS.find(([re])=>re.test(name));if(hit||blocked)return {status:'unavailable',text:hit?hit[1]:'운용사 사이트가 자동 조회를 막아 자료를 받지 못했습니다.'}
 return {status:'unavailable',text:'Yahoo와 운용사 공식 자료에서 이 ETF의 편입 종목을 찾지 못했습니다.'}
}
function enrichEtf(item,y){
 const fundamentals={...(item.fundamentals||{})}
 if(y&&!(fundamentals.high52>0)&&y.high52>0&&y.low52>0){fundamentals.high52=y.high52;fundamentals.low52=y.low52;fundamentals.rangeSource=y.source}
 const {summary,...rest}=y||{}
 const etf={...rest,leverage:leverageInfo(item.name,y?.category)}
 if(!y||!y.holdings?.length){const r=holdingsReason(item.name,etf.leverage);etf.holdings=[];etf.holdingsStatus=r.status;etf.holdingsUnavailable=r.text}
 else etf.holdingsStatus='listed'
 if(!y&&!etf.leverage&&etf.holdingsStatus==='unavailable'){return {...item,etf}}
 if(!y)return {...item,etf}
 return {...item,fundamentals,profile:{...(item.profile||{}),description:summary||item.profile?.description||null,...(y?{source:y.source}:{})},etf}
}
// 1순위 Yahoo, 편입 종목이 비어 있으면 운용사 공식 자료(iShares, SPDR, Vanguard, VanEck)로 채운다.
async function etfProfile(symbol,name){
 const y=await yahooEtfProfile(symbol,name).catch(()=>null)
 if(y?.holdings?.length)return y
 if(/\b(Silver|Gold|Platinum|Palladium)\s+(Trust|Shares)\b/i.test(name))return y
 const alt=await isharesEtfProfile(symbol,name).catch(()=>null)||await issuerEtfProfile(symbol,name).catch(()=>null)
 if(!alt)return y
 return y?{...y,holdings:alt.holdings,holdingsAsOf:alt.holdingsAsOf,summary:y.summary||alt.summary,issuer:y.issuer||alt.issuer,source:y.source,holdingsSource:alt.source}:alt
}
async function reference(symbol) {
 const item=(await catalog()).find(x=>x.symbol===symbol);if(!item)throw new Error('종목 목록 없음');
 return {...item,description:null,website:null,employees:null,industry:null,sharesOutstanding:null,marketCap:null}
}

export async function equityDetail(symbol) {
  if(!equitySymbol(symbol))throw new RangeError('종목코드 형식이 올바르지 않습니다.')
  const market=await universe()
  let quote=market.series.find(row=>row.symbol===symbol)
  if(!quote) {
    const meta=(await securityCatalog()).series.find(row=>row.symbol===symbol)
    if(!meta)return {item:null,errors:['미국 종목 목록에서 해당 종목을 찾지 못했습니다.']}
    quote=emptyQuote(meta,market.day)
  }
  const data=await cachedEconomy(`equity_detail_v9_${market.day}_${symbol}`,3*3600000,async()=>{
    const isEtf=quote.kind==='etf'||(await reference(symbol).catch(()=>null))?.kind==='etf'
    const [bars,profile,meta,yahoo]=await Promise.allSettled([fetchUsOhlcv(symbol,400,{timeoutMs:12000}),reference(symbol),snapshot(),isEtf?Promise.resolve(null):yahooEquityStatistics(symbol)])
    const history=bars.status==='fulfilled'?bars.value.map(row=>({time:`${row.d.slice(0,4)}-${row.d.slice(4,6)}-${row.d.slice(6,8)}`,value:row.c,open:row.o,high:row.h,low:row.l,close:row.c,volume:row.v,isComplete:true})).filter(row=>row.time<=market.day):[]
    const details=profile.status==='fulfilled'?profile.value:null
    const item={...quote,name:details?.name||quote.name,marketCap:fullCap(details?.marketCap??null,{kind:quote.kind,symbol},quote.price).value,exchange:details?.exchange||quote.exchange,
      kind:details?.kind||quote.kind,history,historyAsOf:history.at(-1)?.time||null,historyStatus:history.length?'delayed':'unavailable',profile:details,
      fundamentals:meta.status==='fulfilled'?financialProjection(meta.value.rows.get(symbol),meta.value.stamp):null}
    const enriched=item.kind==='etf'?item:enrichUsEquity(item,yahoo.status==='fulfilled'?yahoo.value:null)
    return {series:[enriched],
      errors:[...(bars.status==='rejected'?['일봉을 받지 못했습니다.']:[]),...(profile.status==='rejected'?['기업 개요를 받지 못했습니다.']:[]),...(yahoo.status==='rejected'?['Yahoo 추가 통계를 받지 못했습니다.']:[])]}
  })
  let {value,...item}=data.series[0]
  if(item.kind==='etf')item=enrichEtf(item,await etfProfile(symbol,item.name))
  // The cached company/history is reusable, but its quote must not replace a newer market day.
  const {value:unused,history:empty,...latest}=quote
  // 시가총액은 목록과 같은 기준(네이버 현재가)으로 맞춘다.
  let cap=item.marketCap
  if(cap>0&&numeric(quote.price)>0){const live=(await livePrices([symbol])).get(symbol)?.price;if(live>0)cap=cap*live/numeric(quote.price)}
  return {item:{...item,...latest,name:item.name,kind:item.kind,exchange:item.exchange,marketCap:cap,status:market.stale||data.stale?'stale':quote.status},errors:data.errors||[]}
}
