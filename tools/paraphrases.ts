import questions from '../data/paraphrases.json' with {type:'json'}
import {retrieve} from '../src/rag.ts'

let first=0, reciprocal=0
for(const [query,expected] of questions) {
  const hits=await retrieve('pier',query)
  const position=hits.findIndex(hit=>hit.card.id===expected)+1
  if(position===1) first++
  if(position) reciprocal+=1/position
  console.log({query,expected,returned:hits.map(hit=>hit.card.id)})
}
console.log({top1:first+'/'+questions.length,mrr5:+(reciprocal/questions.length).toFixed(3)})
