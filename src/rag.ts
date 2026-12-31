import type {Site,Card} from './catalog.ts'
import {db} from './database.ts'
import {call,embed,encoder,generator} from './ollama.ts'
import {coverage} from './lexical.ts'
import {sentences,verify} from './evidence.ts'

type Note = Card & {similarity:number}

// Meaning leads and shared words adjust. Similarities within a depot differ by about 0.1,
// so a larger weight would let shared words overrule the embedding.
const lexicalWeight = 0.1

export function order(notes:Note[],query:string) {
  const shared=coverage(notes,query)
  return notes.map(({similarity,...card},i)=>(
    {card:card as Card,similarity,lexical:shared[i],score:similarity+lexicalWeight*shared[i]}
  )).sort((a,b)=>b.score-a.score)
}

export async function retrieve(site:Site,query:string,signal?:AbortSignal) {
  const [vector]=await embed(['search_query: '+query],signal)
  // Wide enough for every note in a depot today, so word rarity is measured across the depot.
  const {rows}=await db.query(`
    SELECT site,id,title,body,1-(embedding <=> $2::vector) AS similarity
    FROM notes WHERE site=$1 ORDER BY embedding <=> $2::vector,id LIMIT 50
  `,[site,JSON.stringify(vector)])
  if(!rows.length) throw Error('No notes indexed')
  return order(rows,query).slice(0,5)
}

const settings={temperature:0,seed:7,num_ctx:2048}
const judgeRule='Decide whether a field note states the answer to a question. '
  +'A note on the same topic that leaves out the requested fact does not. Reply Yes or No.'
const judgePrompt=(title:string,sentence:string,question:string)=>
  `Note: ${title}. ${sentence}\nQuestion: ${question}\nDoes the note state the answer? `
// Invented equipment, so the examples cannot give away an answer from the real notes.
const judgeExamples=[
  ['Tent / Travel','Fold the tent into the red sack.','tent bag colour','Yes'],
  ['Tent / Travel','Fold the tent into the red sack.','tent price','No'],
  ['Rope / Safety','A long buzz means the rope is loose.','what does the rope buzzer mean','Yes'],
  ['Rope / Safety','A long buzz means the rope is loose.','how old is the rope','No']
].map(([title,sentence,question,reply])=>judgePrompt(title,sentence,question)+reply+'\n\n').join('')

type Token={token:string,logprob:number}
// How much likelier the model finds "Yes" than "No", as a difference in log probability.
async function support(card:Card,sentence:string,question:string,signal?:AbortSignal) {
  const output=await call('generate',{
    model:generator,stream:false,options:{...settings,num_predict:1},logprobs:true,top_logprobs:20,
    system:judgeRule,prompt:judgeExamples+judgePrompt(card.title,sentence,question)
  },undefined,signal)
  const tokens:Token[]|undefined=output.logprobs?.[0]?.top_logprobs
  if(!tokens) throw Error('Ollama returned no token probabilities')
  const likelihood=(word:string)=>Math.max(-20,
    ...tokens.filter(t=>t.token.trim().toLowerCase()===word).map(t=>t.logprob))
  return likelihood('yes')-likelihood('no')
}

// The signal stops the remaining model calls once nobody is waiting for the answer.
export async function ask(site:Site,query:string,signal?:AbortSignal) {
  const start=performance.now()
  const hits=await retrieve(site,query,signal)
  const retrieved=performance.now()
  const context=hits.slice(0,2).map(h=>h.card)
  const question=query.replace(/\s+/g,' ')
  // Judge one sentence at a time. Asked for everything at once, this small model often picks the right
  // sentence but leaves the answer blank, or answers from a note that is only on the same topic.
  const candidates=[]
  let outputTokens=0
  for(const card of context) for(const sentence of sentences(card.body)) {
    candidates.push({card,sentence,support:await support(card,sentence,question,signal)})
    outputTokens++
  }
  const best=candidates.reduce((a,b)=>b.support>a.support?b:a)
  let result:ReturnType<typeof verify>={refused:'no sentence states the answer'}
  if(best.support>0) {
    const output=await call('generate',{
      model:generator,stream:false,options:{...settings,num_predict:60},
      system:'Answer the question in one short sentence. Use only facts and words from the note. Do not add anything else.',
      prompt:`Note: ${best.sentence}\nQuestion: ${question}\nAnswer:`
    },undefined,signal)
    outputTokens+=output.eval_count
    result=verify({id:best.card.id,quote:best.sentence,answer:output.response},context,question)
  }
  return {hits,answer:'answer' in result?result.answer:null,
    trace:{encoder,generator,sources:context.map(c=>c.id),
      support:+best.support.toFixed(2),refused:'refused' in result?result.refused:null,
      retrievalMs:Math.round(retrieved-start),generationMs:Math.round(performance.now()-retrieved),outputTokens}}
}
