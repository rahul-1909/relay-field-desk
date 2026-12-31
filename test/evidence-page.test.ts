import {test} from 'node:test'
import assert from 'node:assert/strict'
import {open,board} from './page.ts'

const dock={id:'A02',title:'Camera / Power',site:'pier',body:'Recharge for 90 minutes. A solid green light means ready.'}
const lens={id:'A03',title:'Camera / Cleaning',site:'pier',body:'Avoid sprays.'}
const reply=(answer:unknown,cards=[lens,dock])=>({hits:cards.map(card=>({card,score:1})),answer})
const answer={id:'A02',quote:'A solid green light means ready.',text:'It is ready.'}

async function asked(data:unknown,depot='pier') {
  const p=await open()
  await p.calls[0].reply(board())
  if(depot!=='pier') { p.depot(depot); await p.calls[1].reply(board()) }
  p.$('#query').value='green light'
  p.$('#ask').click()
  assert.equal(p.calls.at(-1)!.path,'/api/ask')
  await p.calls.at(-1)!.reply(data)
  return p
}

test('the source button moves focus to the cited note and its marked quote',async()=>{
  const p=await asked(reply(answer))
  assert.equal(p.$('aside p').textContent,'It is ready.')
  assert.match(p.status(),/Answer from A02$/)
  assert.equal(p.$('#source').tagName,'BUTTON')
  assert.ok(p.$('#source').textContent.includes(answer.quote))
  p.$('#source').click()
  const focused=p.document.activeElement!
  assert.match(focused.querySelector('small')!.textContent!,/A02/)
  assert.equal(focused.querySelector('mark')!.textContent,answer.quote)
  assert.equal(focused.querySelector('p')!.textContent,dock.body,'marking does not change the note')
  assert.equal(p.document.querySelectorAll('mark').length,1)
})

test('no answer shows the fallback together with the closest notes',async()=>{
  const p=await asked(reply(null))
  assert.equal(p.$('aside').hidden,false)
  assert.equal(p.$('aside small').textContent,'NO SUPPORTED ANSWER')
  assert.match(p.$('aside p').textContent,/Pier notes do not clearly answer this/)
  assert.ok(p.$('#source').hidden)
  assert.equal(p.titles().length,2)
  assert.match(p.status(),/No supported answer$/)
})

test('an answer citing another depot, a missing note or an altered quote is not shown',async()=>{
  for(const [data,depot] of [
    [reply(answer),'ridge'],
    [reply({...answer,id:'A09'}),'pier'],
    [reply({...answer,quote:'A solid red light means ready.'}),'pier'],
    [reply({...answer,quote:''}),'pier']
  ] as const) {
    const p=await asked(data,depot)
    assert.equal(p.$('aside small').textContent,'NO SUPPORTED ANSWER')
    assert.ok(!p.$('aside').textContent.includes('It is ready.'))
    assert.ok(p.$('#source').hidden)
  }
})

test('changing depot clears the previous answer, quote and source at once',async()=>{
  const p=await asked(reply(answer))
  p.depot('ridge')
  assert.ok(p.$('aside').hidden)
  assert.equal(p.document.querySelectorAll('mark').length,0)
  await p.calls.at(-1)!.reply({hits:[{card:{...dock,site:'ridge'},score:1}],answer:{id:'A02',quote:'Recharge'}})
  assert.equal(p.$('aside small').textContent,'QUICK ANSWER')
  assert.ok(p.$('#source').hidden)
  assert.equal(p.document.querySelectorAll('mark').length,0)
})
