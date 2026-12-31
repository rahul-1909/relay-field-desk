import queries from '../data/queries.json' with {type:'json'}
import {catalog} from '../src/catalog.ts'
import {rank,answer} from '../src/search.ts'

import {ask} from '../src/rag.ts'
import {installed,models} from '../src/ollama.ts'

const rag=process.argv.includes('--rag')
if (rag) {
  const local=await installed()
  for(const [name,digest] of Object.entries(models)){
    if(local.get(name)!==digest) throw Error('Run rag:setup first')
  }
  console.log(models)
}
for (const split of ['dev','check']) {
  if(process.argv.includes('--dev') && split!=='dev') continue
  let total=0, rr=0, top=0, supported=0, refused=0, negatives=0
  for (const [group,q,id,phrase] of queries) {
    if (group!==split || !q) continue
    const cards=catalog('pier')
    const run=rag ? await ask('pier',q) : null
    const hits=run ? run.hits : rank(cards,q).slice(0,5)
    const result=run ? run.answer : answer(hits)
    if(run) console.log(JSON.stringify({q,answer:result,trace:run.trace}))
    const pos=hits.findIndex(h=>h.card.id===id)+1
    if (id) {
      total++
      if (pos) rr+=1/pos
      if (pos===1) top++
      const source=cards.find(c=>c.id===id)!
      if (result?.id===id && (!run || (run.answer?.text?.trim() && run.trace.sources.includes(id))) && source.body.includes(result.quote) && result.quote.includes(phrase!)) supported++
    } else {
      negatives++
      if (result===null) refused++
    }
    if (split==='dev') console.log(q,{expected:id,first:hits[0]?.card.id,answer:result?.id??null})
  }
  console.log({split,top1:top+'/'+total,mrr5:+(rr/total).toFixed(3),
    grounded:supported+'/'+total,abstained:refused+'/'+negatives})
}
