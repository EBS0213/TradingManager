// 포트폴리오 보유 기록 — 매매일지와 같은 로컬 사용자, 같은 PostgreSQL에 보관합니다.
import {currentUser} from '@/lib/auth'
import {getSql} from '@/lib/db'
import {requestOrigin} from '@/lib/request-security.mjs'
import {checkRecords,validPortfolioChange} from '@/lib/portfolio-records.mjs'
import {changePortfolio,importPortfolio,readPortfolio} from '@/lib/portfolio-store'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const failure=(error,status)=>json({ok:false,error},status)

export async function GET(){
  try{
    const user=await currentUser()
    if(!user)return failure('로그인이 필요합니다.',401)
    return json({ok:true,added:0,records:await readPortfolio(await getSql(),String(user.id))})
  }catch(error){
    console.error('[portfolio] read',error?.message)
    return failure('보유 기록을 불러오지 못했습니다.',503)
  }
}

export async function POST(request){
  if(request.headers.get('origin')!==requestOrigin(request))return failure('허용되지 않은 요청입니다.',403)
  let body
  try{
    const text=await request.text()
    if(text.length>5_000_000)return failure('보유 기록이 너무 큽니다.',413)
    body=JSON.parse(text)
    if(body?.action==='import')body.records=checkRecords(body.records)
    else if(body?.action!=='change'||!validPortfolioChange(body.entry))throw new Error()
  }catch{return failure('보유 기록의 형식이 올바르지 않습니다.',400)}
  try{
    const user=await currentUser()
    if(!user)return failure('로그인이 필요합니다.',401)
    const sql=await getSql(),owner=String(user.id)
    let added=0
    if(body.action==='import')added=await importPortfolio(sql,owner,body.records)
    else if(!await changePortfolio(sql,owner,body.entry))
      return failure('다른 창에서 먼저 바뀐 기록입니다. 최신 기록을 확인한 뒤 다시 시도하세요.',409)
    return json({ok:true,added,records:await readPortfolio(sql,owner)})
  }catch(error){
    console.error('[portfolio] write',error?.message)
    return failure('보유 기록을 저장하지 못했습니다.',503)
  }
}
