// 컨퍼런스콜 공식 수집: 이용자 본인의 ROIC.ai 키로 받아 이 컴퓨터의 DB에만 저장하고, 로컬 모델로 번역·요약합니다.
// 받은 원문은 다시 배포할 수 없으므로 내보내기, 공개 목록, 텔레그램 알림에는 넣지 않습니다.
import {createHash} from 'node:crypto'
import path from 'node:path'
import {ensureTables} from '@/lib/auth'
import {getSql} from '@/lib/db'
import {currentModel,hasModel,installedModels} from '@/lib/local-ai.mjs'
import {once} from '@/lib/once'
import {ensurePortfolio} from '@/lib/portfolio-store'
import {ensureCallArchive} from './call-archive'
import {ModelOffline,sections,splitParagraphs,summarizeSection,TOPICS,translateParagraph} from './call-gemma.mjs'
import {companyFilings} from './call-links'
import {earningsSchedule} from './earnings-schedule'
import {afterCheck,afterFailure,awaiting,createRoicClient,currentKey,daysBetween,nextCheck,pickTicker,plainCode,recentCalls,RoicError,
  searchTerm,shouldRecheck,testUrl,transcriptText,US_CODE,withEvent} from './roic.mjs'

const ROOT=path.resolve(process.cwd(),'..')
const MINUTE=60_000,HOUR=60*MINUTE,DAY=24*HOUR
export const officialEnabled=()=>process.env.TM26_LOCAL_ONLY==='1'
const today=()=>new Date().toISOString().slice(0,10)
const label=call=>`${call.year} 회계연도 ${call.quarter}분기`

/* ── 저장 ── */
// 화면은 tm_call_official_visible만 읽습니다. 기존 수집 자료가 있는 분기는 여기서 빠지므로 기존 자료가 항상 우선합니다.
export const ensureOfficialCalls=once('official-calls',async sql=>{
  await ensureCallArchive(sql)
  await sql`CREATE TABLE IF NOT EXISTS tm_call_target (
    code TEXT PRIMARY KEY, state JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`
  await sql`CREATE TABLE IF NOT EXISTS tm_call_official (
    code TEXT NOT NULL, year INTEGER NOT NULL, quarter INTEGER NOT NULL, label TEXT NOT NULL, call_date TEXT NOT NULL,
    item JSONB NOT NULL, paragraphs JSONB NOT NULL, work JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(code,year,quarter))`
  await sql`CREATE OR REPLACE VIEW tm_call_official_visible AS
    SELECT code,year,quarter,label,call_date,item,paragraphs,work,updated_at FROM tm_call_official o
    WHERE NOT EXISTS (SELECT 1 FROM conference_call_archive a
      WHERE a.code=o.code AND a.payload->'pipeline'->>'id'='foolcalls-codex-v1' AND (
        (a.quarter ~ ('(^|[^0-9])'||o.year||'([^0-9]|$)') AND a.quarter ~* ('(^|[^0-9])'||o.quarter||'\\s*분기|Q'||o.quarter||'([^0-9]|$)'))
        OR CASE WHEN a.call_date ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN abs(a.call_date::date-o.call_date::date)<=5 ELSE false END))`
})
const readState=async(sql,code)=>(await sql`SELECT state FROM tm_call_target WHERE code=${code}`)[0]?.state||null
const saveState=(sql,code,state)=>sql`INSERT INTO tm_call_target(code,state) VALUES(${code},${JSON.stringify(state)}::jsonb)
  ON CONFLICT(code) DO UPDATE SET state=EXCLUDED.state,updated_at=now()`
// 화면이 여는 시각은 수집과 겹칠 수 있어 그 값만 따로 더합니다.
const touch=(sql,code)=>sql`INSERT INTO tm_call_target(code,state) VALUES(${code},${JSON.stringify({openedAt:Date.now()})}::jsonb)
  ON CONFLICT(code) DO UPDATE SET state=tm_call_target.state||EXCLUDED.state,updated_at=now()`

