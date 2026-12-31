import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installed,models} from '../src/ollama.ts'
import {db} from '../src/database.ts'

const root='http://127.0.0.1:3000/api/'
test('model digests, vector dimensions and index coverage',async()=>{
  const local=await installed()
  for(const [name,digest] of Object.entries(models)) assert.equal(local.get(name),digest)
  const {rows}=await db.query('SELECT site,count(*)::int AS n FROM notes WHERE vector_dims(embedding)=768 GROUP BY site ORDER BY site')
  assert.deepEqual(rows,[{site:'pier',n:24},{site:'ridge',n:24}])
  assert.equal((await (await fetch(root+'rag/status')).json()).ready,true)
})
test('both depots use real embeddings, scoped results and local generation',async()=>{
  for(const site of ['pier','ridge']){
    const response=await fetch(root+'ask?site='+site+'&q=camera%20battery%20recharge')
    assert.equal(response.status,200)
    const {hits,trace,answer}=await response.json()
    assert.equal(hits.length,5)
    for(const hit of hits){
      assert.equal(hit.card.site,site)
      assert.ok(Number.isFinite(hit.similarity))
    }
    assert.ok(trace.outputTokens>0)
    console.log({site,trace,answer})
  }
})
