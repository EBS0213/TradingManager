/* 한국 일봉을 정규장 값으로 맞춥니다.

   네이버 일봉은 2026-09-14 부터 지난날 종가(일부 날은 고가·저가)에 저녁 시간외 가격을 담습니다.
   스크리너가 확인해 둔 정규장 값(data/kr-regular/코드.json)을 덮고,
   스크리너가 다루지 않는 종목(우선주·스팩 등)은 일별 시세의 전일 대비로 종가만 되짚습니다.
   같은 규칙이 screener/screener/regular.py 에도 있습니다 — 한쪽만 고치지 말 것. */
import path from 'node:path'
import {dataRoot,readJson} from './local-market.mjs'

export const SINCE='20260914'
const LOW=.53,HIGH=1.87
const number=v=>{const n=Number(String(v??'').replaceAll(',',''));return v==null||v===''||!Number.isFinite(n)?null:n}

/** 저장된 정규장 값 [날짜,시,고,저,종] 을 덮습니다. 시가 비율로 분할·감자에 따른 척도 차이를 맞춥니다. */
export function overlayRegular(rows,saved) {
  const map=new Map((saved||[]).map(x=>[x[0],x]))
  return rows.map(r=>{
    const x=map.get(r.d)
    if(!x||!(x[1]>0)||!(r.o>0))return r
    const f=r.o/x[1],scale=Math.abs(f-1)<=.005?1:f
    return {...r,h:Math.round(x[2]*scale),l:Math.round(x[3]*scale),c:Math.round(x[4]*scale)}
  })
}
/** 일별 시세(최신순) → 정규장 종가. 어떤 날의 정규장 종가 = 다음 거래일의 (종가 − 전일 대비). */
export function closesFromDaily(rows,daily) {
  const list=daily.map(x=>({d:String(x.localTradedAt||'').slice(0,10).replaceAll('-',''),c:number(x.closePrice),diff:number(x.compareToPreviousClosePrice)}))
    .filter(x=>x.d&&x.c&&x.diff!=null).sort((a,b)=>a.d.localeCompare(b.d))
  const next=new Map(list.slice(1).map((x,i)=>[list[i].d,{own:list[i].c,base:x.c-x.diff}]))
  return rows.map(r=>{
    const x=next.get(r.d)
    if(!x||r.d<SINCE)return r
    const c=[x.base*r.c/x.own,x.base].sort((a,b)=>Math.abs(a/r.c-1)-Math.abs(b/r.c-1))[0],ratio=c/r.c
    if(!(ratio>=LOW&&ratio<=HIGH)||Math.round(c)===r.c)return r
    const close=Math.round(c)
    return {...r,c:close,h:Math.max(r.h??close,close),l:Math.min(r.l??close,close)}
  })
}
/** 일봉 [{d,o,h,l,c,v}] 을 정규장 값으로. 확인할 자료가 없으면 받은 그대로 돌려줍니다. */
export async function regularBars(code,rows) {
  if(!/^\d{5}[0-9A-Z]$/.test(code)||!rows?.length||rows.at(-1).d<SINCE)return rows
  const saved=await readJson(path.join(dataRoot(),'kr-regular',code+'.json'))
  if(saved?.length)return overlayRegular(rows,saved)
  try {
    const pages=Math.min(4,Math.ceil((rows.filter(x=>x.d>=SINCE).length+1)/60))
    const daily=(await Promise.all(Array.from({length:pages},async(_,i)=>{
      const r=await fetch(`https://m.stock.naver.com/api/stock/${code}/price?pageSize=60&page=${i+1}`,{cache:'no-store',headers:{'user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(5000)})
      if(!r.ok)throw new Error(`HTTP ${r.status}`)
      return r.json()
    }))).flat()
    return closesFromDaily(rows,daily)
  } catch {return rows}
}
/** 네이버 차트 주소의 모양(localDate·closePrice …)을 그대로 두고 값만 맞춥니다. */
export async function regularPriceInfos(code,infos) {
  if(!Array.isArray(infos)||!infos.length)return infos
  const fixed=await regularBars(code,infos.map(x=>({d:x.localDate,o:x.openPrice,h:x.highPrice,l:x.lowPrice,c:x.closePrice})))
  return infos.map((x,i)=>({...x,highPrice:fixed[i].h,lowPrice:fixed[i].l,closePrice:fixed[i].c}))
}
