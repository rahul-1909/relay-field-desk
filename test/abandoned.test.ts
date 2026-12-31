import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {createDesk} from '../src/server.ts'

test('leaving before a local answer arrives stops the model call',async t=>{
  const real=globalThis.fetch
  const model:{started?:()=>void,signal?:AbortSignal}={}
  const started=new Promise<void>(resolve=>{model.started=resolve})
  // Stands in for Ollama only: it never answers, but honours cancellation.
  globalThis.fetch=((url:string,options:RequestInit)=>{
    if(!String(url).startsWith('http://ollama')) return real(url,options)
    model.signal=options.signal!
    model.started!()
    return new Promise((_,reject)=>options.signal!.addEventListener('abort',()=>reject(options.signal!.reason)))
  }) as typeof fetch
  t.after(()=>{globalThis.fetch=real})
  const {server}=createDesk()
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close()})
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const leave=new AbortController()
  const request=real('http://127.0.0.1:'+addr.port+'/api/ask?site=pier&q=radio',{signal:leave.signal})
  await started
  assert.equal(model.signal!.aborted,false)
  leave.abort()
  await assert.rejects(request)
  await wait(100)
  assert.equal(model.signal!.aborted,true)
})
