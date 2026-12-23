// 설정 화면의 '로컬 AI 준비': 상태 조회, 모델 선택, 확인한 모델 내려받기와 취소
import path from 'node:path'
import {createPuller,currentModel,hasModel,installedModels,localAiStatus,saveModel} from '@/lib/local-ai.mjs'
import {requestOrigin} from '@/lib/request-security.mjs'
import {adminUser,json,readBody} from '@/lib/terminal/http'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const ROOT=path.resolve(process.cwd(),'..')
const KEY=Symbol.for('tm26.localAiPull')
const puller=()=>globalThis[KEY]||=createPuller({onDone:model=>saveModel(ROOT,model)})

async function refuse(){
  if(process.env.TM26_LOCAL_ONLY!=='1')return json({error:'이 컴퓨터에 설치한 프로그램에서만 쓸 수 있습니다.'},403)
  if(!await adminUser())return json({error:'관리자 권한이 필요합니다.'},403)
}
const view=async()=>({ok:true,...await localAiStatus({root:ROOT}),pull:puller().get()})

export async function GET(){
  return await refuse()||json(await view())
}
export async function POST(request){
  // 내려받기와 설정 변경은 앱 화면이 보낸 요청만 받습니다. Origin이 없는 요청도 거절합니다.
  if(request.headers.get('origin')!==requestOrigin(request))return json({error:'허용되지 않은 요청입니다.'},403)
  const refused=await refuse()
  if(refused)return refused
  let body
  try{body=await readBody(request,2048)}catch(error){return json({error:error.message},400)}
  if(body?.action==='cancel'){puller().cancel();return json(await view())}
  if(body?.action==='pull'){
    if(!await installedModels())return json({error:'Ollama가 실행 중이 아닙니다. Ollama를 켠 뒤 다시 확인하세요.'},409)
    try{await puller().start(body.model)}catch(error){return json({error:error.message},400)}
    return json(await view())
  }
  if(body?.action==='select'){
    const names=(await installedModels()||[]).map(row=>row.name)
    if(typeof body.model!=='string'||!hasModel(names,body.model))return json({error:'설치된 모델만 고를 수 있습니다.'},400)
    if(currentModel(ROOT).source==='env')return json({error:'환경 변수 TM26_CHAT_MODEL로 모델이 정해져 있어 여기서 바꿀 수 없습니다.'},409)
    try{saveModel(ROOT,body.model)}catch{return json({error:'설정을 저장하지 못했습니다.'},500)}
    return json(await view())
  }
  return json({error:'알 수 없는 요청입니다.'},400)
}
