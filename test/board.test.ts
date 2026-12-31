import {test} from 'node:test'
import type {TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {createDesk} from '../src/server.ts'
import {catalog,provider} from '../src/catalog.ts'
import {limiter} from '../src/limit.ts'
import {disposableSchema} from './schema.ts'

const admin=await disposableSchema(`
  CREATE TABLE events (LIKE public.events) PARTITION BY LIST (period);
  CREATE TABLE events_11 PARTITION OF events FOR VALUES IN (11);
  CREATE TABLE events_12 PARTITION OF events FOR VALUES IN (12);`)

async function desk(t:TestContext,assets=provider()) {
  await admin.query('TRUNCATE events')
  const {server,stats}=createDesk(assets)
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.closeAllConnections();server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  return {stats,board:(site:string,signal?:AbortSignal)=>
    fetch('http://127.0.0.1:'+addr.port+'/api/board?site='+site,{signal})}
}
const add=(period:number,id:number,site:string,card:string,at:string)=>
  admin.query('INSERT INTO events VALUES ($1,$2,$3,$4,$5,$6)',[period,id,site,card,at,''])

test('counts are live, batch 12 only, and ties go to the highest event id',async t=>{
  const {board}=await desk(t)
  await add(11,900,'pier','A01','2026-01-01T00:00:00Z')
  await add(12,7,'pier','A01','2025-06-02T00:00:00Z')
  await add(12,5,'pier','A01','2025-06-02T00:00:00Z')
  await add(12,99,'pier','A01','2025-06-01T00:00:00Z')
  await add(12,50,'ridge','A01','2025-06-03T00:00:00Z')
  const {items}=await (await board('pier')).json()
  assert.deepEqual(items.map((i:any)=>i.id),catalog('pier').map(c=>c.id))
  assert.deepEqual(items[0],{...catalog('pier')[0],shelf:'pier-01',inspections:3,latest:7})
  // A card nobody has inspected still appears.
  assert.deepEqual(items[1],{...catalog('pier')[1],shelf:'pier-02',inspections:0,latest:null})
  await add(12,100,'pier','A01','2025-06-04T00:00:00Z')
  const again=(await (await board('pier')).json()).items[0]
  assert.deepEqual([again.inspections,again.latest],[4,100])
})

test('concurrent boards share eight provider slots without a rejection',async t=>{
  const {board,stats}=await desk(t)
  const replies=await Promise.all(Array.from({length:6},(_,i)=>board(i%2?'pier':'ridge')))
  assert.ok(replies.every(r=>r.status===200))
  assert.deepEqual(stats(),{active:0,peak:8,calls:6*24,rejected:0})
})

test('one provider failure fails its own board, stops its queue and frees the slots',async t=>{
  const real=provider()
  let broken=true
  const {board,stats}=await desk(t,{...real,fetch:async card=>{
    const item=await real.fetch(card)
    if(broken && card.site==='pier' && card.id==='A03') throw Error('asset service down')
    return item
  }})
  const [pier,ridge]=await Promise.all([board('pier'),board('ridge')])
  assert.equal(pier.status,503)
  assert.equal(ridge.status,200)
  assert.ok(stats().calls<48,'queued calls for the failed board are dropped')
  broken=false
  assert.equal((await board('pier')).status,200)
  assert.equal(stats().active,0)
  assert.equal(stats().rejected,0)
})

test('a board abandoned by its browser stops calling the provider',async t=>{
  const {board,stats}=await desk(t)
  const gone=new AbortController()
  const request=board('pier',gone.signal)
  await wait(30)
  gone.abort()
  await assert.rejects(request)
  await wait(150)
  assert.ok(stats().calls<=16,'made '+stats().calls+' calls')
  assert.equal(stats().active,0)
})

test('limiter keeps arrival order and survives synchronous and asynchronous failures',async()=>{
  const run=limiter(2)
  const {signal}=new AbortController()
  const started:number[]=[]
  let active=0,peak=0
  const results=await Promise.allSettled(Array.from({length:9},(_,i)=>run(()=>{
    started.push(i)
    if(i===1) throw Error('sync')
    return (async()=>{
      peak=Math.max(peak,++active)
      await wait(2)
      active--
      if(i===4) throw Error('async')
      return i
    })()
  },signal)))
  assert.deepEqual(started,[0,1,2,3,4,5,6,7,8])
  assert.equal(peak,2)
  assert.deepEqual(results.map(r=>r.status==='fulfilled'),[true,false,true,true,false,true,true,true,true])
})
