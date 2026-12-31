import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createDesk} from '../src/server.ts'
import {catalog} from '../src/catalog.ts'
import {rank} from '../src/search.ts'

test('manual identifiers are local to each site',()=>{
  assert.equal(catalog('pier').length,24)
  assert.notEqual(catalog('pier')[1].body,catalog('ridge')[1].body)
})
test('specific query retrieves its source',()=>{
  assert.equal(rank(catalog('pier'),'orange crate')[0].card.id,'A17')
})
test('HTTP contracts',async t=>{
  const {server}=createDesk()
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const get=(path:string)=>fetch('http://127.0.0.1:'+addr.port+'/api/'+path)
  assert.equal((await get('search?site=pier&q=%20')).status,400)
  assert.equal((await get('ask?site=pier&q=%20')).status,400)
  assert.equal((await get('ask?site=other&q=radio')).status,400)
  assert.equal((await get('board?site=other')).status,400)
  const search=await (await get('search?site=pier&q=orange%20crate')).json()
  assert.equal(search.hits[0].card.id,'A17')
  const board=await (await get('board?site=ridge')).json()
  assert.equal(board.items.length,24)
  assert.equal(board.items[0].inspections,14000)
  assert.equal(board.items[0].shelf,'ridge-01')
})
