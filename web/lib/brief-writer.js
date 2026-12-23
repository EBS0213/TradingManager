// 시황 브리핑 작성기: '지금 만들기'와 정해진 시간의 자동 작성. 글은 이 컴퓨터의 DB에만 저장합니다.
import path from 'node:path'
import {hasAI,writeText} from '@/lib/ai'
import {createBriefWriter,currentSlot,dueSlot,writeBrief} from '@/lib/brief-local.mjs'
import {getSql} from '@/lib/db'
import {currentModel,localAiStatus} from '@/lib/local-ai.mjs'
import {assembleBrief,briefPrompt,gatherFacts,readBriefs,saveBrief} from '@/lib/newsbrief'
import {ensureSettings} from '@/lib/settings'
import {createDataRefreshLoop} from '@/lib/terminal/data-refresh-loop.mjs'

const ROOT=path.resolve(process.cwd(),'..')
const AUTO='brief_auto',LAST='brief_auto_last'
export const briefWriterEnabled=()=>process.env.TM26_LOCAL_ONLY==='1'
const origin=()=>(process.env.TM26_URL||process.env.SITE_URL||`http://127.0.0.1:${process.env.PORT||8766}`).replace(/\/$/,'')

async function paid(request){
  const result=await writeText({...request,maxTokens:8000})
  if(!result?.text)throw new Error(`Claude API가 글을 쓰지 못했습니다: ${result?.error||'빈 답'}`)
  if(result.stop==='max_tokens')throw new Error('글이 중간에 끊겨 저장하지 않았습니다.')
  return result.text
}
const WRITER=Symbol.for('tm26.briefWriter')
const writer=()=>globalThis[WRITER]||=createBriefWriter(async(slot,onPhase)=>{
  await ensureSettings(await getSql())
  return writeBrief({slot,onPhase,gather:name=>gatherFacts(origin(),name),prompt:briefPrompt,assemble:assembleBrief,save:saveBrief,
    ...(hasAI()?{paid}:{model:currentModel(ROOT).model})})
})

async function autoEnabled(sql){return (await sql`SELECT value FROM screener_settings WHERE key=${AUTO}`)[0]?.value?.enabled===true}
/** 유료 키를 켠 설치는 그 키로, 아니면 로컬 AI로 씁니다. ai는 로컬 AI 상태입니다. */
export async function briefWriterStatus(){
  const sql=await getSql();await ensureSettings(sql)
  const usesPaid=hasAI(),ai=usesPaid?'ready':(await localAiStatus({root:ROOT})).state
  return {writer:usesPaid?'paid':'local',ai,auto:await autoEnabled(sql),slot:currentSlot(),job:writer().get()}
}
export async function setBriefAuto(enabled){
  const sql=await getSql();await ensureSettings(sql)
  const value=JSON.stringify({enabled})
  await sql`INSERT INTO screener_settings(key,value,updated_at) VALUES(${AUTO},${value}::jsonb,now())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`
}
export const startBrief=()=>writer().start(currentSlot())!==null

async function tick(){
  const sql=await getSql();await ensureSettings(sql)
  if(!await autoEnabled(sql))return
  const due=dueSlot(await readBriefs())
  if(!due||writer().get()?.state==='running')return
  if(!hasAI()&&(await localAiStatus({root:ROOT})).state!=='ready')return
  // 같은 날 같은 시간대는 한 번만 시도합니다. 프로그램을 다시 켜도 되풀이하지 않습니다.
  const value=JSON.stringify(due)
  const claimed=await sql`INSERT INTO screener_settings(key,value,updated_at) VALUES(${LAST},${value}::jsonb,now())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()
    WHERE screener_settings.value IS DISTINCT FROM EXCLUDED.value RETURNING key`
  if(claimed.length)await writer().start(due.slot,true)
}
export function startBriefSchedule(){
  const key=Symbol.for('tm26.briefSchedule')
  if(!briefWriterEnabled()||globalThis[key])return
  globalThis[key]=createDataRefreshLoop({collect:tick,interval:60_000,startDelay:20_000})
  globalThis[key].start()
}
