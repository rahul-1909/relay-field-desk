import {catalog} from '../src/catalog.ts'
import {db} from '../src/database.ts'
import {installed,models,embed} from '../src/ollama.ts'

for (const [model,digest] of Object.entries(models)) {
  if (!(await installed()).has(model)) {
    console.log('Downloading',model)
    const res=await fetch('http://ollama:11434/api/pull',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,stream:true})
    })
    if(!res.ok || !res.body) throw Error(await res.text())
    let pending='',last=''
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      pending+=chunk
      const lines=pending.split('\n')
      pending=lines.pop()!
      for(const line of lines.filter(Boolean)){
        const step=JSON.parse(line)
        if(step.error) throw Error(step.error)
        const progress=step.total ? ' '+Math.floor(10*(step.completed??0)/step.total)*10+'%' : ''
        if(step.status+progress!==last) console.log(last=step.status+progress)
      }
    }
  }
  const actual=(await installed()).get(model)
  if(actual!==digest) throw Error('Model mismatch: '+model+' '+actual+' expected '+digest)
  console.log(model,actual)
}

const cards=[...catalog('pier'),...catalog('ridge')]
const vectors=await embed(cards.map(c=>'search_document: '+c.title+' '+c.body))
const client=await db.connect()
try {
  await client.query('BEGIN')
  await client.query(`CREATE EXTENSION IF NOT EXISTS vector;
    CREATE TABLE IF NOT EXISTS notes (
      site text, id text, title text NOT NULL, body text NOT NULL,
      embedding vector(768) NOT NULL, PRIMARY KEY(site,id)
    );
    DELETE FROM notes`)
  for (const [i,c] of cards.entries()) {
    await client.query('INSERT INTO notes(site,id,title,body,embedding) VALUES ($1,$2,$3,$4,$5)',
      [c.site,c.id,c.title,c.body,JSON.stringify(vectors[i])])
  }
  await client.query('COMMIT')
  console.log('Indexed',cards.length,'notes. Open Relay and select Ask locally.')
} catch(error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  client.release()
  await db.end()
}
