// ROIC.ai 공식 API(v3). 이용자 본인의 키로만 부르고, 키는 서버 밖으로 내보내지 않습니다.
// 문서: https://www.roic.ai/api/docs/earnings-calls (2026-12-23 확인)
import fs from 'node:fs'
import path from 'node:path'

// 시험에서는 바깥 주소 대신 이 컴퓨터의 가짜 서버만 부릅니다.
export const testUrl=(env=process.env)=>/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(env.TM26_CALL_TEST_URL||'')?env.TM26_CALL_TEST_URL:''
export const upstream=(host,env=process.env)=>testUrl(env)?`${testUrl(env)}/${host}`:`https://${host}`

/* ── 키 ── */
const KEY=/^[\x21-\x7e]{8,200}$/
const valid=value=>typeof value==='string'&&KEY.test(value.trim())?value.trim():null
const keyFile=root=>path.join(root,'data','roic.json')
export function currentKey(root,env=process.env){
  const fixed=valid(env.ROIC_API_KEY)
  if(fixed)return {key:fixed,source:'env'}
  try{
    const saved=valid(JSON.parse(fs.readFileSync(keyFile(root),'utf8')).key)
    if(saved)return {key:saved,source:'saved'}
  }catch{}
  return {key:null,source:null}
}
export function saveKey(root,value){
  const key=valid(value)
  if(!key)throw new Error('키 형식이 올바르지 않습니다. 앞뒤 빈칸 없이 그대로 붙여 넣으세요.')
  const file=keyFile(root),temp=`${file}.${process.pid}.tmp`
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(temp,JSON.stringify({key}),{mode:0o600})
  fs.renameSync(temp,file)
}
export const removeKey=root=>fs.rmSync(keyFile(root),{force:true})

/* ── 요청 ── */
export class RoicError extends Error{
  constructor(kind){super(`ROIC.ai 요청 실패 (${kind})`);this.kind=kind}
}
const KIND={400:'missing',401:'key',402:'plan',404:'missing',429:'limit'}
/** 무료 한도는 60초에 5회입니다. 13초 간격이면 어느 60초를 잘라도 5회를 넘지 않습니다. */
export function createRoicClient({getKey,fetcher=fetch,now=Date.now,env=process.env,gap=testUrl(env)?50:13_000}){
  let notBefore=0
  return {
    readyIn:()=>Math.max(0,notBefore-now()),
    async get(route,params={}){
      if(notBefore>now())throw new RoicError('limit')
      notBefore=now()+gap
      const query=new URLSearchParams(params).toString()
      let response,data
      try{
        response=await fetcher(`${upstream('api.roic.ai',env)}/v3.0.0/${route}${query?'?'+query:''}`,
          {headers:{Authorization:`Bearer ${getKey()}`,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30_000)})
        if(response.ok)data=await response.json()
      }catch{throw new RoicError('server')}
      if(response.status===429){
        const seconds=Number(response.headers.get('retry-after'))
        notBefore=now()+Math.min(3600,Math.max(60,seconds||60))*1000
      }
      if(!response.ok)throw new RoicError(KIND[response.status]||'server')
      return data
    },
  }
}

