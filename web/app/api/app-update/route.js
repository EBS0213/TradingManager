// 새 버전 확인과 업데이트 시작. 내려받을 주소는 코드에 고정되어 있고 요청으로 바꿀 수 없다.
import {appUpdater} from '@/lib/app-update.mjs'
import {requestOrigin} from '@/lib/request-security.mjs'
import {adminUser,json,readBody} from '@/lib/terminal/http'

export const runtime='nodejs'
export const dynamic='force-dynamic'

async function refuse(){
  if(process.env.TM26_LOCAL_ONLY!=='1')return json({error:'이 컴퓨터에 설치한 프로그램에서만 쓸 수 있습니다.'},403)
  if(!await adminUser())return json({error:'관리자 권한이 필요합니다.'},403)
}
export async function GET(){
  return await refuse()||json(appUpdater().view())
}
export async function POST(request){
  // Origin이 없는 요청도 거절해, 앱 화면이 보낸 요청만 업데이트를 시작할 수 있다.
  if(request.headers.get('origin')!==requestOrigin(request))return json({error:'허용되지 않은 요청입니다.'},403)
  const refused=await refuse()
  if(refused)return refused
  let body
  try{body=await readBody(request,1024)}catch(error){return json({error:error.message},400)}
  const updater=appUpdater()
  try{
    if(body?.action==='check')await updater.check()
    else if(body?.action==='auto'&&typeof body.enabled==='boolean')updater.setAuto(body.enabled)
    else if(body?.action==='later'&&/^[0-9a-f]{40}$/.test(body.sha))updater.later(body.sha)
    else if(body?.action==='seen')updater.seen()
    else if(body?.action==='install')await updater.install(body.sha)
    else return json({error:'알 수 없는 요청입니다.'},400)
  }catch(error){return json({error:error.message},409)}
  return json(updater.view())
}
