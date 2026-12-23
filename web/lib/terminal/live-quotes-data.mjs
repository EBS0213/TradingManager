// 미국 종목 현재가 덮어쓰기용 — 네이버 해외주식 시세(polling) 응답을 화면용 모양으로 바꾼다.
// 가격·등락·전일 종가·시가/고가/저가·거래량·체결 시각을 모두 같은 응답에서 가져와 서로 어긋나지 않게 한다.
const num=value=>{const n=Number(String(value??'').replace(/,/g,''));return String(value??'').trim()!==''&&Number.isFinite(n)?n:null}
const round=value=>value===null?null:Math.round(value*10000)/10000
const time=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null
export const symbolOk=symbol=>/^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z])?$/.test(symbol)
// 같은 종목이 거래소에 따라 코드가 달라서(NASDAQ .O, NYSE 없음, 일부 ETF .K) 후보를 모두 물어본다.
export const candidateCodes=symbol=>[...new Set([symbol,symbol+'.O',symbol+'.K'])]
export function liveQuote(row){
  const price=num(row?.closePriceRaw??row?.closePrice),change=num(row?.compareToPreviousClosePriceRaw??row?.compareToPreviousClosePrice),
    percent=num(row?.fluctuationsRatioRaw??row?.fluctuationsRatio),asOf=time(row?.localTradedAt)
  if(!row?.symbolCode||price===null||price<=0||change===null||percent===null||!asOf)return null
  const over=row.overMarketPriceInfo,overPrice=num(over?.overPrice)
  const extended=over&&overPrice!==null&&overPrice>0&&time(over.localTradedAt)?{
    session:over.tradingSessionType==='PRE_MARKET'?'pre':over.tradingSessionType==='AFTER_MARKET'?'after':'extended',
    open:over.overMarketStatus==='OPEN',price:overPrice,change:num(over.compareToPreviousClosePrice),changePercent:num(over.fluctuationsRatio),asOf:time(over.localTradedAt)}:null
  const delay=num(row.delayTime??row.stockExchangeType?.delayTime)
  return {symbol:row.symbolCode,price,change,changePercent:percent,previousClose:round(price-change),
    open:num(row.openPriceRaw),high:num(row.highPriceRaw),low:num(row.lowPriceRaw),volume:num(row.accumulatedTradingVolumeRaw),
    asOf,marketStatus:row.marketStatus||null,delayMinutes:delay,extended,
    source:{name:'NAVER Finance',url:'https://stock.naver.com/worldstock'}}
}
export function liveQuotes(body,wanted){
  const want=new Set(wanted),out={}
  for(const row of Array.isArray(body?.datas)?body.datas:[]){
    const quote=liveQuote(row)
    if(quote&&want.has(quote.symbol))out[quote.symbol]=quote
  }
  return out
}

// 가격이 1달러 미만이면 저장된 직전 종가(stored)와 등락률로 소수점 아래를 되살린다. 서로 맞지 않으면 원래 값을 그대로 둔다.
export function refineSmall(quote,stored){
  if(!quote||!(quote.price<1)||!(stored>0))return quote
  const price=Math.round(stored*(1+quote.changePercent/100)*100000)/100000
  if(Math.abs(price-quote.price)>0.0051)return quote
  if(!(price>0))return quote
  const out={...quote,price,previousClose:stored,change:Math.round((price-stored)*100000)/100000}
  if(out.extended&&out.extended.changePercent!==null)out.extended={...out.extended,price:Math.round(stored*(1+out.extended.changePercent/100)*100000)/100000}
  return out
}
