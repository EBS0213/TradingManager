// ============================================================
//  데이터베이스 연결 (Neon 또는 일반 PostgreSQL)
// ============================================================

let _sql = null

/* 두 요청이 같은 표를 동시에 만들면 IF NOT EXISTS여도 PostgreSQL이 한쪽을 오류로 끝냅니다.
   오류가 났을 때는 상대가 이미 만들어 둔 뒤이므로, 같은 문장을 다시 실행하면 그냥 지나갑니다. */
const DDL = /^\s*(CREATE\s+(TABLE|(UNIQUE\s+)?INDEX|SEQUENCE)\s+IF\s+NOT\s+EXISTS|ALTER\s+TABLE\s+\S+\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS)\b/i
const madeMeanwhile = (error) =>
  (error?.code === '23505' && String(error.constraint).startsWith('pg_')) ||
  ['42P07', '42701', '42710'].includes(error?.code)

export async function runQuery(pool, text, values) {
  for (let tries = 1; ; tries++) {
    try {
      return await pool.query(text, values)
    } catch (error) {
      if (tries >= 3 || !DDL.test(text) || !madeMeanwhile(error)) throw error
    }
  }
}

async function makePgSql(url) {
  const { default: pg } = await import('pg')
  const hostname = new URL(url).hostname
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  if (!loopback)
    throw new Error('로컬 모드에서는 이 컴퓨터의 PostgreSQL만 사용할 수 있습니다.')
  const pool = new pg.Pool({
    connectionString: url,
    max: 3,
    ssl: loopback ? false : { rejectUnauthorized: true },
  })
  return async (strings, ...values) => {
    let text = ''
    strings.forEach((part, i) => { text += part + (i < values.length ? `$${i + 1}` : '') })
    const result = await runQuery(pool, text, values)
    return result.rows
  }
}

export async function getSql() {
  if (_sql) return _sql
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL 환경변수가 설정되지 않았습니다.')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
    throw new Error('로컬 모드에서는 원격 데이터베이스에 연결하지 않습니다.')
  _sql = await makePgSql(url)
  return _sql
}
