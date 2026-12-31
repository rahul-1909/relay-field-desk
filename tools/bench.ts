import {createDesk} from '../src/server.ts'
import {catalog} from '../src/catalog.ts'
import {once} from 'node:events'
import {isDeepStrictEqual} from 'node:util'

const count = Number(process.env.REQUESTS ?? 12)
const workers = Number(process.env.CONCURRENCY ?? 4)
if (![count,workers].every(Number.isSafeInteger) || workers<1 || count<workers || workers>64 || count>10000)
  throw Error('Require 1 <= CONCURRENCY <= REQUESTS <= 10000 and at most 64 workers')
const {server,stats} = createDesk()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const address = server.address()
if (!address || typeof address === 'string') throw Error()
const root = 'http://127.0.0.1:'+address.port
const times:number[]=[]
let next=0, failures=0
async function run() {
  while (next<count) {
    const site = next++%2 ? 'pier':'ridge'
    const expected = catalog(site).map((c,i)=>({...c,latest:12096000-(site==='pier'?48:24)+i+1,inspections:site==='pier'?28000:14000,shelf:site+'-'+c.id.slice(1)}))
    const start = performance.now()
    try {
      const res = await fetch(root+'/api/board?site='+site,{signal:AbortSignal.timeout(120000)})
      const data = await res.json()
      if (!res.ok || !isDeepStrictEqual(data.items,expected)) throw Error()
    } catch { failures++ }
    times.push(performance.now()-start)
  }
}
const start=performance.now()
await Promise.all(Array.from({length:workers},run))
const elapsed=performance.now()-start
server.close()
times.sort((a,b)=>a-b)
const percentile=(p:number)=>Math.round(times[Math.ceil(p*count)-1])
console.log({count,workers,failures,p50_ms:percentile(.5),p95_ms:percentile(.95),
  valid_per_second:+((count-failures)*1000/elapsed).toFixed(2),provider:stats()})
if (failures || stats().rejected || stats().calls!==count*24) process.exitCode=1
