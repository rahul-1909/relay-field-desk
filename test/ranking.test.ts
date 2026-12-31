import {test} from 'node:test'
import assert from 'node:assert/strict'
import {order} from '../src/rag.ts'
import {coverage,terms} from '../src/lexical.ts'
import {catalog} from '../src/catalog.ts'

const pier=catalog('pier')
const note=(id:string,title:string,body:string,similarity:number)=>({id,title,body,site:'pier' as const,similarity})
const first=(query:string)=>{
  const scores=coverage(pier,query)
  return pier[scores.indexOf(Math.max(...scores))].id
}

test('grammar shared with a question does not outrank a closer meaning',()=>{
  const hits=order([
    note('N1','Radio / Travel','Return all units to reception.',.65),
    note('N2','Print / Power','Go to the show when it is over.',.55)
  ],'where should the walkie talkies go when it is over')
  assert.equal(hits[0].card.id,'N1')
})

test('an exact term separates notes with similar meanings',()=>{
  const hits=order([
    note('N1','Display / Setup','Connect the projector before switching it on.',.62),
    note('N2','Display / Setup','Connect the projector to HDMI input two.',.6)
  ],'hdmi')
  assert.equal(hits[0].card.id,'N2')
})

test('short forms and word endings match, but only from the start of a word',()=>{
  assert.equal(first('pairing a mic'),'A05')
  assert.equal(first('spare batteries'),'A01')
  // The starter found "ear" inside "clear".
  assert.ok(coverage(pier,'ear').every(score=>score===0))
})

test('rare words count for more, and unknown words keep the score below 1',()=>{
  const camera=pier.findIndex(c=>c.id==='A03'), pouch=pier.findIndex(c=>c.id==='A01')
  const scores=coverage(pier,'pouch lens camera')
  assert.ok(scores[pouch]<1 && scores[camera]<1)
  const rare=coverage(pier,'pouch camera')
  assert.ok(rare[pouch]>rare[camera])
  assert.ok(Math.max(...coverage(pier,'camera insurance'))<1)
})

test('a question with nothing but grammar leaves the vector order alone',()=>{
  assert.deepEqual(terms('What is it?'),[])
  const hits=order([note('N1','A','What is it.',.5),note('N2','B','Other.',.6)],'what is it')
  assert.deepEqual(hits.map(h=>h.card.id),['N2','N1'])
  assert.ok(hits.every(h=>Number.isFinite(h.score)))
})
