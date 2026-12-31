import {test} from 'node:test'
import assert from 'node:assert/strict'
import {db, history} from '../src/database.ts'

test('full archive has all twelve batches and both depots', async ()=>{
  const {rows}=await db.query('SELECT period,site,count(*)::int AS n FROM events GROUP BY period,site')
  assert.equal(rows.length,24)
  for (const row of rows) assert.equal(row.n,row.site==='pier'?672000:336000)
})

test('first page has twenty inspection records',async ()=>{
  const page=await history('ridge',null)
  assert.equal(page.items.length,20)
  assert.ok(page.next)
})
