import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verify,sentences} from '../src/evidence.ts'
import {catalog} from '../src/catalog.ts'

const pier=catalog('pier'), ridge=catalog('ridge')
const pick=(cards:typeof pier,...ids:string[])=>cards.filter(c=>ids.includes(c.id))
const refused=(result:ReturnType<typeof verify>)=>'refused' in result ? result.refused : 'accepted'
const charge={id:'A02',quote:'Recharge the camera battery for 90 minutes using the silver dock.',answer:'Charge it for 90 minutes.'}

test('a supported answer keeps its exact quote and source',()=>{
  assert.deepEqual(verify(charge,pick(pier,'A02'),'camera battery time'),
    {answer:{id:'A02',quote:charge.quote,text:charge.answer}})
})

test('evidence can be the second sentence',()=>{
  const reply={id:'A02',quote:'A solid green light means ready.',answer:'It means ready.'}
  assert.equal(refused(verify(reply,pick(pier,'A02'),'what does a green light mean')),'accepted')
  assert.deepEqual(sentences(pier[1].body)[1],reply.quote)
})

test('a citation from the other depot is refused',()=>{
  // Ridge has its own A02, with 65 minutes and a teal dock.
  assert.match(refused(verify(charge,pick(ridge,'A02'),'camera battery time')),/quote is not/)
  assert.match(refused(verify(charge,pick(ridge,'A03'),'camera battery time')),/not shown/)
})

test('changed, joined or trivial quotes are refused',()=>{
  for(const quote of ['Recharge the camera battery for 95 minutes using the silver dock.','the',
    'silver dock. A solid green light'])
    assert.match(refused(verify({...charge,quote},pick(pier,'A02'),'camera battery time')),/quote is not/)
})

test('claims missing from the quote are refused even when the quote is real',()=>{
  const say=(answer:string,question='camera battery time')=>refused(verify({...charge,answer},pick(pier,'A02'),question))
  assert.match(say('Charge it for 65 minutes.'),/unsupported: 65/)
  assert.match(say('Charge it for 90 minutes after a long trip.'),/unsupported: .*trip/)
  // A number in the question is not evidence for the same number in the answer.
  assert.match(say('Charge it for 45 minutes.','is 45 minutes enough'),/unsupported: 45/)
})

test('number words and digits are the same claim',()=>{
  const reply={id:'A05',quote:'Hold the microphone link button for six seconds to pair the receiver.',answer:'Hold the link button for 6 seconds.'}
  assert.equal(refused(verify(reply,pick(pier,'A05'),'pair a mic')),'accepted')
})

test('dropping or adding a negation is refused',()=>{
  const lens={id:'A03',quote:'Avoid sprays.',answer:'Use sprays.'}
  assert.match(refused(verify(lens,pick(pier,'A03'),'sprays on the lens')),/negation/)
  assert.equal(refused(verify({...lens,answer:'No, avoid sprays.'},pick(pier,'A03'),'sprays on the lens')),'accepted')
  assert.match(refused(verify({...charge,answer:'Do not charge it for 90 minutes.'},pick(pier,'A02'),'charge')),/negation/)
})

test('plain rewording is not mistaken for a new claim',()=>{
  const say=(answer:string)=>refused(verify({...charge,answer},pick(pier,'A02'),'how long to charge a camera battery'))
  assert.equal(say("The camera's battery needs to be charged for 90 minutes using the silver dock."),'accepted')
})

test('empty fields are a refusal, not an answer',()=>{
  for(const field of ['id','quote','answer'])
    assert.equal(refused(verify({...charge,[field]:''},pick(pier,'A02'),'camera')),'model declined')
})
