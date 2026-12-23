import crypto from 'node:crypto'
import {getSql} from '@/lib/db'
import {ensureTables,hashPassword} from '@/lib/auth'
import {ensureBoard} from '@/lib/board'
import {ensureSettings} from '@/lib/settings'
import {getLocalOwner} from '@/lib/local-owner.mjs'
import {createDataRefreshLoop} from './data-refresh-loop.mjs'
import {ensureReportImport,feedEnabled,syncReports} from './research-feed.mjs'

const KEY='research_feed_v1'
async function collect(){
  const sql=await getSql()
  await ensureTables(sql);await ensureBoard(sql);await ensureSettings(sql);await ensureReportImport(sql)
  const saved=(await sql`SELECT value FROM screener_settings WHERE key=${KEY}`)[0]?.value
  const owner=await getLocalOwner(sql,()=>hashPassword(crypto.randomBytes(32).toString('hex')))
  try{
    const result=await syncReports({sql,ownerId:owner.id,lastSha:saved?.sha256})
    const value=JSON.stringify({...result,checked_at:new Date().toISOString()})
    await sql`INSERT INTO screener_settings(key,value,updated_at) VALUES(${KEY},${value}::jsonb,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`
    if(!result.unchanged)console.log('[리서치 보고서] 받음',result)
  }catch(error){console.error('[리서치 보고서]',error.message);throw error}
}
export function startResearchFeed(){
  const key=Symbol.for('tm26.researchFeed')
  if(!feedEnabled()||process.env.TM26_LOCAL_ONLY!=='1'||globalThis[key])return
  globalThis[key]=createDataRefreshLoop({collect,interval:6*3600_000,startDelay:10_000})
  globalThis[key].start()
}
