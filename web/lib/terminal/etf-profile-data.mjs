import {yahooSymbol} from './yahoo-equity-data.mjs'
const finite=v=>typeof v==='number'&&Number.isFinite(v)
const raw=v=>finite(v?.raw)?v.raw:finite(v)?v:null

// Yahoo 보유 종목 페이지에 이미 들어 있는 공개 JSON 만 읽는다(스크립트 실행·로그인 없음).
export function parseYahooEtf(html,symbol){
 if(typeof html!=='string'||html.length>3_000_000)throw new Error('Yahoo 응답 크기 확인 실패')
 const expected=yahooSymbol(symbol).toUpperCase()
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(!/application\/json/i.test(m[1])||!m[1].includes('data-sveltekit-fetched')||!m[1].includes('/quoteSummary/'))continue
  try{
   const env=JSON.parse(m[2]);if(env.status!==200||typeof env.body!=='string')continue
   const body=JSON.parse(env.body),r=body.quoteSummary?.result
   if(body.quoteSummary?.error||!Array.isArray(r)||r.length!==1)continue
   const d=r[0];if(String(d.price?.symbol).toUpperCase()!==expected)continue
   if(!d.fundProfile&&!d.topHoldings&&!d.assetProfile)continue
   return d
  }catch{/* 다른 종목·깨진 조각은 무시 */}
 }
 throw new Error('Yahoo ETF 자료의 식별 정보가 일치하지 않습니다.')
}

const WORD={semiconductor:'반도체',semiconductors:'반도체',technology:'기술주',tech:'기술주',bitcoin:'비트코인',ethereum:'이더리움',gold:'금',silver:'은',oil:'원유',energy:'에너지',biotech:'바이오',financial:'금융',financials:'금융',china:'중국',korea:'한국','south korea':'한국',japan:'일본',india:'인도',brazil:'브라질',mexico:'멕시코',treasury:'미국 국채',bond:'채권',gas:'천연가스','natural gas':'천연가스',vix:'VIX 변동성',regional:'지역은행'}
export function leverageInfo(name='',category=''){
 const n=String(name),c=String(category)
 const lev=/leverag|trading--/i.test(c)||/\b[1-5](?:\.\d+)?\s?x\b/i.test(n)||/ultra|bull\b|bear\b|inverse|\bshort\b/i.test(n)
 if(!lev)return null
 let mult=null
 const m=n.match(/\b(\d(?:\.\d+)?)\s?[xX]\b/)
 if(m)mult=Number(m[1])
 else if(/ultrapro/i.test(n))mult=3
 else if(/ultra/i.test(n))mult=2
 else if(/inverse|short|bear/i.test(n)||/inverse/i.test(c))mult=1
 if(!mult)return null
 const inverse=/inverse|\bshort\b|bear\b|ultrashort/i.test(n)||/inverse/i.test(c)
 const bull=/\bbull\b|\blong\b/i.test(n)
 const dir=inverse&&!bull?'inverse':'long'
 // 기초자산: 이름에서 운용사·배수·방향 단어를 빼고 남는 말
 let u=n.replace(/\b(direxion|daily|proshares|graniteshares|leverage shares|t-rex|tradr|defiance|volatility shares|ultrapro|ultrashort|ultra|bull|bear|long|short|inverse|etf|etn|fund|trust|target|index|shares|2x|3x|1x|1\.5x|\d(?:\.\d+)?\s?x)\b/gi,' ').replace(/[()·,]/g,' ').replace(/\s+/g,' ').trim()
 const key=u.toLowerCase()
 const ko=WORD[key]||u
 const label=`${mult}배 ${dir==='inverse'?'인버스':'레버리지'}`
 const sign=dir==='inverse'?'-':'+'
 const text=`${label} ETF. 기초자산·지수(${u||'미확인'}${ko!==u?` · ${ko}`:''})의 하루 수익률에 ${sign}${mult}배를 맞추도록 매일 재조정합니다.`+(dir==='inverse'?' 기초자산이 오르면 가격이 내리고, 내리면 오르도록 설계됐습니다.':'')+' 매일 재조정하므로 오래 들고 있으면 기초자산의 기간 수익률 배수와 달라지고(복리 효과), 변동성이 큰 장에서 손실이 커질 수 있습니다.'
 return {multiple:mult,direction:dir,label,underlying:u||null,text}
}

export function projectYahooEtf(d,symbol,name='',retrievedAt=new Date().toISOString()){
 const fp=d.fundProfile||{},th=d.topHoldings||{},sd=d.summaryDetail||{},ks=d.defaultKeyStatistics||{}
 const holdings=(th.holdings||[]).filter(h=>h&&h.symbol&&finite(raw(h.holdingPercent))).map(h=>({symbol:h.symbol,name:h.holdingName||h.symbol,weightPercent:raw(h.holdingPercent)*100}))
 const pos=v=>{const x=raw(v);return x===null?null:x*100}
 const exp=raw(fp.feesExpensesInvestment?.annualReportExpenseRatio)
 const category=fp.categoryName||ks.category||null
 return {symbol,retrievedAt,source:{name:'Yahoo Finance',url:`https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol(symbol))}/holdings/`},
  summary:d.assetProfile?.longBusinessSummary||null,issuer:fp.family||ks.fundFamily||null,category,legalType:fp.legalType||null,
  expenseRatioPercent:exp===null?null:exp*100,totalAssets:raw(sd.totalAssets)??raw(ks.totalAssets),nav:raw(sd.navPrice),
  return1yPercent:null,high52:raw(sd.fiftyTwoWeekHigh),low52:raw(sd.fiftyTwoWeekLow),
  holdings,positions:{cash:pos(th.cashPosition),stock:pos(th.stockPosition),bond:pos(th.bondPosition),other:pos(th.otherPosition)},
  leverage:leverageInfo(name,category)}
}
