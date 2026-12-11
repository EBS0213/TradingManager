import {getSql} from '@/lib/db'
import {normalizeFreight,freightRows} from './data.mjs'
let ready
async function database(){
 const sql=await getSql();
 if(!ready)ready=sql`CREATE TABLE IF NOT EXISTS tm_maritime_snapshot (kind TEXT PRIMARY KEY,payload JSONB NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`.catch(e=>{ready=null;throw e});
 await ready;return sql
}
export async function storeSnapshot(body){
 if(body?.kind!=='freight'||!Array.isArray(body.items))throw Error('자료 형식 오류')
 if(body.items.length>10)throw Error('자료 개수 초과')
 const items=body.items.map(x=>normalizeFreight(x))
 if(items.some(x=>!x))throw Error('운임 자료 오류')
 if(new Set(items.map(x=>x.code)).size!==items.length)throw Error('중복 식별자')
 const sql=await database()
 await sql`INSERT INTO tm_maritime_snapshot(kind,payload) VALUES('freight',${JSON.stringify({items})}::jsonb) ON CONFLICT(kind) DO UPDATE SET payload=excluded.payload,updated_at=now()`
 return items.length
}
let cache,pending
export async function maritimeSnapshot(){
 if(cache&&Date.now()-cache.at<60000)return cache.value
 if(pending)return pending
 pending=(async()=>{
  let freight=null
  try{const sql=await database();[freight]=await sql`SELECT payload,updated_at FROM tm_maritime_snapshot WHERE kind='freight'`}catch(error){console.error('maritime_storage',{name:error?.name,code:error?.code||'unknown'})}
  const status=freight?'observed':'key_required'
  const value={ok:true,status,updatedAt:freight?.updated_at||null,freight:freightRows(freight?.payload?.items||[]),sources:[{name:'Freight index feed',url:'https://www.balticexchange.com/',status}]}
  cache={at:Date.now(),value};return value
 })().finally(()=>{pending=null})
 return pending
}
export function invalidateMaritime(){cache=null}
