// Needs the rag profile. Runs the real models on questions that are not in the supplied evaluation.
import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import cases from '../data/evidence-cases.json' with {type:'json'}
import {ask} from '../src/rag.ts'
import {catalog} from '../src/catalog.ts'
import type {Site} from '../src/catalog.ts'
import {db} from '../src/database.ts'

after(()=>db.end())
const results=[]
for(const [site,question,id,phrase] of cases) {
  const {answer,trace}=await ask(site as Site,question!)
  console.log(JSON.stringify({site,question,expected:id,answer,trace}))
  results.push({site,question,id,phrase,answer})
}
test('every quote is copied exactly from a note at the depot that was asked',()=>{
  for(const {site,answer} of results) if(answer)
    assert.ok(catalog(site as Site).find(c=>c.id===answer.id)?.body.includes(answer.quote))
})
test('questions the notes do not answer return null',()=>{
  assert.deepEqual(results.filter(r=>!r.id && r.answer).map(r=>r.question),[])
})
test('answers cite the expected evidence, including second sentences',()=>{
  const wrong=results.filter(r=>r.id && r.answer && !(r.answer.id===r.id && r.answer.quote.includes(r.phrase!)))
  assert.deepEqual(wrong,[])
  const answered=results.filter(r=>r.id && r.answer).map(r=>r.question)
  assert.ok(answered.includes('what does a solid green light mean'))
  assert.ok(answered.includes('how many minutes to recharge a camera battery'))
  console.log('answered',answered.length,'of',results.filter(r=>r.id).length)
})
