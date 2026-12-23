// 배포자가 깃허브 릴리스에 올린 기업분석 보고서를 받아 이 컴퓨터의 리서치 화면에 넣습니다.
// 이용자가 직접 쓴 글은 건드리지 않고, 지운 보고서는 다시 만들지 않습니다.
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'

const BASE='https://github.com/EBS0213/TradingManager-reports/releases/download/'
export const FEED_INDEX_URL=BASE+'research-data/reports-index.json'
const MAX_PACKED=60_000_000,MAX_RAW=300_000_000
const sha=value=>createHash('sha256').update(value).digest('hex')
const text=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max
const time=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))

export const feedEnabled=(env=process.env)=>env.TM26_RESEARCH_FEED!=='0'

export function parseFeedIndex(value){
  if(value?.version!==1||!/^[0-9a-f]{64}$/.test(value.sha256||'')||!Number.isInteger(value.count)||value.count<1
    ||!String(value.url||'').startsWith(BASE+'research-data/'))throw new Error('보고서 목록 형식이 올바르지 않습니다.')
  return value
}
export function parseFeedBundle(packed,index){
  const raw=gunzipSync(packed,{maxOutputLength:MAX_RAW})
  if(sha(raw)!==index.sha256)throw new Error('보고서 파일의 검증값이 다릅니다.')
  const items=JSON.parse(raw.toString('utf8')).items
  if(!Array.isArray(items)||items.length!==index.count)throw new Error('보고서 수가 목록과 다릅니다.')
  for(const item of items){
    if(!/^r\d{1,12}$/.test(item.key)||!text(item.title,120)||!text(item.body,400_000)||!/^[0-9a-f]{64}$/.test(item.sha256||'')
      ||!time(item.created_at)||(item.updated_at&&!time(item.updated_at))
      ||(item.report_date&&!/^\d{4}-\d{2}-\d{2}$/.test(item.report_date))
      ||!Array.isArray(item.pdfs)||item.pdfs.some(pdf=>!text(pdf.filename,200)||!String(pdf.url).startsWith(BASE+'research-pdf-')))
      throw new Error('보고서 내용 형식이 올바르지 않습니다.')
  }
  return items
}

export async function ensureReportImport(sql){
  await sql`CREATE TABLE IF NOT EXISTS screener_report_import (
    key TEXT PRIMARY KEY,post_id BIGINT NOT NULL,sha TEXT NOT NULL,report_date TEXT,
    pdfs JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`
  await sql`CREATE INDEX IF NOT EXISTS screener_report_import_post ON screener_report_import (post_id)`
}

export async function applyReports(sql,ownerId,items){
  const result={added:0,updated:0,removed:0,skipped:0,total:items.length}
  const known=new Map((await sql`SELECT key,sha,post_id FROM screener_report_import`).map(row=>[row.key,row]))
  for(const item of items){
    const saved=known.get(item.key)
    known.delete(item.key)
    if(saved?.sha===item.sha256)continue
    const pdfs=JSON.stringify(item.pdfs)
    if(saved){
      await sql`WITH post AS (
        UPDATE screener_post SET title=${item.title},body=${item.body},updated_at=${item.updated_at||item.created_at}::timestamptz
        WHERE id=${saved.post_id} AND cat='report')
        UPDATE screener_report_import SET sha=${item.sha256},report_date=${item.report_date},pdfs=${pdfs}::jsonb,updated_at=now() WHERE key=${item.key}`
      result.updated++;continue
    }
    // 같은 제목의 글이 이미 있으면 이용자의 글이므로 그대로 둡니다. 글과 기록은 한 문장으로 함께 저장합니다.
    const rows=await sql`WITH post AS (
      INSERT INTO screener_post (user_id,title,body,cat,created_at,updated_at)
      SELECT ${ownerId}::bigint,${item.title}::text,${item.body}::text,'report',${item.created_at}::timestamptz,${item.updated_at}::timestamptz
      WHERE NOT EXISTS (SELECT 1 FROM screener_post WHERE cat='report' AND title=${item.title})
      RETURNING id)
      INSERT INTO screener_report_import (key,post_id,sha,report_date,pdfs)
      SELECT ${item.key}::text,id,${item.sha256}::text,${item.report_date}::text,${pdfs}::jsonb FROM post RETURNING post_id`
    if(rows.length)result.added++;else result.skipped++
  }
  // 배포자가 내린 보고서는 여기서도 내립니다.
  for(const [key,row] of known){
    await sql`WITH post AS (DELETE FROM screener_post WHERE id=${row.post_id} AND cat='report')
      DELETE FROM screener_report_import WHERE key=${key}`
    result.removed++
  }
  return result
}

async function download(fetcher,url,max){
  const response=await fetcher(url,{signal:AbortSignal.timeout(120_000),cache:'no-store'})
  if(!response.ok)throw new Error(`보고서 내려받기 실패 (${response.status})`)
  if(Number(response.headers.get('content-length'))>max)throw new Error('보고서 파일이 너무 큽니다.')
  const data=Buffer.from(await response.arrayBuffer())
  if(data.length>max)throw new Error('보고서 파일이 너무 큽니다.')
  return data
}
export async function syncReports({sql,ownerId,lastSha='',fetcher=fetch}){
  const index=parseFeedIndex(JSON.parse((await download(fetcher,FEED_INDEX_URL,100_000)).toString('utf8')))
  if(index.sha256===lastSha)return {sha256:index.sha256,generated_at:index.generated_at,unchanged:true}
  const items=parseFeedBundle(await download(fetcher,index.url,MAX_PACKED),index)
  return {sha256:index.sha256,generated_at:index.generated_at,...await applyReports(sql,ownerId,items)}
}
