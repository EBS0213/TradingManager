import test from 'node:test'
import assert from 'node:assert/strict'
import { runQuery } from '../lib/db.js'

const failing = (times, error) => {
  const pool = { calls: 0, async query() { if (++pool.calls <= times) throw Object.assign(new Error('x'), error); return { rows: [1] } } }
  return pool
}
const race = { code: '23505', constraint: 'pg_type_typname_nsp_index' }

test('a table made by another request at the same moment is not an error', async () => {
  for (const text of ['\n  CREATE TABLE IF NOT EXISTS a (id INT)', 'CREATE UNIQUE INDEX IF NOT EXISTS b ON a (id)', 'ALTER TABLE a ADD COLUMN IF NOT EXISTS c TEXT']) {
    const pool = failing(1, race)
    assert.deepEqual((await runQuery(pool, text, [])).rows, [1])
    assert.equal(pool.calls, 2)
  }
})

test('other errors and ordinary writes are never repeated', async () => {
  for (const [text, error] of [
    ['INSERT INTO a VALUES (1)', race],
    ['CREATE TABLE IF NOT EXISTS a (id INT)', { code: '23505', constraint: 'a_pkey' }],
    ['CREATE TABLE IF NOT EXISTS a (id INT)', { code: '42501' }],
  ]) {
    const pool = failing(1, error)
    await assert.rejects(runQuery(pool, text, []))
    assert.equal(pool.calls, 1)
  }
  const pool = failing(9, race)
  await assert.rejects(runQuery(pool, 'CREATE TABLE IF NOT EXISTS a (id INT)', []))
  assert.equal(pool.calls, 3)
})
