// Compares the starter's ranking, vector similarity alone and the current ranking on the same real embeddings.
import queries from '../data/queries.json' with {type:'json'}
import paraphrases from '../data/paraphrases.json' with {type:'json'}
import cases from '../data/ranking-cases.json' with {type:'json'}
import {db} from '../src/database.ts'
import {embed} from '../src/ollama.ts'
import {order} from '../src/rag.ts'
import {rank} from '../src/search.ts'

type Case=[site:string,query:string,expected:string]
const split=(name:string)=>queries.filter(q=>q[0]===name && q[2]).map(([,q,id])=>['pier',q,id] as Case)
// Every word that only one Pier note contains, as a stand-in for crews typing an exact term.
const {rows:pier}=await db.query("SELECT id,title||' '||body AS text FROM notes WHERE site='pier' ORDER BY id")
const owners=new Map<string,string[]>()
for(const {id,text} of pier)
  for(const word of new Set<string>(text.toLowerCase().match(/[a-z0-9]{4,}/g))) owners.set(word,[...owners.get(word)??[],id])
const sets:Record<string,Case[]>={
  dev:split('dev'),
  paraphrases:paraphrases.map(([q,id])=>['pier',q,id]),
  'new cases':cases as Case[],
  'exact terms':[...owners].filter(([,ids])=>ids.length===1).map(([word,[id]])=>['pier',word,id])
}
// Leave the held-out split for the final comparison.
if(!process.argv.includes('--dev')) sets.check=split('check')

type Row=Parameters<typeof order>[0][number]
const variants:Record<string,(rows:Row[],q:string)=>string[]>={
  starter:(rows,q)=>rows.slice(0,12).map(r=>({id:r.id,score:r.similarity+rank([r],q)[0].score}))
    .sort((a,b)=>b.score-a.score).map(r=>r.id),
  'vector only':rows=>rows.map(r=>r.id),
  current:(rows,q)=>order(rows,q).map(h=>h.card.id)
}
const table:Record<string,Record<string,string>>={}
for(const [name,set] of Object.entries(sets)) {
  const vectors=await embed(set.map(([,q])=>'search_query: '+q))
  const score=Object.fromEntries(Object.keys(variants).map(v=>[v,{top:0,rr:0}]))
  for(const [i,[site,q,expected]] of set.entries()) {
    const {rows}=await db.query(`SELECT site,id,title,body,1-(embedding <=> $2::vector) AS similarity
      FROM notes WHERE site=$1 ORDER BY embedding <=> $2::vector,id`,[site,JSON.stringify(vectors[i])])
    for(const [variant,run] of Object.entries(variants)) {
      const position=run(rows,q).slice(0,5).indexOf(expected)+1
      if(position===1) score[variant].top++
      else if(name!=='exact terms') console.log(`${variant} / ${name}: "${q}" expected ${expected}, found at ${position||'none'}`)
      if(position) score[variant].rr+=1/position
    }
  }
  for(const [variant,{top,rr}] of Object.entries(score))
    (table[variant]??={})[name]=`${top}/${set.length}, MRR ${(rr/set.length).toFixed(3)}`
}
console.table(table)
await db.end()
