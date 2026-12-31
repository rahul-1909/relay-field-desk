import {test} from 'node:test'
import type {TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createDesk} from '../src/server.ts'
import {disposableSchema} from './schema.ts'

const admin=await disposableSchema(`
  CREATE TABLE events (LIKE public.events INCLUDING ALL) PARTITION BY LIST (period);
  CREATE TABLE events_1 PARTITION OF events FOR VALUES IN (1);
  CREATE TABLE events_2 PARTITION OF events FOR VALUES IN (2);`)

async function start(t:TestContext) {
  await admin.query('TRUNCATE events')
  const {server}=createDesk()
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  return (site:string,before?:string|null)=>fetch('http://127.0.0.1:'+addr.port+'/api/history?'
    +new URLSearchParams({site,...before==null?{}:{before}}))
}
const add=(site:string,id:number,at:string,period=1)=>
  admin.query('INSERT INTO events VALUES ($1,$2,$3,$4,$5,$6)',[period,id,site,'A01',at,'Inspection '+id])
const ids=(page:any)=>page.items.map((r:any)=>r.event_id)

async function walk(get:Awaited<ReturnType<typeof start>>,site:string) {
  const pages:any[]=[]
  let next:string|null=null
  do {
    const res=await get(site,next)
    assert.equal(res.status,200)
    pages.push(await res.json())
    next=pages.at(-1).next
  } while(next!==null && pages.length<10)
  return pages
}

test('45 tied timestamps across batches page without gaps, for both depots',async t=>{
  const get=await start(t)
  for(let id=1;id<=45;id++) {
    await add('pier',id,'2025-03-01T00:00:00Z',id%2+1)
    await add('ridge',100+id,'2025-03-01T00:00:00Z',id%2+1)
  }
  for(const [site,offset] of [['pier',0],['ridge',100]] as const) {
    const pages=await walk(get,site)
    assert.deepEqual(pages.map(p=>p.items.length),[20,20,5])
    assert.deepEqual(pages.flatMap(ids),Array.from({length:45},(_,i)=>offset+45-i))
    assert.deepEqual(Object.keys(pages[0].items[0]).sort(),['card_id','detail','event_id','recorded_at'])
  }
})

test('timestamp is compared before event id',async t=>{
  const get=await start(t)
  await add('pier',1,'2025-03-03T00:00:00Z')
  await add('pier',3,'2025-03-01T00:00:00Z')
  await add('pier',2,'2025-03-02T00:00:00Z')
  assert.deepEqual(ids(await (await get('pier')).json()),[1,2,3])
})

test('rows less than a millisecond apart are not skipped at a page boundary',async t=>{
  // JavaScript dates stop at milliseconds, so a cursor built from one loses these rows.
  const get=await start(t)
  for(let id=1;id<=25;id++) await add('pier',id,'2025-03-01T00:00:00.1230'+String(id).padStart(2,'0')+'Z')
  assert.deepEqual((await walk(get,'pier')).flatMap(ids),Array.from({length:25},(_,i)=>25-i))
})

test('empty, exactly full and one-over pages end with null',async t=>{
  const get=await start(t)
  assert.deepEqual(await (await get('pier')).json(),{items:[],next:null})
  for(let id=1;id<=20;id++) await add('pier',id,'2025-03-01T00:00:00Z')
  const full=await (await get('pier')).json()
  assert.equal(full.items.length,20)
  assert.equal(full.next,null)
  await add('pier',21,'2025-03-01T00:00:00Z')
  assert.deepEqual((await walk(get,'pier')).map(p=>p.items.length),[20,1])
})

test('a newer insert between pages neither repeats nor hides older rows',async t=>{
  const get=await start(t)
  for(let id=1;id<=30;id++) await add('pier',id,'2025-03-01T00:00:00Z')
  const first=await (await get('pier')).json()
  await add('pier',31,'2025-03-01T00:00:00Z')
  await add('pier',32,'2025-03-02T00:00:00Z')
  const second=await (await get('pier',first.next)).json()
  assert.deepEqual([...ids(first),...ids(second)],Array.from({length:30},(_,i)=>30-i))
})

test('malformed cursors return 400',async t=>{
  const get=await start(t)
  for(const token of ['','null','x','1_','_1','1_2_3',' 1_2','1.5_2','1_2x','2025-03-01T00:00:00.000Z',
    '9999999999999999_1','1_2147483648',"1_1' OR 1=1"])
    assert.equal((await get('pier',token)).status,400,JSON.stringify(token))
})
