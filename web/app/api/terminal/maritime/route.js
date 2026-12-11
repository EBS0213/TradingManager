import {maritimeSnapshot,storeSnapshot,invalidateMaritime} from '@/lib/maritime/service'
import {readBody} from '@/lib/terminal/http'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=30
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
export async function GET(){
 const data=await maritimeSnapshot()
 return json({ok:true,status:data.status,sources:data.sources,freight:data.freight,updatedAt:data.updatedAt})
}
export async function POST(request){
 if(!process.env.SCREENER_KEY||request.headers.get('x-screener-key')!==process.env.SCREENER_KEY)return json({ok:false,error:'인증이 필요합니다.'},401)
 let body;try{body=await readBody(request,2000000)}catch{return json({ok:false,error:'요청 형식 또는 크기 오류'},400)}
 try{const count=await storeSnapshot(body);invalidateMaritime();return json({ok:true,count})}catch{return json({ok:false,error:'자료 검증 또는 저장 실패'},422)}
}
