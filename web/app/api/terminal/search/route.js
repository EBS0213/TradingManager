// 위쪽 검색: 한국·미국 전체 종목에서 이름과 코드를 찾습니다.
import {usSearchRows} from '@/lib/terminal/equities'
import {koreanSearchRows} from '@/lib/terminal/equities-kr'
import {searchEntry,searchSecurities} from '@/lib/terminal/security-search.mjs'

export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=60
const SOURCES=[['KR',koreanSearchRows],['US',usSearchRows]]
const memo=new Map()
function entries(market,load){
  const saved=memo.get(market)
  if(saved&&Date.now()-saved.at<600_000)return saved.value
  const value=load().then(rows=>rows.map(row=>searchEntry(row,market)))
  memo.set(market,{at:Date.now(),value})
  value.catch(()=>{if(memo.get(market)?.value===value)memo.delete(market)})
  return value
}
export async function GET(request){
  const q=(new URL(request.url).searchParams.get('q')||'').slice(0,80)
  const loaded=await Promise.allSettled(SOURCES.map(([market,load])=>entries(market,load)))
  const missing=SOURCES.flatMap(([market],index)=>loaded[index].status==='rejected'?[market]:[])
  const items=searchSecurities(loaded.flatMap(result=>result.status==='fulfilled'?result.value:[]),q)
  return Response.json({items,missing},{status:missing.length===SOURCES.length?503:200,headers:{'Cache-Control':'no-store'}})
}