async function savedOrArchived(sql,code,call){
  const rows=await sql`SELECT 1 FROM tm_call_official WHERE code=${code} AND year=${call.year} AND quarter=${call.quarter}
    UNION ALL SELECT 1 FROM conference_call_archive WHERE code=${code} AND payload->'pipeline'->>'id'='foolcalls-codex-v1'
      AND CASE WHEN call_date ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN abs(call_date::date-${call.date}::date)<=5 ELSE false END LIMIT 1`
  return rows.length>0
}
async function saveCall(sql,code,name,call,text){
  const paragraphs=splitParagraphs(text)
  const item={code,name,market:'해외',quarter:label(call),date:call.date,sector:'',headline:'',summary:'',call:'',industry:'',outlook:'',
    numbers:[],sources:[],madeAt:new Date().toISOString(),official:{source:'ROIC.ai',sha256:createHash('sha256').update(text).digest('hex'),
      models:[],stage:'original',done:0,total:paragraphs.length}}
  await sql`INSERT INTO tm_call_official(code,year,quarter,label,call_date,item,paragraphs,work)
    VALUES(${code},${call.year},${call.quarter},${label(call)},${call.date},${JSON.stringify(item)}::jsonb,${JSON.stringify(paragraphs)}::jsonb,${JSON.stringify({points:[],read:0,korean:[]})}::jsonb)
    ON CONFLICT DO NOTHING`
}

/* ── 수집 대상 ── */
const usCode=value=>{const code=String(value||'').trim().toUpperCase();return US_CODE.test(code)?code:null}
async function wantedCodes(sql){
  await ensureTables(sql);await ensurePortfolio(sql)
  const rows=await sql`SELECT item->>'코드' AS code FROM screener_user_data
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(data->'watchlist')='array' THEN data->'watchlist' ELSE '[]'::jsonb END) item
    UNION SELECT payload->>'symbol' FROM tm_portfolio_lot WHERE NOT deleted`
  return new Set(rows.map(row=>usCode(row.code)).filter(Boolean))
}
/** 관심·보유 종목을 대상에 맞추고, 실적 일정과 SEC 공시에서 발표일을 찾습니다. */
async function plan(sql){
  const wanted=await wantedCodes(sql),now=Date.now()
  for(const code of wanted)await sql`INSERT INTO tm_call_target(code) VALUES(${code}) ON CONFLICT DO NOTHING`
  const rows=await sql`SELECT code,state FROM tm_call_target ORDER BY code`
  if(!rows.length)return
  const schedule=await earningsSchedule().catch(()=>null)
  const dates=new Map((schedule?.days||[]).flatMap(day=>day.items.map(item=>[plainCode(item.symbol),day.date])))
  for(const {code,state} of rows){
    // 직접 연 종목은 한 분기 남짓(120일) 동안 대상으로 둡니다.
    let next={...state,active:wanted.has(code)||now-(state.openedAt||0)<120*DAY}
    if(next.active&&next.checkedAt){
      next=withEvent(next,dates.get(plainCode(code)))
      if(!awaiting(next)&&next.lastRelease&&daysBetween(next.lastRelease,today())>75&&now-(next.filingAt||0)>DAY){
        next.filingAt=now
        const filing=await companyFilings(code).catch(()=>null)
        next=withEvent(next,filing?.release?.date)
      }
    }
    // 바뀐 값만 씁니다. 그사이 화면이 고친 값을 옛 값으로 되돌리지 않습니다.
    const changed=Object.fromEntries(Object.entries(next).filter(([key,value])=>value!==state[key]))
    if(Object.keys(changed).length){
      await sql`UPDATE tm_call_target SET state=state||${JSON.stringify(changed)}::jsonb,updated_at=now() WHERE code=${code}`
    }
  }
}

/* ── 실행기: 서버마다 하나 ── */
const KEY=Symbol.for('tm26.officialCalls')
function createLoop(step,firstDelay){
  let timer=null,running=false,again=false
  const schedule=delay=>{clearTimeout(timer);timer=setTimeout(run,Math.max(10,delay));timer.unref?.()}
  async function run(){
    if(running){again=true;return}
    running=true;let wait=10*MINUTE
    try{wait=await step()}catch(error){console.error('[calls]',error?.message)}
    running=false
    schedule(again?0:Math.min(wait,HOUR));again=false
  }
  return {start:()=>schedule(firstDelay),kick:()=>{void run()}}
}
function engine(){
  if(globalThis[KEY])return globalThis[KEY]
  const state={key:null,keyState:'none',plannedAt:0,offline:0}
  const client=createRoicClient({getKey:()=>state.key})
  return globalThis[KEY]={state,client,collector:createLoop(()=>collect(state,client),MINUTE),writer:createLoop(()=>write(state),MINUTE)}
}
export function startOfficialCalls(){
  if(!officialEnabled())return
  const {collector,writer}=engine()
  collector.start();writer.start()
}
function syncKey(state){
  const {key,source}=currentKey(ROOT)
  if(key!==state.key){state.key=key;state.keyState=key?'unchecked':'none';state.plannedAt=0}
  return source
}
const dueAt=state=>state.pending?.length&&!state.retryAt?0:nextCheck(state)

