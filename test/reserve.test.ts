import {test} from 'node:test'
import type {TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {disposableSchema} from './schema.ts'

const admin=await disposableSchema(`
  CREATE TABLE stock (LIKE public.stock INCLUDING ALL);
  CREATE TABLE bookings (LIKE public.bookings INCLUDING ALL);
  CREATE SEQUENCE local_id;
  ALTER TABLE bookings ALTER COLUMN id SET DEFAULT nextval('local_id');`)

// Two real application processes, each with its own connection pool.
async function processes(t:TestContext,ports=[3101,3102]) {
  await admin.query(`TRUNCATE stock,bookings;
    INSERT INTO stock SELECT s,c,5 FROM unnest(ARRAY['pier','ridge']) s, unnest(ARRAY['A01','A02']) c`)
  const main=fileURLToPath(new URL('../src/main.ts',import.meta.url))
  const children=ports.map(port=>spawn(process.execPath,[main],
    {env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','inherit']}))
  t.after(()=>{children.forEach(c=>c.kill())})
  await Promise.all(children.map(c=>new Promise((resolve,reject)=>{
    c.stdout.once('data',resolve); c.once('exit',()=>reject(Error('Server did not start')))
  })))
  let turn=0
  return async(key:string,site='pier',card='A01')=>{
    const port=ports[turn++%ports.length]
    const res=await fetch(`http://127.0.0.1:${port}/api/reserve?site=${site}&card=${card}`,
      {method:'POST',headers:{'Idempotency-Key':key}})
    return {status:res.status,id:(await res.json()).id}
  }
}
async function ledger(site='pier',card='A01') {
  const {rows}=await admin.query(`SELECT available,
    (SELECT count(*)::int FROM bookings b WHERE b.site=s.site AND b.card_id=s.card_id) AS booked
    FROM stock s WHERE site=$1 AND card_id=$2`,[site,card])
  return rows[0]
}
const burst=(n:number,send:(i:number)=>Promise<{status:number,id:number}>)=>
  Promise.all(Array.from({length:n},(_,i)=>send(i)))

test('16 identical keys across two processes make one booking',async t=>{
  const reserve=await processes(t)
  const replies=await burst(16,()=>reserve('same'))
  assert.ok(replies.every(r=>r.status===200))
  assert.equal(new Set(replies.map(r=>r.id)).size,1)
  assert.deepEqual(await ledger(),{available:4,booked:1})
})

test('16 distinct keys across two processes sell exactly five units, and replays outlive the stock',async t=>{
  const reserve=await processes(t)
  const replies=await burst(16,i=>reserve('crew-'+i))
  assert.equal(replies.filter(r=>r.status===200).length,5)
  assert.equal(replies.filter(r=>r.status===409).length,11)
  assert.deepEqual(await ledger(),{available:0,booked:5})
  const winner=replies.findIndex(r=>r.status===200)
  assert.deepEqual(await reserve('crew-'+winner),replies[winner])
  const loser=replies.findIndex(r=>r.status===409)
  assert.equal((await reserve('crew-'+loser)).status,409)
  assert.deepEqual(await ledger(),{available:0,booked:5})
})

test('the same key is independent in another depot or card',async t=>{
  const reserve=await processes(t)
  const replies=[await reserve('k'),await reserve('k','ridge'),await reserve('k','pier','A02')]
  assert.ok(replies.every(r=>r.status===200))
  assert.equal(new Set(replies.map(r=>r.id)).size,3)
  for(const [site,card] of [['pier','A01'],['ridge','A01'],['pier','A02']])
    assert.deepEqual(await ledger(site,card),{available:4,booked:1})
})

test('a failed insert gives the unit back, and the same key can then succeed',async t=>{
  const reserve=await processes(t)
  await admin.query(`
    CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'forced failure'; END $$;
    CREATE TRIGGER refuse BEFORE INSERT ON bookings FOR EACH ROW WHEN (NEW.request_key='broken') EXECUTE FUNCTION refuse()`)
  // More failures than the pool has connections, so a leaked transaction would show up as a hang.
  const failed=await burst(16,()=>reserve('broken'))
  assert.ok(failed.every(r=>r.status===503))
  assert.deepEqual(await ledger(),{available:5,booked:0})
  await admin.query('DROP TRIGGER refuse ON bookings')
  assert.equal((await reserve('broken')).status,200)
  assert.deepEqual(await ledger(),{available:4,booked:1})
})

test('five units survive a mix of retries and competing crews',async t=>{
  const reserve=await processes(t)
  const replies=await burst(24,i=>reserve('crew-'+i%8))
  const byKey=Map.groupBy(replies,(_,i)=>i%8)
  let booked=0
  for(const group of byKey.values()) {
    // Every retry of one key gets the same outcome.
    assert.equal(new Set(group.map(r=>r.status+':'+r.id)).size,1)
    if(group[0].status===200) booked++
  }
  assert.equal(booked,5)
  assert.deepEqual(await ledger(),{available:0,booked:5})
})
