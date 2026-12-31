import {test} from 'node:test'
import type {TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createDesk} from '../src/server.ts'
import {catalog} from '../src/catalog.ts'
import {searchCache} from '../src/cache.ts'

async function desk(t:TestContext) {
  const {server,cache}=createDesk()
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const search=async (site:string,q:string)=>{
    const res=await fetch('http://127.0.0.1:'+addr.port+'/api/search?'+new URLSearchParams({site,q}))
    assert.equal(res.status,200)
    return res.json()
  }
  return {search,cache}
}

// Every card, and the quote, must come from the depot that was asked about.
function belongsTo(site:'pier'|'ridge',data:any) {
  const cards=catalog(site)
  assert.ok(data.hits.length)
  for(const {card} of data.hits) assert.deepEqual(card,cards.find(c=>c.id===card.id))
  assert.ok(cards.find(c=>c.id===data.answer.id)!.body.includes(data.answer.quote))
}

for(const [first,second] of [['pier','ridge'],['ridge','pier']] as const)
  test(`switching ${first} to ${second} keeps cards and answer local`,async t=>{
    const {search}=await desk(t)
    const before=await search(first,'silver dock')
    const after=await search(second,'silver dock')
    belongsTo(first,before)
    belongsTo(second,after)
    belongsTo(first,await search(first,'silver dock'))
  })

test('interleaved depot requests stay separate',async t=>{
  const {search}=await desk(t)
  const sites=Array.from({length:20},(_,i)=>i%2?'pier':'ridge' as const)
  const replies=await Promise.all(sites.map(site=>search(site,'camera battery')))
  replies.forEach((data,i)=>belongsTo(sites[i] as 'pier'|'ridge',data))
})

test('outer whitespace and case reuse an entry, but only within a depot',async t=>{
  const {search,cache}=await desk(t)
  const original=await search('pier','Silver Dock')
  assert.deepEqual(await search('pier','  silver dock '),original)
  assert.deepEqual(await search('pier','SILVER DOCK'),original)
  assert.deepEqual(cache(),{size:1,hits:2,misses:1})
  await search('ridge','silver dock')
  assert.deepEqual(cache(),{size:2,hits:2,misses:2})
  // Inner whitespace is not in the equivalence rule, so it gets its own entry.
  await search('pier','silver  dock')
  assert.equal(cache().size,3)
})

test('the server keeps at most 64 entries across both depots',async t=>{
  const {search,cache}=await desk(t)
  await Promise.all(Array.from({length:70},(_,i)=>search(i%2?'pier':'ridge','radio '+i)))
  assert.equal(cache().size,64)
})

test('eviction removes the least recently used entry, not the oldest',()=>{
  const cache=searchCache<string>(2)
  let computed=0
  const get=(site:'pier'|'ridge',q:string)=>cache.get(site,q,()=>{computed++;return site+q})
  get('pier','a'); get('ridge','a')
  get('pier','a')            // pier/a is now the most recent
  get('pier','b')            // evicts ridge/a
  assert.equal(computed,3)
  assert.equal(get('pier','a'),'piera')
  assert.equal(computed,3)
  assert.equal(get('ridge','a'),'ridgea')
  assert.equal(computed,4)
  assert.equal(cache.stats().size,2)
})

test('a failed computation is not cached',()=>{
  const cache=searchCache<string>()
  assert.throws(()=>cache.get('pier','a',()=>{throw Error('no')}))
  assert.equal(cache.get('pier','a',()=>'ok'),'ok')
})