/** 요청 한 건만 처리하고 다음 실행까지 기다릴 시간을 돌려줍니다. */
async function collect(state,client){
  syncKey(state)
  if(!state.key||state.keyState==='invalid')return HOUR
  if(client.readyIn())return client.readyIn()
  if(state.keyState==='unchecked'){
    try{await client.get('tickers/NASDAQ:AAPL')}
    catch(error){if(error.kind==='key'){state.keyState='invalid';return HOUR}if(error.kind==='server')return 5*MINUTE;if(error.kind==='limit')return client.readyIn()}
    state.keyState='ok';return client.readyIn()
  }
  const sql=await getSql();await ensureOfficialCalls(sql)
  if(Date.now()-state.plannedAt>6*HOUR){await plan(sql);state.plannedAt=Date.now()}
  const rows=(await sql`SELECT code,state FROM tm_call_target WHERE (state->>'active')::boolean IS TRUE`)
    .map(row=>({...row,due:dueAt(row.state)})).filter(row=>row.due!==null)
    // 직접 연 종목을 먼저, 그다음 오래 기다린 순서로 처리합니다.
    .sort((a,b)=>a.due-b.due||(b.state.openedAt||0)-(a.state.openedAt||0))
  const planIn=state.plannedAt+6*HOUR-Date.now(),row=rows[0]
  if(!row)return planIn
  if(row.due>Date.now())return Math.min(planIn,row.due-Date.now())
  const {openedAt,...target}=row.state
  let next
  try{next=await request(sql,client,row.code,target)}
  catch(error){
    if(!(error instanceof RoicError))throw error
    if(error.kind==='key'){state.keyState='invalid';return HOUR}
    if(error.kind==='limit')return client.readyIn()
    next=afterFailure(target,error.kind,Date.now())
    if(!next.retryAt)next.pending=[]
  }
  await sql`UPDATE tm_call_target SET state=state||${JSON.stringify(next)}::jsonb,updated_at=now() WHERE code=${row.code}`
  return client.readyIn()
}
async function request(sql,client,code,target){
  if(!target.symbol){
    const found=pickTicker(await client.get('tickers/search',{query:searchTerm(code),search_by:'symbol'}),code)
    if(!found)throw new RoicError('missing')
    return {...target,...found}
  }
  const [call,...rest]=target.pending||[]
  if(call){
    try{
      await saveCall(sql,code,target.name,call,transcriptText(await client.get(`documents/transcripts/${call.id}/raw`),call))
      engine().writer.kick()
    }catch(error){if(error.kind!=='missing')throw error} // 이 원문만 건너뜁니다
    return {...target,pending:rest,errors:0,retryAt:null}
  }
  const calls=recentCalls(await client.get('company-events',{identifier:target.symbol,limit:4}),target.symbol),pending=[]
  for(const item of calls)if(item.id&&!await savedOrArchived(sql,code,item))pending.push(item)
  return {...afterCheck(target,calls,Date.now()),pending}
}

