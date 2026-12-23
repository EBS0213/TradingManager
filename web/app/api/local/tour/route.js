// 첫 실행 튜토리얼을 보여 줄지 정합니다. 완료 여부는 설정 표에 두어 맥 앱과 브라우저가 함께 씁니다.
import {getSql} from '@/lib/db'
import {requestOrigin} from '@/lib/request-security.mjs'
import {ensureSettings} from '@/lib/settings'
import {adminUser,json} from '@/lib/terminal/http'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const KEY='first_run_tour'

async function refuse(){
  if(process.env.TM26_LOCAL_ONLY!=='1'||!await adminUser())return json({error:'이 컴퓨터의 이용자만 쓸 수 있습니다.'},403)
}
const finish=(sql,reason)=>sql`INSERT INTO screener_settings(key,value,updated_at) VALUES(${KEY},${JSON.stringify({reason})}::jsonb,now())
  ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`

// 이용자가 직접 남긴 기록만 봅니다. 시세나 보고서처럼 자동으로 쌓이는 자료는 새 설치에도 생깁니다.
const RECORDS={
  screener_user_data:sql=>sql`SELECT 1 FROM screener_user_data WHERE data<>'{}'::jsonb LIMIT 1`,
  tm_portfolio_lot:sql=>sql`SELECT 1 FROM tm_portfolio_lot LIMIT 1`,
  tm_training_sessions:sql=>sql`SELECT 1 FROM tm_training_sessions LIMIT 1`,
  tm_training_progress:sql=>sql`SELECT 1 FROM tm_training_progress LIMIT 1`,
  tm_chat_job:sql=>sql`SELECT 1 FROM tm_chat_job LIMIT 1`,
  // 자동으로 받은 보고서(research-feed.mjs)는 새 설치에도 들어오므로 빼고 셉니다.
  screener_post:async sql=>(await sql`SELECT to_regclass('screener_report_import')::text AS name`)[0].name
    ?sql`SELECT 1 FROM screener_post WHERE id NOT IN (SELECT post_id FROM screener_report_import) LIMIT 1`
    :sql`SELECT 1 FROM screener_post LIMIT 1`,
  conference_call_archive:sql=>sql`SELECT 1 FROM conference_call_archive LIMIT 1`,
}
async function hasRecords(sql){
  const made=await sql`SELECT name FROM unnest(${Object.keys(RECORDS)}::text[]) name WHERE to_regclass(name) IS NOT NULL`
  for(const {name} of made)if((await RECORDS[name](sql)).length)return true
  return false
}

export async function GET(){
  const refused=await refuse()
  if(refused)return refused
  try{
    const sql=await getSql();await ensureSettings(sql)
    if((await sql`SELECT 1 FROM screener_settings WHERE key=${KEY}`).length)return json({ok:true,show:false})
    if(!await hasRecords(sql))return json({ok:true,show:true})
    // 쓰던 설치입니다. 나중에 기록을 지워도 갑자기 뜨지 않게 남겨 둡니다.
    await finish(sql,'existing')
    return json({ok:true,show:false})
  }catch(error){console.error('[tour] read',error?.message);return json({error:'튜토리얼 상태를 확인하지 못했습니다.'},503)}
}
export async function POST(request){
  if(request.headers.get('origin')!==requestOrigin(request))return json({error:'허용되지 않은 요청입니다.'},403)
  const refused=await refuse()
  if(refused)return refused
  try{
    const sql=await getSql();await ensureSettings(sql);await finish(sql,'done')
    return json({ok:true})
  }catch(error){console.error('[tour] write',error?.message);return json({error:'튜토리얼 상태를 저장하지 못했습니다.'},503)}
}
