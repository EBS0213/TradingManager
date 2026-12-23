// 위쪽 검색: 한국·미국 종목을 한 목록에서 찾고 순위를 매깁니다.
export const SEARCH_LIMIT=50
const EXCHANGES={KOSPI:'코스피',KOSDAQ:'코스닥',Q:'나스닥',N:'뉴욕',P:'NYSE Arca',A:'NYSE American',Z:'Cboe BZX',V:'IEX'}
// 두 시장을 한 줄로 세울 때만 쓰는 대략적인 환산값입니다. 화면에는 표시하지 않습니다.
const KRW_PER_USD=1400
export const searchText=value=>String(value??'').normalize('NFC').toLowerCase().replace(/\s+/g,'')
export const exchangeLabel=(exchange,market)=>EXCHANGES[exchange]||(market==='KR'?'한국':'미국')
const displayName=name=>String(name||'').replace(/\s+(?:-\s+)?Common Stock$/i,'')

export function searchEntry(row,market){
  const name=displayName(row.name),cap=Number(row.marketCap)
  return {symbol:row.symbol,name,market,kind:row.kind,exchange:exchangeLabel(row.exchange,market),
    code:searchText(row.symbol),text:searchText(name),size:cap>0?cap/(market==='KR'?KRW_PER_USD:1):0}
}
// 0 정확히 일치, 1 앞부분 일치, 2 중간 포함, null 불일치
export function matchRank(entry,query){
  if(entry.code===query||entry.text===query)return 0
  if(entry.code.startsWith(query)||entry.text.startsWith(query))return 1
  return entry.code.includes(query)||entry.text.includes(query)?2:null
}
export function searchSecurities(entries,q,limit=SEARCH_LIMIT){
  const query=searchText(q)
  if(!query)return []
  return entries.flatMap(entry=>{const rank=matchRank(entry,query);return rank===null?[]:[{entry,rank}]})
    .sort((a,b)=>a.rank-b.rank||Number(b.entry.code===query)-Number(a.entry.code===query)||b.entry.size-a.entry.size||a.entry.symbol.localeCompare(b.entry.symbol))
    .slice(0,limit).map(({entry:{symbol,name,market,kind,exchange}})=>({symbol,name,market,kind,exchange}))
}
/** 고른 종목이 열릴 화면. 종목코드를 검색어로 넘기면 주식·ETF 화면이 그 시장을 고릅니다. */
export const securityPage=item=>item.kind==='etf'?'etfs':'equities'
/** 검색어와 일치하는 부분을 나눕니다. 띄어쓰기가 달라도 찾습니다.
 * @param {string} value
 * @param {string} q */
export function highlightParts(value,q){
  const query=[...searchText(q)].map(char=>char.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*')
  if(!query)return [{text:value,match:false}]
  return value.split(new RegExp(`(${query})`,'gi')).map((text,index)=>({text,match:index%2===1})).filter(part=>part.text)
}
/** 지수 이름으로 시작하는 말은 종목이 아니라 지수 화면으로 보냅니다. */
export const isIndexTerm=key=>/^(?:kospi|kosdaq|nasdaq|sp500|dow|nikkei|dax|ftse)/.test(key)
