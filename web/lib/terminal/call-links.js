// 미국 회사의 공식 자료 주소. SEC가 돌려준 값으로만 만들고 추측한 주소는 넣지 않습니다.
import {secCompanyUrl,secUserAgent} from '@/lib/sec'
import {plainCode,testUrl,upstream} from './roic.mjs'

const HOUR=3_600_000
let tickers=null
const companies=new Map()
async function sec(host,path){
  const response=await fetch(`${upstream(host)}/${path}`,{cache:'no-store',headers:{'user-agent':secUserAgent(),accept:'application/json'},signal:AbortSignal.timeout(20_000)})
  if(!response.ok)throw new Error(`SEC HTTP ${response.status}`)
  return response.json()
}
async function cikOf(code){
  if(!tickers||Date.now()-tickers.at>24*HOUR){
    const map=new Map()
    for(const row of Object.values(await sec('www.sec.gov','files/company_tickers.json'))){
      const key=plainCode(row?.ticker)
      if(key&&Number.isInteger(row.cik_str)&&!map.has(key))map.set(key,String(row.cik_str).padStart(10,'0'))
    }
    tickers={at:Date.now(),map}
  }
  return tickers.map.get(plainCode(code))||null
}
const homepage=value=>{
  try{
    const url=new URL(value)
    return url.protocol==='https:'&&!url.username&&url.hostname.includes('.')?url.href:null
  }catch{return null}
}
/** 회사 IR 홈페이지와 가장 최근 실적 발표 공시(8-K 2.02). SEC에 없는 항목은 null입니다. */
export async function companyFilings(code){
  const saved=companies.get(code)
  if(saved&&Date.now()-saved.at<6*HOUR)return saved.value
  const cik=await cikOf(code)
  let value=null
  if(cik){
    const data=await sec('data.sec.gov',`submissions/CIK${cik}.json`),recent=data?.filings?.recent
    const index=(recent?.form||[]).findIndex((form,i)=>/^8-K/.test(form)&&String(recent.items?.[i]||'').split(',').map(item=>item.trim()).includes('2.02'))
    const date=index<0?null:recent.filingDate?.[index],number=index<0?'':String(recent.accessionNumber?.[index]||'').replace(/-/g,'')
    value={cik,ir:homepage(data?.investorWebsite),
      release:/^\d{18}$/.test(number)&&/^\d{4}-\d{2}-\d{2}$/.test(date||'')?{date,url:`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${number}/`}:null}
  }
  companies.delete(code);companies.set(code,{at:Date.now(),value})
  while(companies.size>500)companies.delete(companies.keys().next().value)
  if(!testUrl())await new Promise(resolve=>setTimeout(resolve,150)) // SEC는 초당 10회까지 허용합니다
  return value
}
export async function officialLinks(code){
  const found=await companyFilings(code)
  if(!found)return []
  return [found.ir&&{label:'회사 IR 홈페이지',url:found.ir},
    found.release&&{label:`실적 발표 공시 (SEC, ${found.release.date})`,url:found.release.url},
    {label:'SEC 전체 공시',url:secCompanyUrl(found.cik)}].filter(Boolean)
}