/* ── 로컬 모델로 요약·번역 ── */
async function readyModel(){
  const {model}=currentModel(ROOT),models=await installedModels()
  return models&&hasModel(models.map(row=>row.name),model)?model:null
}
/** 한 부분씩 처리하고 바로 저장합니다. 꺼졌다 켜져도 이어서 하고, Ollama를 켜거나 모델을 받지는 않습니다. */
async function write(state){
  const sql=await getSql();await ensureOfficialCalls(sql)
  const [row]=await sql`SELECT code,year,quarter,item,paragraphs,work FROM tm_call_official_visible
    WHERE item->'official'->>'stage'<>'done' ORDER BY call_date DESC,code LIMIT 1`
  if(!row)return HOUR
  const model=await readyModel()
  if(!model)return 10*MINUTE
  const {item,paragraphs,work}=row,parts=sections(paragraphs)
  try{
    if(work.read<parts.length){
      work.points.push(...await summarizeSection(parts[work.read],{model}));work.read++
    }else work.korean.push(await translateParagraph(paragraphs[work.korean.length],{model}))
    state.offline=0
  }catch(error){
    if(!(error instanceof ModelOffline))throw error
    return Math.min(HOUR,10*MINUTE*2**Math.min(3,state.offline++))
  }
  const official=item.official,finished=work.read>=parts.length&&work.korean.length>=paragraphs.length
  if(!official.models.includes(model))official.models.push(model)
  Object.assign(official,{stage:finished?'done':work.read<parts.length?'summarizing':'translating',done:work.korean.length,kept:work.korean.filter(text=>text===null).length})
  if(work.read>=parts.length&&!item.summary){
    const points=TOPICS.flatMap(topic=>work.points.filter(point=>point.topic===topic))
    const list=pick=>points.map(point=>`[${point.topic}] ${pick(point)}`).join('\n')
    item.summary=list(point=>point.korean);item.call=list(point=>point.quote);item.headline=points[0]?.korean.slice(0,200)||''
  }
  await sql`UPDATE tm_call_official SET item=${JSON.stringify(item)}::jsonb,work=${JSON.stringify(work)}::jsonb,updated_at=now()
    WHERE code=${row.code} AND year=${row.year} AND quarter=${row.quarter}`
  return testUrl()?10:2000 // 챗봇 질문이 사이에 들어갈 틈을 둡니다
}

/* ── 화면이 쓰는 기능 ── */
export async function officialTranscript(code,quarter,language){
  if(!officialEnabled()||!quarter)return null
  const sql=await getSql();await ensureOfficialCalls(sql)
  const [row]=await sql`SELECT item,paragraphs,work FROM tm_call_official_visible WHERE code=${code.trim().toUpperCase()} AND label=${quarter.trim()} LIMIT 1`
  if(!row)return null
  const {item,paragraphs,work}=row,ko=language==='ko',done=work.korean.length
  // 검사를 통과하지 못한 문단은 영어 원문을 그대로 보여 줍니다.
  const shown=ko?work.korean.map((text,index)=>text??paragraphs[index]):paragraphs
  return {status:shown.length?'available':'unavailable',kind:'transcript',code:item.code,quarter:item.quarter,language,title:`${item.name} · ${item.quarter}`,
    source:item.official.source,url:'',paragraphs:shown,transcript:shown.join('\n\n'),
    original:ko?work.korean.flatMap((text,index)=>text===null?[index]:[]):[],
    note:ko&&done<paragraphs.length?`번역 중입니다. ${paragraphs.length}개 문단 중 ${done}개를 마쳤습니다.`:''}
}
/** 화면에서 연 종목과 이 브라우저의 관심 목록을 수집 대상에 더합니다. */
export async function openCalls(codes){
  const {state,collector,writer}=engine()
  syncKey(state)
  const sql=await getSql();await ensureOfficialCalls(sql)
  for(const code of [...new Set(codes.map(usCode).filter(Boolean))].slice(0,200)){
    const saved=await readState(sql,code)
    if(!saved)await saveState(sql,code,{openedAt:Date.now(),active:true})
    else{
      await touch(sql,code)
      const recheck=shouldRecheck(saved,Date.now())
      const again={active:true,...(recheck?{checkedAt:null,errors:0,retryAt:null,note:null}:{})}
      if(recheck||!saved.active)await sql`UPDATE tm_call_target SET state=state||${JSON.stringify(again)}::jsonb WHERE code=${code}`
    }
  }
  if(state.key)collector.kick()
  writer.kick() // 그사이 모델이 준비됐으면 바로 이어서 번역합니다
}
/** 키 값은 절대 돌려주지 않습니다. */
export async function callStatus(code){
  const {state}=engine(),source=syncKey(state),status={key:{state:state.keyState,source},ai:!!await readyModel(),target:null}
  if(!usCode(code))return status
  const sql=await getSql();await ensureOfficialCalls(sql)
  const saved=await readState(sql,usCode(code))
  if(saved)status.target={note:saved.note||null,checked:!!saved.checkedAt,pending:saved.pending?.length||0,eventDate:awaiting(saved)&&saved.eventDate>=today()?saved.eventDate:null,retryAt:saved.retryAt||null}
  return status
}
export function keyChanged(){
  const {state,collector}=engine()
  // 같은 키를 다시 저장해도 새로 확인합니다.
  state.key=null
  syncKey(state);collector.kick()
}
