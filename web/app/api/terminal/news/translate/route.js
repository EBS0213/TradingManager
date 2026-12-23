import {execFile} from 'node:child_process'
import path from 'node:path'
import {findTerminalNewsItem} from '@/lib/terminal/news'
import {venvPython} from '@/lib/local-ai.mjs'
import {json,readBody,sameOrigin} from '@/lib/terminal/http'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=120
const ROOT=path.resolve(process.cwd(),'..')
// 뉴스 탭 '한/영' 버튼: 지금 목록에 있는 외신 제목을 한글로 옮긴다. 목록에 없는 주소·임의 글은 받지 않는다.
export async function POST(request){
  if(!sameOrigin(request))return json({error:'허용되지 않은 요청입니다'},403)
  let body
  try{body=await readBody(request)}catch(error){return json({error:error.message},400)}
  const urls=Array.isArray(body?.urls)?[...new Set(body.urls.filter(x=>typeof x==='string'))].slice(0,40):[]
  const titlesOnly=body?.titlesOnly===true
  const rows=[]
  for(const url of urls){const item=await findTerminalNewsItem(url);if(item)rows.push({url:item.url,title:item.title,summary:item.summary||''})}
  if(!rows.length)return json({status:'ok',translations:{},summaries:{}})
  const result=await new Promise(resolve=>{
    const child=execFile(venvPython(ROOT),[path.join(ROOT,'workers/news/translate.py')],{timeout:110000,maxBuffer:1<<20,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}},(error,stdout)=>{
      try{resolve(JSON.parse(stdout))}catch{resolve({status:'fail',translations:{},summaries:{}})}
    })
    child.stdin.on('error',()=>{}) // 파이썬을 찾지 못하면 위 콜백이 실패로 답한다
    child.stdin.end(JSON.stringify({rows,titles_only:titlesOnly}))
  })
  return json(result)
}
