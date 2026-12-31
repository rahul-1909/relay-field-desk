import pg from 'pg'
import {after} from 'node:test'
import {db} from '../src/database.ts'

// Points this test process at a disposable schema, so tests never touch the seeded archive.
// Each test file runs in its own process. Call this once, before anything queries the pool.
export async function disposableSchema(sql:string) {
  const admin=new pg.Client()
  await admin.connect()
  const schema='test_'+process.pid+'_'+Date.now()
  await admin.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema},public; ${sql}`)
  process.env.PGOPTIONS=`-c search_path=${schema},public`
  after(async()=>{
    await db.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  })
  return admin
}
