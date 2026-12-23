import {readFileSync} from 'node:fs'
import {join} from 'node:path'
export const runtime='nodejs'
export const dynamic='force-dynamic'
// 열린 화면이 새 빌드가 나왔는지 알아보는 용도(빌드 번호만 돌려준다).
export async function GET() {
  let id='unknown'
  try{id=readFileSync(join(process.cwd(),'.next','BUILD_ID'),'utf8').trim()}catch{}
  return Response.json({build:id},{headers:{'Cache-Control':'no-store'}})
}
