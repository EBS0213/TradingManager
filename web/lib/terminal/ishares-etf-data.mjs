// iShares 공식 자료: 상품 목록(JSON)과 보유 종목(CSV)을 우리 ETF 화면 형식으로 바꾼다. 로그인·스크립트 실행 없음.
const finite=v=>typeof v==='number'&&Number.isFinite(v)
const num=s=>{const n=Number(String(s??'').replace(/,/g,''));return String(s??'').trim()===''||String(s).trim()==='-'||!Number.isFinite(n)?null:n}

function csvRows(text){
 const rows=[];let row=[],cell='',q=false
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c}
  else if(c==='"')q=true
  else if(c===','){row.push(cell);cell=''}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
  else cell+=c
 }
 if(cell!==''||row.length)row.push(cell),rows.push(row)
 return rows
}

export function parseIsharesHoldings(text,limit=10){
 if(typeof text!=='string'||text.length>5_000_000||/<html/i.test(text.slice(0,500)))throw new Error('iShares 보유 종목 자료 형식 오류')
 const rows=csvRows(text),head=rows.findIndex(r=>(r[0]==='Ticker'||r[0]==='Name')&&r.includes('Weight (%)'))
 if(head<0)throw new Error('iShares 보유 종목 표를 찾지 못했습니다')
 const col=name=>rows[head].indexOf(name),iT=col('Ticker'),iC=col('CUSIP'),iI=col('ISIN'),iN=col('Name'),iW=col('Weight (%)'),iA=col('Asset Class')
 const asOf=rows.find(r=>r[0]==='Fund Holdings as of')?.[1]||null
 const seen=new Set(),holdings=[]
 for(const r of rows.slice(head+1)){
  const w=num(r[iW]);if(!finite(w)||w<=0)continue
  const ok=v=>{v=(v||'').trim();return v&&v!=='-'?v:''}
  const name=(r[iN]||'').trim(),key=ok(iT>=0&&r[iT])||ok(iC>=0&&r[iC])||ok(iI>=0&&r[iI])||name;if(!key||seen.has(key))continue
  seen.add(key);holdings.push({symbol:key,name:name||key,weightPercent:w,assetClass:r[iA]||null})
 }
 holdings.sort((a,b)=>b.weightPercent-a.weightPercent)
 return {asOf,holdings:holdings.slice(0,limit).map(({assetClass,...h})=>h),count:holdings.length}
}

const date8=v=>{const s=String(v??'');return /^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`:null}
export function projectIshares(meta,parsed,symbol,retrievedAt=new Date().toISOString()){
 const r=x=>finite(x?.r)?x.r:null
 const style=(Array.isArray(meta.investmentStyle)?meta.investmentStyle.join('·'):String(meta.investmentStyle??'')).replace(/[\[\]]/g,'').trim()
 const parts=[meta.aladdinAssetClass&&`자산군 ${meta.aladdinAssetClass}`,meta.aladdinCountry&&`대상 국가 ${meta.aladdinCountry}`,style&&`운용 방식 ${style}`,date8(meta.inceptionDate?.r)&&`설정일 ${date8(meta.inceptionDate.r)}`].filter(Boolean)
 return {symbol,retrievedAt,source:{name:'iShares (BlackRock)',url:`https://www.ishares.com${meta.productPageUrl}`},
  summary:parts.length?parts.join(' · '):null,issuer:'iShares',category:meta.aladdinAssetClass||null,legalType:null,
  expenseRatioPercent:r(meta.netr)??r(meta.fees),totalAssets:r(meta.totalNetAssets),nav:r(meta.navAmount),
  return1yPercent:r(meta.navOneYearAnnualized),high52:null,low52:null,holdingsAsOf:parsed.asOf,
  holdings:parsed.holdings,positions:null}
}

// ---- 다른 운용사(SPDR·VanEck 표, Vanguard JSON)를 같은 모양으로 ----
const SPDR_CLEAN=s=>String(s??'').trim()
export function parseSheetHoldings(rows,limit=10){
 const isW=c=>/^(Weight|% of Net Assets)/i.test(c),isN=c=>/^(Name|Holding Name)$/i.test(c)
 const head=rows.findIndex(r=>r.some(isN)&&r.some(isW))
 if(head<0)throw new Error('보유 종목 표를 찾지 못했습니다')
 const h=rows[head],iW=h.findIndex(isW),iN=h.findIndex(isN),iT=h.findIndex(c=>/^(Ticker|Symbol)/i.test(c)),iI=h.findIndex(c=>/^(Identifier|CUSIP|ISIN)/i.test(c))
 const asOfRaw=rows.slice(0,head).flat().map(c=>/^As of /i.test(c)?c:(c.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/)?.[1]?'As of '+c.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/)[1]:null)).find(Boolean)||null
 const seen=new Set(),out=[]
 for(const r of rows.slice(head+1)){
  const w=num(String(r[iW]??'').replace('%',''));if(!finite(w)||w<=0)continue
  const name=SPDR_CLEAN(r[iN]),pick=i=>{const v=i>=0?SPDR_CLEAN(r[i]):'';return v&&v!=='-'?v:''}
  const key=pick(iT)||pick(iI)||name;if(!key||seen.has(key))continue
  seen.add(key);out.push({symbol:key,name:name||key,weightPercent:w})
 }
 out.sort((a,b)=>b.weightPercent-a.weightPercent)
 // 비중이 0~1 비율로 적힌 표는 없다(두 운용사 모두 % 단위). 합이 1 이하이면 오류로 본다.
 if(out.length&&out.reduce((s,x)=>s+x.weightPercent,0)<=1.5&&out.length>5)throw new Error('비중 단위 확인 실패')
 return {asOf:asOfRaw?asOfRaw.replace(/^As of /i,''):null,holdings:out.slice(0,limit),count:out.length}
}
export function parseVanguardHoldings(json,limit=10){
 const list=json?.fund?.entity;if(!Array.isArray(list)||!list.length)throw new Error('Vanguard 보유 종목 없음')
 const rows=list.map(x=>({symbol:(x.ticker||x.cusip||x.isin||x.shortName||'').trim(),name:(x.longName||x.shortName||'').trim(),weightPercent:Number(x.percentWeight)})).filter(x=>x.symbol&&finite(x.weightPercent)&&x.weightPercent>0)
 rows.sort((a,b)=>b.weightPercent-a.weightPercent)
 const seen=new Set(),holdings=rows.filter(x=>!seen.has(x.symbol)&&seen.add(x.symbol)).slice(0,limit)
 return {asOf:String(json.asOfDate||'').slice(0,10)||null,holdings,count:Number(json.size)||rows.length}
}
export function projectBasic(parsed,symbol,issuer,sourceName,url,retrievedAt=new Date().toISOString()){
 return {symbol,retrievedAt,source:{name:sourceName,url},summary:null,issuer,category:null,legalType:null,expenseRatioPercent:null,totalAssets:null,nav:null,return1yPercent:null,high52:null,low52:null,holdingsAsOf:parsed.asOf,holdings:parsed.holdings,positions:null}
}
