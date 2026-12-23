import {cachedEconomy} from './economy-cache'
import {equitySymbol} from './equities-data.mjs'
import {yahooSymbol} from './yahoo-equity-data.mjs'
import {parseYahooEtf,projectYahooEtf} from './etf-profile-data.mjs'
let blockedUntil=0
export async function yahooEtfProfile(symbol,name=''){
 if(!equitySymbol(symbol))throw new Error('지원하지 않는 Yahoo 종목코드')
 const data=await cachedEconomy(`yahoo_etf_v1_${symbol}`,12*3600000,async()=>{
  if(blockedUntil>Date.now())throw new Error('Yahoo 조회 제한 중')
  const res=await fetch(`https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol(symbol))}/holdings/`,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36','Accept':'text/html'},signal:AbortSignal.timeout(9000)})
  if([401,403,429].includes(res.status)){blockedUntil=Date.now()+15*60_000;throw new Error('Yahoo ETF 조회 제한')}
  if(!res.ok)throw new Error(`Yahoo ETF HTTP ${res.status}`)
  let html=await res.text(),d
  try{d=parseYahooEtf(html,symbol)}catch{
   // Yahoo 가 가끔 펀드 자료 없이 페이지를 주므로 한 번 더 시도한다.
   await new Promise(r=>setTimeout(r,800))
   const again=await fetch(`https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol(symbol))}/holdings/`,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36','Accept':'text/html'},signal:AbortSignal.timeout(9000)})
   d=parseYahooEtf(await again.text(),symbol)
  }
  return {series:[projectYahooEtf(d,symbol,name)]}
 })
 return {...data.series[0],stale:Boolean(data.stale)}
}
