import {cachedEconomy} from './economy-cache'
import {equitySymbol} from './equities-data.mjs'
import {parseIsharesHoldings,projectIshares} from './ishares-etf-data.mjs'
const UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'
const SCREENER='https://www.ishares.com/us/product-screener/product-screener-v3.1.jsn?dcrPath=/templatedata/config/product-screener-v3/data/en/us-ishares/ishares-product-screener-backend-config&siteEntryPassthrough=true'
async function products(){
 const data=await cachedEconomy('ishares_products_v1',24*3600000,async()=>{
  const res=await fetch(SCREENER,{cache:'no-store',headers:{'User-Agent':UA},signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw new Error(`iShares 목록 HTTP ${res.status}`)
  const all=await res.json(),map={}
  for(const v of Object.values(all))if(v?.localExchangeTicker&&v.productPageUrl?.startsWith('/us/products/'))map[v.localExchangeTicker]={productPageUrl:v.productPageUrl,fundName:v.fundName,fees:v.fees,netr:v.netr,totalNetAssets:v.totalNetAssets,navAmount:v.navAmount,navOneYearAnnualized:v.navOneYearAnnualized,inceptionDate:v.inceptionDate,aladdinAssetClass:v.aladdinAssetClass,aladdinCountry:v.aladdinCountry,investmentStyle:v.investmentStyle}
  return {series:[map]}
 })
 return data.series[0]
}
// Yahoo 에 펀드 자료가 없는 iShares ETF 를 운용사 공식 자료로 채운다. iShares 상품이 아니면 던진다.
export async function isharesEtfProfile(symbol,name=''){
 if(!equitySymbol(symbol))throw new Error('지원하지 않는 종목코드')
 const data=await cachedEconomy(`ishares_etf_v1_${symbol}`,12*3600000,async()=>{
  const meta=(await products())[symbol];if(!meta)throw new Error('iShares 상품이 아닙니다')
  const res=await fetch(`https://www.ishares.com${meta.productPageUrl}/latest-holdings.csv`,{cache:'no-store',headers:{'User-Agent':UA},signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw new Error(`iShares 보유 종목 HTTP ${res.status}`)
  return {series:[projectIshares(meta,parseIsharesHoldings(await res.text()),symbol)]}
 })
 return {...data.series[0],stale:Boolean(data.stale)}
}
