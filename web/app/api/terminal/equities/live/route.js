import {json} from '@/lib/terminal/http'
import {candidateCodes,liveQuotes,symbolOk,refineSmall} from '@/lib/terminal/live-quotes-data.mjs'
import {marketDay} from '@/lib/local-market.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=20
const TTL=8_000,memo=new Map()
let closes=null
// 네이버는 1달러 미만 가격을 소수 둘째 자리로 반올림해 주므로, 저장된 전일 종가와 등락률로 다시 계산한다.
async function storedCloses(){if(closes&&Date.now()-closes.at<600_000)return closes.map;let map=new Map();try{const day=await marketDay();for(const r of day.rows)if(r?.sym&&Number(r.c)>0)map.set(r.sym,Number(r.c))}catch{}closes={at:Date.now(),map};return map}
const URL_BASE='https://polling.finance.naver.com/api/realtime/worldstock/stock/'
// 화면에 보이는 미국 종목(표의 현재 페이지·선택 종목)만 현재가로 덮어쓴다. 전 종목 실시간은 받지 않는다.
export async function GET(request){
  const raw=(new URL(request.url).searchParams.get('symbols')||'').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean)
  const symbols=[...new Set(raw)].slice(0,60)
  if(!symbols.length||symbols.some(symbol=>!symbolOk(symbol)))return json({error:'종목 코드를 확인해 주세요'},400)
  const now=Date.now(),items={},missing=[]
  for(const symbol of symbols){const hit=memo.get(symbol);if(hit&&now-hit.at<TTL){if(hit.quote)items[symbol]=hit.quote}else missing.push(symbol)}
  if(missing.length){
    try{
      const codes=missing.flatMap(candidateCodes).join(',')
      const response=await fetch(URL_BASE+codes,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0',Referer:'https://stock.naver.com/'},signal:AbortSignal.timeout(6500)})
      if(!response.ok)throw new Error('HTTP '+response.status)
      const fresh=liveQuotes(await response.json(),missing)
      const stored=await storedCloses();for(const symbol of Object.keys(fresh))fresh[symbol]=refineSmall(fresh[symbol],stored.get(symbol))
      for(const symbol of missing){memo.set(symbol,{at:now,quote:fresh[symbol]||null});if(fresh[symbol])items[symbol]=fresh[symbol]}
    }catch{return json({items,status:'partial',error:'실시간 시세 제공처 응답 없음'})}
  }
  if(memo.size>2000)for(const [key,value] of memo)if(now-value.at>60_000)memo.delete(key)
  return json({items,status:'ok',fetchedAt:new Date(now).toISOString(),source:{name:'NAVER Finance',url:'https://stock.naver.com/worldstock'}})
}
