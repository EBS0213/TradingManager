// 포트폴리오 보유 기록을 로컬 PostgreSQL에 보관합니다.
// 기록마다 한 줄씩 저장하므로 맥 앱과 브라우저가 서로의 기록을 통째로 덮어쓰지 않습니다.
// 삭제는 표시만 합니다. 옛 저장소에 남아 있는 같은 기록이 되살아나는 것을 막습니다.
import {once} from './once'

export const ensurePortfolio=once('portfolio',async sql=>{
  await sql`CREATE TABLE IF NOT EXISTS tm_portfolio_lot (
    owner TEXT NOT NULL, id TEXT NOT NULL, payload JSONB NOT NULL, deleted BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(owner,id))`
  await sql`CREATE TABLE IF NOT EXISTS tm_portfolio_event (
    owner TEXT NOT NULL, id TEXT NOT NULL, payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(owner,id))`
})

export async function readPortfolio(sql,owner){
  await ensurePortfolio(sql)
  const [lots,events]=await Promise.all([
    sql`SELECT payload FROM tm_portfolio_lot WHERE owner=${owner} AND NOT deleted ORDER BY payload->>'createdAt',id`,
    sql`SELECT payload FROM tm_portfolio_event WHERE owner=${owner} ORDER BY payload->>'at' DESC,id DESC LIMIT 500`,
  ])
  return {version:1,positions:lots.map(row=>row.payload),events:events.map(row=>row.payload).reverse()}
}

/** 앱·브라우저에 있던 기록을 더합니다. 몇 번 실행해도 결과가 같고, 이미 있는 기록은 더 새것일 때만 바뀝니다. */
export async function importPortfolio(sql,owner,records){
  await ensurePortfolio(sql)
  const [result]=await sql`
    WITH lots AS (
      INSERT INTO tm_portfolio_lot AS lot(owner,id,payload)
      SELECT ${owner}::text,item->>'id',item FROM jsonb_array_elements(${JSON.stringify(records.positions)}::jsonb) item
      ON CONFLICT(owner,id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()
        WHERE NOT lot.deleted
          AND EXCLUDED.payload->>'updatedAt' ~ '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z$'
          AND EXCLUDED.payload->>'updatedAt' > lot.payload->>'updatedAt'
      RETURNING (xmax=0) AS inserted
    ), events AS (
      INSERT INTO tm_portfolio_event(owner,id,payload)
      SELECT ${owner}::text,item->>'id',item FROM jsonb_array_elements(${JSON.stringify(records.events)}::jsonb) item
      ON CONFLICT DO NOTHING
    )
    SELECT count(*) FILTER (WHERE inserted)::int AS added FROM lots`
  return result.added
}

/** 한 건을 추가·수정·삭제하고 이력을 함께 남깁니다. 그사이 다른 창에서 바뀌었으면 false를 돌려줍니다. */
export async function changePortfolio(sql,owner,entry){
  await ensurePortfolio(sql)
  const lot=entry.position,payload=JSON.stringify(lot),event=JSON.stringify(entry)
  let rows
  if(entry.action==='add')rows=await sql`
    WITH changed AS (
      INSERT INTO tm_portfolio_lot(owner,id,payload) VALUES(${owner},${lot.id},${payload}::jsonb)
      ON CONFLICT DO NOTHING RETURNING owner
    ) INSERT INTO tm_portfolio_event(owner,id,payload) SELECT owner,${entry.id}::text,${event}::jsonb FROM changed RETURNING id`
  else if(entry.action==='edit')rows=await sql`
    WITH changed AS (
      UPDATE tm_portfolio_lot SET payload=${payload}::jsonb,updated_at=now()
      WHERE owner=${owner} AND id=${lot.id} AND NOT deleted AND payload->>'updatedAt'=${entry.before.updatedAt} RETURNING owner
    ) INSERT INTO tm_portfolio_event(owner,id,payload) SELECT owner,${entry.id}::text,${event}::jsonb FROM changed RETURNING id`
  else rows=await sql`
    WITH changed AS (
      UPDATE tm_portfolio_lot SET deleted=true,updated_at=now()
      WHERE owner=${owner} AND id=${lot.id} AND NOT deleted AND payload->>'updatedAt'=${lot.updatedAt} RETURNING owner
    ) INSERT INTO tm_portfolio_event(owner,id,payload) SELECT owner,${entry.id}::text,${event}::jsonb FROM changed RETURNING id`
  return rows.length===1
}
