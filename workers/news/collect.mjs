// Public RSS collection only. No model calls or outbound notifications.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createRequire} from 'node:module'
import {annotateNews,COMPANY_NAMES} from '../../web/lib/terminal/news-sectors.mjs'

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const require=createRequire(path.join(ROOT,'web/package.json'))
const {default:pg}=await import(require.resolve('pg'))
export const DATA=path.join(ROOT,'data/industry-news')
const domestic='(site:yna.co.kr OR site:newsis.com OR site:mk.co.kr OR site:hankyung.com OR site:etnews.com OR site:edaily.co.kr OR site:news1.kr OR site:etoday.co.kr OR site:biz.chosun.com OR site:news.skhynix.co.kr OR site:newsroom.hyundai.com)'
const foreign='(site:reuters.com OR site:bloomberg.com OR site:cnbc.com OR site:ft.com OR site:wsj.com OR site:apnews.com)'
export const PROFILES=[
  {id:'semiconductor',label:'반도체',ko:'(반도체 OR HBM OR 파운드리 OR 메모리)',en:'(semiconductor OR chips OR HBM OR foundry OR Nvidia OR TSMC)',
    leadersKo:'(최태원 OR 곽노정 OR 전영현 OR "젠슨 황" OR "리사 수")',leadersEn:'("Jensen Huang" OR "Lisa Su" OR "C.C. Wei" OR "Sanjay Mehrotra" OR "Chey Tae-won" OR "Samsung CEO" OR "Nvidia CEO" OR "AMD CEO" OR "TSMC CEO")'},
  {id:'automotive',label:'자동차',ko:'(자동차 OR 현대차 OR 기아 OR 테슬라 OR 전기차)',en:'(automotive OR automaker OR Tesla OR Toyota OR Hyundai OR Volkswagen)',
    leadersKo:'(정의선 OR "호세 무뇨스" OR 송호성 OR "일론 머스크")',leadersEn:'("Elon Musk" OR "Mary Barra" OR "Jim Farley" OR "Koji Sato" OR "Akio Toyoda" OR "Jose Munoz" OR "Hyundai CEO")'},
  {id:'refining',label:'정유/화학',ko:'(정유 OR 석유화학 OR 화학 OR 원유 OR 정제마진 OR 나프타)',en:'("crude oil" OR refinery OR petrochemical OR chemicals OR OPEC OR Exxon OR Chevron OR Aramco OR "Shell energy")',
    leadersKo:'(최재원 OR 허세홍 OR "아민 나세르" OR "대런 우즈" OR "마이크 워스" OR "에쓰오일 CEO")',leadersEn:'("Darren Woods" OR "Mike Wirth" OR "Wael Sawan" OR "Amin Nasser" OR "Aramco CEO" OR "Shell CEO" OR "Exxon CEO" OR "Chevron CEO" OR "BP CEO" OR "TotalEnergies CEO")'},
  {id:'renewable',label:'신재생',ko:'(신재생 OR 재생에너지 OR 원전 OR 태양광 OR 풍력 OR 수소 OR 에너지저장)',en:'("renewable energy" OR solar OR "wind power" OR nuclear OR hydrogen OR "clean energy" OR "battery storage")',
    leadersKo:'(김동철 OR 정연인 OR 류두형 OR "한전 사장")',leadersEn:'("Mads Nipper" OR "John Ketchum" OR "Mark Widmar" OR "NextEra CEO" OR "Orsted CEO")'},
  {id:'telecom',label:'통신',ko:'(통신 OR 이동통신 OR SK텔레콤 OR KT OR LG유플러스 OR 5G OR 요금제)',en:'(telecom OR "wireless carrier" OR 5G OR Verizon OR "AT&T" OR T-Mobile OR Vodafone)',
    leadersKo:'(유영상 OR 김영섭 OR 홍범식 OR "통신사 CEO")',leadersEn:'("Hans Vestberg" OR "John Stankey" OR "Srini Gopalan" OR "Verizon CEO" OR "AT&T CEO" OR "T-Mobile CEO")'},
  {id:'space',label:'우주',ko:'(우주 OR 위성 OR 발사체 OR 누리호 OR 스페이스X OR 한화에어로스페이스)',en:'(SpaceX OR satellite OR rocket OR Starlink OR NASA OR "Blue Origin" OR "Rocket Lab")',
    leadersKo:'(김승연 OR 김동관 OR 강구영 OR "그윈 숏웰")',leadersEn:'("Gwynne Shotwell" OR "Jeff Bezos" OR "Peter Beck" OR "SpaceX president" OR "Blue Origin CEO")'},
  {id:'finance',label:'금융시장',ko:'(금융시장 OR 증시 OR 코스피 OR 금리 OR 환율 OR 국채 OR 연준)',en:'(markets OR stocks OR "Federal Reserve" OR Treasury OR yields OR "interest rates" OR Nasdaq)',
    leadersKo:'(이창용 OR "제롬 파월" OR "제이미 다이먼" OR "래리 핑크")',leadersEn:'("Jerome Powell" OR "Jamie Dimon" OR "Larry Fink" OR "Fed chair" OR "ECB president")'},
]
const spokenKo='(인터뷰 OR 강연 OR 특강 OR 대담 OR 발언 OR 전망 OR 밝혀 OR 강조)'
const spokenEn='(interview OR keynote OR speech OR says OR tells OR outlook OR warns)'
const BASE_FEEDS=PROFILES.flatMap(profile=>['KR','GLOBAL'].flatMap(market=>['news','leadership'].map(kind=>{
  const ko=market==='KR'
  const query=(kind==='leadership'?(ko?profile.leadersKo+' '+spokenKo:profile.leadersEn+' '+spokenEn):(ko?profile.ko:profile.en))+' '+(ko?domestic:foreign)+' when:7d'
  const params=new URLSearchParams({q:query,hl:ko?'ko':'en-US',gl:ko?'KR':'US',ceid:ko?'KR:ko':'US:en'})
  return {id:`industry:search:${profile.id}:${market}:${kind}`,name:`${profile.label} ${ko?'국내':'외신'}${kind==='leadership'?' 기업인 발언':''}`,url:'https://news.google.com/rss/search?'+params,market,language:ko?'ko':'en',category:'industry',sector:profile.id,kind}
})))
// 2026-12-22 준성님: 산업별 '정책 뉴스'와 '대표 기업 소식'을 한국·일본·중국·미국·유럽 중심으로 모은다.
// 일본·중국·미국·유럽은 영어 외신판으로 찾고(제목은 화면의 '한/영' 버튼으로 번역), 한국은 국내 매체에서 한국어로 찾는다.
// 정책 기사는 제목에 그 나라(기관·지명)가 나와야 그 나라 정책으로 친다. 같은 기사가 여러 나라 검색에 걸리는 것을 막는다.
export const COUNTRY_TERMS={
  KR:/한국|국내|정부|산업부|산업통상|금융위|한은|국회|대통령|서울/,
  JP:/\b(?:Japan(?:ese)?|Tokyo|METI|Nikkei|Kishida|Ishiba|Takaichi|BOJ)\b/i,
  CN:/\b(?:China|Chinese|Beijing|Xi|PBOC|MIIT|Shanghai|Shenzhen|Hong Kong)\b/i,
  US:/\b(?:US|U\.S\.|American|Washington|Trump|Congress|Senate|White House|Commerce Department|Fed|Federal Reserve|Treasury|Pentagon|FCC|SEC)\b/,
  EU:/\b(?:EU|Europe(?:an)?|Brussels|Germany|German|France|French|Britain|UK|ECB|Berlin|Paris)\b/,
}
export const COUNTRIES=[
  {id:'KR',label:'한국',policy:'(정부 OR 정책 OR 규제 OR 지원 OR 관세 OR 산업부)',ko:true},
  {id:'JP',label:'일본',policy:'(Japan OR METI OR Tokyo OR "Japanese government") (policy OR subsidy OR regulation OR tariff OR "export controls" OR law OR ban OR incentive OR government OR rules)',region:['JP','JP:en']},
  {id:'CN',label:'중국',policy:'(China OR Beijing OR "Chinese government" OR MIIT) (policy OR subsidy OR regulation OR tariff OR "export controls" OR law OR ban OR incentive OR government OR rules)',region:['CN','US:en']},
  {id:'US',label:'미국',policy:'(US OR Washington OR Congress OR "White House" OR Commerce) (policy OR subsidy OR regulation OR tariff OR "export controls" OR law OR ban OR incentive OR government OR rules)',region:['US','US:en']},
  {id:'EU',label:'유럽',policy:'(EU OR "European Commission" OR Brussels OR "European Parliament") (policy OR regulation OR subsidy OR tariff)',region:['GB','GB:en']},
]
const orQuery=names=>'('+names.map(n=>/[\s']/.test(n)?`"${n.replace(/"/g,'')}"`:n).join(' OR ')+')'
const COMPANIES=Object.fromEntries(Object.entries(COMPANY_NAMES).map(([sector,byCountry])=>[sector,Object.fromEntries(Object.entries(byCountry).map(([country,names])=>[country,orQuery(names)]))]))
const foreignWide='(site:reuters.com OR site:bloomberg.com OR site:cnbc.com OR site:ft.com OR site:wsj.com OR site:apnews.com OR site:nikkei.com OR site:scmp.com OR site:japantimes.co.jp OR site:politico.eu OR site:euronews.com)'
export const COUNTRY_FEEDS=PROFILES.flatMap(profile=>COUNTRIES.flatMap(country=>['policy','company'].map(topic=>{
  const ko=!!country.ko
  const sector=ko?profile.ko:profile.en
  const query=(topic==='policy'?sector+' '+country.policy:COMPANIES[profile.id][country.id])+' '+(ko?domestic:foreignWide)+' when:7d'
  const [gl,ceid]=ko?['KR','KR:ko']:country.region
  const params=new URLSearchParams({q:query,hl:ko?'ko':'en-US',gl,ceid:ko?'KR:ko':ceid})
  return {id:`industry:search:${profile.id}:${country.id}:${topic}`,name:`${profile.label} ${country.label} ${topic==='policy'?'정책':'대표 기업'}`,url:'https://news.google.com/rss/search?'+params,market:ko?'KR':'GLOBAL',language:ko?'ko':'en',category:'industry',sector:profile.id,kind:'news',topic,country:country.id}
})))
export const SEARCH_FEEDS=[...BASE_FEEDS,...COUNTRY_FEEDS]
const clean=value=>String(value||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim()
const tag=(block,name)=>clean(block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,'i'))?.[1])
const safeUrl=value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}}
export function parseFeed(xml,feed,now=Date.now()){
  return String(xml).split(/<item(?:\s[^>]*)?>/i).slice(1,101).flatMap(block=>{
    const source=tag(block,'source'),rawTitle=tag(block,'title'),suffix=' - '+source
    const title=rawTitle.endsWith(suffix)?rawTitle.slice(0,-suffix.length):rawTitle
    const url=safeUrl(tag(block,'link')),ms=Date.parse(tag(block,'pubDate'))
    if(!source||!title||!url||!Number.isFinite(ms)||ms>now+300000||now-ms>7*86400000)return []
    const row=annotateNews({title:title.slice(0,500),url,source,publishedAt:new Date(ms).toISOString(),summary:'',market:feed.market,language:feed.language,category:'industry',bucket:feed.id,searchUrl:feed.url,...(feed.topic?{topic:feed.topic,country:feed.country,feedSector:feed.sector}:{}),sourceUrl:safeUrl(block.match(/<source[^>]+url=["']([^"']+)/i)?.[1]),status:'delayed'})
    if(!row.sectors.includes(feed.sector)||feed.kind==='leadership'&&row.kind!=='leadership')return []
    if(feed.topic==='policy'&&!COUNTRY_TERMS[feed.country].test(title))return []
    return [row]
  })
}
async function readFeed(feed){
  const r=await fetch(feed.url,{signal:AbortSignal.timeout(15000),headers:{'User-Agent':'Mozilla/5.0',Accept:'application/rss+xml,application/xml'}})
  if(!r.ok)throw new Error(`HTTP ${r.status}`)
  const xml=await r.text();if(xml.length>2000000)throw new Error('RSS size limit')
  return parseFeed(xml,feed)
}
const allowedKR=['yna.co.kr','newsis.com','mk.co.kr','hankyung.com','etnews.com','edaily.co.kr','news1.kr','etoday.co.kr','chosun.com','skhynix.co.kr','hyundai.com']
const allowedGlobal=['reuters.com','bloomberg.com','cnbc.com','ft.com','wsj.com','apnews.com','nikkei.com','scmp.com','japantimes.co.jp','politico.eu','euronews.com']
export function trustedRow(row){
  if(!row.bucket?.startsWith('industry:search:'))return true
  try{const host=new URL(row.sourceUrl).hostname;return (row.market==='KR'?allowedKR:allowedGlobal).some(domain=>host===domain||host.endsWith('.'+domain))}catch{return false}
}
export function mergeRows(previous,incoming,now=Date.now()){
  const rows=new Map(previous.filter(row=>trustedRow(row)&&Date.parse(row.publishedAt)>now-7*86400000).map(row=>annotateNews(row)).filter(row=>row.sectors.length).map(row=>[row.googleUrl||row.url,row]))
  for(const row of incoming.filter(trustedRow)){const key=row.googleUrl||row.url,old=rows.get(key);rows.set(key,{...old,...row,
    ...(old?.googleUrl===row.url?{url:old.url,googleUrl:old.googleUrl}:{}),
    summary:row.summary||old?.summary||'',firstSeenAt:old?.firstSeenAt||new Date(now).toISOString(),lastSeenAt:new Date(now).toISOString()})}
  const seen=new Set()
  return [...rows.values()].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(row=>{const key=row.source+':'+row.title.toLowerCase().replace(/[\p{P}\p{Z}\p{S}]+/gu,'');if(seen.has(key))return false;seen.add(key);return true}).slice(0,3600)
}
export async function collect(){
  await fs.mkdir(DATA,{recursive:true,mode:0o700})
  const lock=path.join(DATA,'collect.lock');let handle
  try{handle=await fs.open(lock,'wx',0o600)}catch(error){if(error.code==='EEXIST'){
    const stat=await fs.stat(lock);if(Date.now()-stat.mtimeMs>15*60000){await fs.unlink(lock);return collect()}
    return {status:'already_running'}
  }throw error}
  let client
  try{
    let previous=[];try{previous=JSON.parse(await fs.readFile(path.join(DATA,'snapshot.json'),'utf8')).items||[]}catch{}
    const results=[],errors=[];let cursor=0
    await Promise.all(Array.from({length:4},async()=>{while(cursor<SEARCH_FEEDS.length){const feed=SEARCH_FEEDS[cursor++];try{results.push({feed,items:await readFeed(feed)})}catch(error){errors.push(`${feed.name}: ${error.message}`);results.push({feed,items:[]})}}}))
    // Reuse the terminal's direct publisher feeds as newsbook/chat materials too.
    let terminal=[]
    const localBase=new URL(process.env.TM26_URL||'http://127.0.0.1:8766')
    if(localBase.protocol!=='http:'||localBase.hostname!=='127.0.0.1'||!localBase.port||localBase.username||localBase.password||localBase.pathname!=='/'||localBase.search||localBase.hash)throw new Error('Local terminal URL is required')
    const terminalUrl=new URL('/api/terminal/news',localBase).href
    try{const response=await fetch(terminalUrl,{signal:AbortSignal.timeout(40000)});if(response.ok)terminal=(await response.json()).items.filter(item=>item.sectors?.length).map(item=>({...item,bucket:'industry:terminal'}))}catch(error){errors.push('터미널 직접 RSS: '+error.message)}
    let supplements=[];try{supplements=JSON.parse(await fs.readFile(path.join(DATA,'supplemental.json'),'utf8')).filter(row=>Date.parse(row.publishedAt)>Date.now()-7*86400000).map(annotateNews)}catch(error){if(error.code!=='ENOENT')errors.push('확인 자료 읽기 실패: '+error.message)}
    let items=mergeRows(previous,[...terminal,...results.flatMap(result=>result.items),...supplements])
    const {enrichLeadership}=await import('./enrich.mjs')
    items=await enrichLeadership(items)
    const sources=SEARCH_FEEDS.map(feed=>({...feed,status:results.find(result=>result.feed.id===feed.id)?.items.length?'available':'unavailable',count:results.find(result=>result.feed.id===feed.id)?.items.length||0}))
    sources.push({id:'industry:verified',name:'확인한 기업인 발언',url:'https://www.news1.kr/industry/general-industry/6344815',category:'industry'})
    sources.push({id:'industry:terminal',name:'터미널 산업 RSS',url:terminalUrl,category:'industry'})
    const snapshot={updatedAt:new Date().toISOString(),items,sources,errors}
    const connectionString=process.env.DATABASE_URL
    if(!connectionString||!['127.0.0.1','localhost','[::1]'].includes(new URL(connectionString).hostname))throw new Error('Local PostgreSQL is required')
    client=new pg.Client({connectionString});await client.connect()
    await client.query("INSERT INTO screener_settings(key,value,updated_at) VALUES('industry_news',$1::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()",[JSON.stringify(snapshot)])
    const temp=path.join(DATA,'snapshot.tmp');await fs.writeFile(temp,JSON.stringify(snapshot,null,2),{mode:0o600});await fs.rename(temp,path.join(DATA,'snapshot.json'))
    // Idempotent, separate source archive: never pretend these were channel sends.
    const archive=path.join(DATA,'archive.jsonl');let old=[];try{old=(await fs.readFile(archive,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line))}catch(error){if(error.code!=='ENOENT')throw error}
    const known=new Map(old.filter(trustedRow).map(row=>annotateNews(row)).filter(row=>row.sectors.length).map(row=>[row.googleUrl||row.url,row]));for(const row of items){const key=row.googleUrl||row.url;known.set(key,{...known.get(key),...row})}
    const retained=[...known.values()].filter(row=>Date.parse(row.firstSeenAt)>Date.now()-45*86400000)
    const archiveTemp=path.join(DATA,'archive.tmp');await fs.writeFile(archiveTemp,retained.map(row=>JSON.stringify(row)).join('\n')+'\n',{mode:0o600});await fs.rename(archiveTemp,archive)
    let knowledge=null
    try{const result=await promisify(execFile)(path.join(ROOT,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'),[path.join(ROOT,'workers/chat/investment.py'),'--collect-news'],{timeout:60000});knowledge=JSON.parse(result.stdout)}catch(error){errors.push('Gemma 뉴스 지식 동기화: '+error.message.slice(0,200))}
    const counts=Object.fromEntries(PROFILES.map(profile=>[profile.id,{KR:items.filter(row=>row.market==='KR'&&row.sectors.includes(profile.id)).length,GLOBAL:items.filter(row=>row.market==='GLOBAL'&&row.sectors.includes(profile.id)).length,leadership:items.filter(row=>row.kind==='leadership'&&row.sectors.includes(profile.id)).length}]))
    return {updatedAt:snapshot.updatedAt,articles:items.length,counts,knowledge,errors}
  }finally{await client?.end();await handle.close();await fs.unlink(lock)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(await collect(),null,2))}catch(error){console.error(error.code||error.name,error.message);process.exitCode=1}
}