/* ── 응답 다듬기 ── */
export const US_CODE=/^[A-Z][A-Z0-9]{0,6}(?:[.\-][A-Z]{1,2})?$/
export const plainCode=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'')
export const searchTerm=code=>code.split(/[.\-]/)[0]
/** 종목코드가 정확히 같은 미국 상장 주식만 고릅니다. 비슷한 종목으로 대신하지 않습니다. */
export function pickTicker(payload,code){
  const rows=(Array.isArray(payload?.data)?payload.data:[]).filter(row=>/^[A-Z0-9_]+:\S{1,20}$/.test(row?.symbol||'')
    &&plainCode(row.symbol.split(':')[1])===plainCode(code)&&row.type!=='fund'&&row.status!=='delisted'
    &&(/^US/i.test(row.listing_country_code||'')||/^(NASDAQ|NYSE|AMEX|ARCA|BATS|CBOE)/.test(row.exchange||'')))
  const row=rows.find(item=>item.is_primary)||rows[0]
  return row?{symbol:row.symbol,name:String(row.name||code).slice(0,80)}:null
}
const DAY=/^\d{4}-\d{2}-\d{2}$/
/** 무료 요금제가 주는 최근 콜 2개. 원문 id는 목록에서 받은 값만 씁니다. */
export function recentCalls(payload,symbol){
  return (Array.isArray(payload?.data)?payload.data:[]).filter(row=>row?.symbol===symbol&&DAY.test(row.release_date||'')
      &&Number.isInteger(row.fiscal_year)&&[1,2,3,4].includes(row.fiscal_quarter))
    .map(row=>({year:row.fiscal_year,quarter:row.fiscal_quarter,date:row.release_date,
      id:(Array.isArray(row.transcripts)?row.transcripts:[]).find(item=>/^trraw_[\w-]{1,120}$/.test(item?.id||'')&&/^en/i.test(item.language||'en'))?.id||null}))
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,2)
}
export function transcriptText(payload,call){
  const text=payload?.text
  if(payload?.id!==call.id||payload.fiscal_year!==call.year||payload.fiscal_quarter!==call.quarter
    ||typeof text!=='string'||text.trim().length<500||text.length>500_000)throw new RoicError('missing')
  return text
}

/* ── 언제 확인할지 ── */
const HOUR=3_600_000,DAY_MS=24*HOUR
export const daysBetween=(a,b)=>(Date.parse(b)-Date.parse(a))/DAY_MS
// 발표일 미국 장 마감 뒤부터 간격을 늘려 여섯 번까지만 확인합니다.
const RETRY_HOURS=[0,6,18,42,90,186]
export const awaiting=state=>!!state.eventDate&&!(state.lastRelease&&daysBetween(state.lastRelease,state.eventDate)<=7)
/** 다음에 콜 목록을 확인할 시각(ms). 확인할 일이 없으면 null. */
export function nextCheck(state){
  if(state.retryAt)return state.retryAt
  if(!state.checkedAt)return 0
  if(!awaiting(state)||(state.tries||0)>=RETRY_HOURS.length)return null
  return Date.parse(state.eventDate+'T23:00:00Z')+RETRY_HOURS[state.tries||0]*HOUR
}
/** 새 발표일을 알게 됐을 때. 이미 받은 콜의 발표일이면 무시합니다. */
export function withEvent(state,date){
  if(!DAY.test(date||'')||date===state.eventDate||(state.lastRelease&&daysBetween(state.lastRelease,date)<20))return state
  return {...state,eventDate:date,tries:0}
}
export function afterCheck(state,calls,now){
  const lastRelease=calls.find(call=>call.id)?.date||state.lastRelease||null
  // 발표일이 지난 뒤의 확인만 횟수에 넣습니다. 미리 연 화면이 재시도 횟수를 쓰지 않게 합니다.
  const counted=awaiting(state)&&Date.parse(state.eventDate+'T23:00:00Z')<=now
  return {...state,checkedAt:now,lastRelease,tries:counted?(state.tries||0)+1:state.tries||0,errors:0,retryAt:null,note:calls.length?null:'empty'}
}
/** 통신 실패는 5분, 15분, 45분, 2시간 15분 뒤에 다시 하고 그다음에는 멈춥니다. */
export function afterFailure(state,kind,now){
  const errors=(state.errors||0)+1,stop=kind!=='server'||errors>4
  return {...state,errors,note:kind==='server'?'error':kind==='plan'?'plan':'unsupported',checkedAt:stop?now:state.checkedAt||null,
    retryAt:stop?null:now+5*60_000*3**(errors-1)}
}
/** 화면에서 종목을 열었을 때 다시 확인할지. 자주 열어도 요청이 늘지 않습니다. */
export function shouldRecheck(state,now){
  if(!state.checkedAt)return !state.retryAt
  const age=now-state.checkedAt
  if(state.note==='error')return age>6*HOUR
  if(state.note)return age>30*DAY_MS
  return age>7*DAY_MS&&(!state.lastRelease||now-Date.parse(state.lastRelease)>80*DAY_MS)
}
