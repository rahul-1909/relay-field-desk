import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createDesk} from '../src/server.ts'

test('search returns only notes that match, and no quick answer when none do',async t=>{
  const {server}=createDesk()
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const search=async(q:string)=>
    (await fetch('http://127.0.0.1:'+addr.port+'/api/search?'+new URLSearchParams({site:'ridge',q}))).json()
  assert.deepEqual(await search('zzzz'),{hits:[],answer:null})
  const crate=await search('orange crate')
  assert.deepEqual(crate.hits.map((h:any)=>h.card.id),['A17'])
  assert.equal(crate.answer.id,'A17')
})
