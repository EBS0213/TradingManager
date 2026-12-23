// 컨퍼런스콜 공식 수집(ROIC.ai)의 상태, 이용자 키 저장, 종목 열기, 공식 원문 링크. 키 값은 돌려주지 않습니다.
import path from 'node:path'
import {officialLinks} from '@/lib/terminal/call-links'
import {callStatus,keyChanged,officialEnabled,openCalls} from '@/lib/terminal/call-official'
import {currentKey,removeKey,saveKey,US_CODE} from '@/lib/terminal/roic.mjs'
import {requestOrigin} from '@/lib/request-security.mjs'
import {adminUser,json,readBody} from '@/lib/terminal/http'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const ROOT=path.resolve(process.cwd(),'..')

async function refuse(){
  if(!officialEnabled())return json({error:'이 컴퓨터에 설치한 프로그램에서만 쓸 수 있습니다.'},403)
  if(!await adminUser())return json({error:'관리자 권한이 필요합니다.'},403)
}
const view=async code=>{
  try{return json({ok:true,...await callStatus(code)})}
  catch(error){console.error('[calls] status',error?.message);return json({error:'수집 상태를 확인하지 못했습니다.'},503)}
}
export async function GET(request){
  const refused=await refuse()
  if(refused)return refused
  const query=new URL(request.url).searchParams,code=(query.get('code')||'').toUpperCase()
  if(query.get('links')==='1'){
    if(!US_CODE.test(code))return json({ok:true,links:[]})
    try{return json({ok:true,links:await officialLinks(code)})}catch{return json({error:'SEC에서 공식 자료 주소를 확인하지 못했습니다.'},503)}
  }
  return view(code)
}
export async function POST(request){
  // 키 저장은 앱 화면이 보낸 요청만 받습니다. Origin이 없는 요청도 거절합니다.
  if(request.headers.get('origin')!==requestOrigin(request))return json({error:'허용되지 않은 요청입니다.'},403)
  const refused=await refuse()
  if(refused)return refused
  let body
  try{body=await readBody(request)}catch(error){return json({error:error.message},400)}
  if(body?.action==='open'){
    const code=String(body.code||'').toUpperCase()
    const others=Array.isArray(body.favorites)?body.favorites.filter(item=>typeof item==='string'):[]
    try{await openCalls([code,...others])}catch(error){console.error('[calls] open',error?.message);return json({error:'수집 대상을 저장하지 못했습니다.'},503)}
    return view(code)
  }
  if(body?.action==='save-key'||body?.action==='remove-key'){
    if(currentKey(ROOT).source==='env')return json({error:'web/.env.local의 ROIC_API_KEY로 키가 정해져 있어 여기서 바꿀 수 없습니다.'},409)
    try{if(body.action==='save-key')saveKey(ROOT,body.key);else removeKey(ROOT)}
    catch(error){return json({error:/^키 형식/.test(error.message)?error.message:'키를 저장하지 못했습니다.'},400)}
    keyChanged()
    return view('')
  }
  return json({error:'알 수 없는 요청입니다.'},400)
}
