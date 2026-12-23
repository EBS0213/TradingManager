import {cachedEconomy} from './economy-cache'
import {equitySymbol} from './equities-data.mjs'
import {readXlsx} from './xlsx-lite.mjs'
import {parseSheetHoldings,parseVanguardHoldings,projectBasic} from './ishares-etf-data.mjs'
const UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'
const hdr={'User-Agent':UA}
const sig=()=>AbortSignal.timeout(20000)
async function getJson(url){const r=await fetch(url,{cache:'no-store',headers:{...hdr,Accept:'application/json'},signal:sig()});if(!r.ok)throw new Error(`HTTP ${r.status}`);return r.json()}
async function getXlsx(url,headers=hdr){const r=await fetch(url,{cache:'no-store',headers,signal:sig()});if(!r.ok)throw new Error(`HTTP ${r.status}`);if(!/spreadsheet|excel|octet/i.test(r.headers.get('content-type')||''))throw new Error('xlsx 가 아닌 응답');return readXlsx(Buffer.from(await r.arrayBuffer()))}

async function spdr(symbol){
 const url=`https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-${symbol.toLowerCase()}.xlsx`
 return projectBasic(parseSheetHoldings(await getXlsx(url)),symbol,'SPDR (State Street)','State Street SPDR',`https://www.ssga.com/us/en/intermediary/etfs/funds/${symbol.toLowerCase()}`)
}
async function vanguard(symbol){
 let json
 for(const kind of ['stock','bond']){try{json=await getJson(`https://investor.vanguard.com/vmf/api/${symbol}/portfolio-holding/${kind}.json`);if(json?.fund?.entity?.length)break}catch{}}
 return projectBasic(parseVanguardHoldings(json),symbol,'Vanguard','Vanguard',`https://investor.vanguard.com/investment-products/etfs/profile/${symbol.toLowerCase()}`)
}
// VanEck 은 쿠키 확인 단계(리다이렉트)가 있어 같은 사이트가 내려주는 쿠키를 그대로 받아 이어 간다. 접근 제한을 우회하지는 않는다.
async function vaneck(symbol,name){
 const slug=`${name.replace(/^VanEck\s+/i,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}-${symbol.toLowerCase()}`
 const url=`https://www.vaneck.com/us/en/investments/${slug}/downloads/holdings/`
 let cookie='',next=url
 for(let hop=0;hop<4;hop++){
  const r=await fetch(next,{cache:'no-store',redirect:'manual',headers:{...hdr,...(cookie?{Cookie:cookie}:{})},signal:sig()})
  const set=r.headers.getSetCookie?.().map(c=>c.split(';')[0]).filter(Boolean)||[];if(set.length)cookie=[...new Set([...cookie.split('; ').filter(Boolean),...set])].join('; ')
  if(r.status>=300&&r.status<400){next=new URL(r.headers.get('location'),next).href;continue}
  if(!r.ok)throw new Error(`HTTP ${r.status}`)
  if(!/spreadsheet|excel|octet/i.test(r.headers.get('content-type')||''))throw new Error('xlsx 가 아닌 응답')
  return projectBasic(parseSheetHoldings(readXlsx(Buffer.from(await r.arrayBuffer()))),symbol,'VanEck','VanEck',`https://www.vaneck.com/us/en/investments/${slug}/holdings/`)
 }
 throw new Error('VanEck 리다이렉트 반복')
}
export const BLOCKED_ISSUERS=[[/^Schwab\b/i,'Schwab 공식 사이트가 자동 조회를 막고 있어(HTTP 403) 가져오지 않았습니다.']]
export function issuerKind(name=''){
 if(/^(SPDR|State Street)/i.test(name))return 'spdr'
 if(/^Vanguard/i.test(name))return 'vanguard'
 if(/^VanEck/i.test(name))return 'vaneck'
 return null
}
export async function issuerEtfProfile(symbol,name=''){
 if(!equitySymbol(symbol))throw new Error('지원하지 않는 종목코드')
 const kind=issuerKind(name);if(!kind)throw new Error('지원하는 운용사가 아닙니다')
 const data=await cachedEconomy(`issuer_etf_v1_${symbol}`,12*3600000,async()=>({series:[await ({spdr,vanguard,vaneck}[kind])(symbol,name)]}))
 return {...data.series[0],stale:Boolean(data.stale)}
}
