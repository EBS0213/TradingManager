// 스크리너에서 누른 종목과 같은 업종의 종목 목록. 업종·점수·RS는 스크리닝 결과, 시세는 주식 목록과 같은 자료를 쓴다.
const num=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v)
const UNKNOWN=new Set(['','-','기타','미분류'])
const fit=row=>!row['제외사유']&&!row['부적합사유']
export function sectorPeers({snapshot,quotes,symbol,market,page=0,pageSize=50}){
  const picked=snapshot.rows.get(symbol),industry=String(picked?.['업종']||'').trim(),industryKnown=!UNKNOWN.has(industry)
  // 스크리너 기본 목록처럼 제외·부적합 종목은 빼되, 누른 종목은 항상 넣는다.
  const rows=industryKnown?[...snapshot.rows.values()].filter(row=>row===picked||(row['업종']===industry&&fit(row))):[picked||{'코드':symbol}]
  const list=rows.map(row=>{
    const code=String(row['코드']),{value,history,...quote}=quotes.get(code)||{},price=num(quote.price)??num(row['현재가']),volume=num(quote.volume)
    const change=num(quote.changePercent)??(num(row['등락률'])===null?null:num(row['등락률'])*100)
    return {open:null,high:null,low:null,previousClose:null,asOf:null,currency:market==='KR'?'KRW':'USD',...quote,symbol:code,name:quote.name||row['종목명']||code,
      price,changePercent:change,volume,turnover:num(quote.turnover)??(market==='US'&&price!==null&&volume!==null?price*volume:num(row['거래대금'])),
      sector:industryKnown?industry:null,industry:String(row['업종']||''),score:num(row['종합점수']),rs:num(row.RS),passed:row['판정']==='통과'&&fit(row)}
  }).sort((a,b)=>Number(b.passed)-Number(a.passed)||(b.score??-1)-(a.score??-1)||a.symbol.localeCompare(b.symbol))
  // 쪽을 지정하지 않으면 누른 종목이 있는 쪽을 연다.
  const pages=Math.max(1,Math.ceil(list.length/pageSize)),own=Math.floor(Math.max(0,list.findIndex(row=>row.symbol===symbol))/pageSize)+1,actual=page>0?Math.min(page,pages):own
  return {items:list.slice((actual-1)*pageSize,actual*pageSize),total:list.length,matched:list.length,passed:list.filter(row=>row.passed).length,
    page:actual,pageSize,pages,market,industry,industryKnown,stamp:snapshot.stamp}
}
