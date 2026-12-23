// 시황 브리핑 '지금 만들기'와 자동 작성 설정. 글은 이 컴퓨터에만 저장하고 어디로도 보내지 않습니다.
import {briefWriterEnabled,briefWriterStatus,setBriefAuto,startBrief} from '@/lib/brief-writer'
import {requestOrigin} from '@/lib/request-security.mjs'
import {adminUser,json,readBody} from '@/lib/terminal/http'

export const runtime='nodejs'
export const dynamic='force-dynamic'

async function refuse(){
  if(!briefWriterEnabled())return json({error:'이 컴퓨터에 설치한 프로그램에서만 쓸 수 있습니다.'},403)
  if(!await adminUser())return json({error:'관리자 권한이 필요합니다.'},403)
}
const view=async()=>json({ok:true,...await briefWriterStatus()})

export async function GET(){
  return await refuse()||view()
}
export async function POST(request){
  // 앱 화면이 보낸 요청만 받습니다. Origin이 없는 요청도 거절합니다.
  if(request.headers.get('origin')!==requestOrigin(request))return json({error:'허용되지 않은 요청입니다.'},403)
  const refused=await refuse()
  if(refused)return refused
  let body
  try{body=await readBody(request,1024)}catch(error){return json({error:error.message},400)}
  if(body?.action==='auto'&&typeof body.enabled==='boolean'){await setBriefAuto(body.enabled);return view()}
  if(body?.action!=='write')return json({error:'알 수 없는 요청입니다.'},400)
  if((await briefWriterStatus()).ai!=='ready')return json({error:'로컬 AI가 준비되지 않았습니다.'},409)
  if(!startBrief())return json({error:'이미 브리핑을 만드는 중입니다.'},409)
  return view()
}
