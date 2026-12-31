import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {setImmediate as turn} from 'node:timers/promises'
import {JSDOM} from 'jsdom'

// Runs the real page against an API whose replies the test releases by hand,
// so response order never depends on timing.
type Call={path:string,site:string,q:string,signal?:AbortSignal,
  reply:(data:unknown,status?:number)=>Promise<void>,fail:()=>Promise<void>}
let page=0

async function open() {
  const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8')
  const {window}=new JSDOM(html,{url:'http://127.0.0.1/'})
  const calls:Call[]=[]
  const settle=async()=>{for(let i=0;i<5;i++) await turn()}
  const globals={document:window.document,fetch:(url:string,options:{signal?:AbortSignal}={})=>{
    const {pathname,searchParams}=new URL(url,window.location.href)
    if(pathname==='/api/rag/status') return Promise.resolve(Response.json({ready:true}))
    // Aborting is only recorded. A late reply still arrives, the worst case for the page.
    return new Promise((resolve,reject)=>calls.push({
      path:pathname,site:searchParams.get('site')!,q:searchParams.get('q')!,signal:options.signal,
      reply:async(data,status=200)=>{resolve(Response.json(data,{status}));await settle()},
      fail:async()=>{reject(new TypeError('Failed to fetch'));await settle()}
    }))
  }}
  Object.assign(globalThis,globals)
  await import('../web/app.js?page='+page++)
  await settle()
  const $=(selector:string)=>window.document.querySelector(selector) as any
  return {calls,settle,$,document:window.document,
    type(value:string){$('#query').value=value;$('#query').dispatchEvent(new window.Event('input'))},
    depot(value:string){$('#site').value=value;$('#site').dispatchEvent(new window.Event('change'))},
    titles:()=>[...window.document.querySelectorAll('section article h2')].map(e=>e.textContent),
    status:()=>$('#status').textContent as string}
}
const card=(title:string,site='pier')=>({id:'A01',title,body:title+' body.',site})
const found=(title:string,site='pier')=>({hits:[{card:card(title,site),score:1}],answer:{id:'A01',quote:title+' quote'}})
const board=(title='Board')=>({items:[{...card(title),shelf:'pier-01',inspections:3,latest:9}]})

test('reversed responses keep the latest search',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('cam'); p.type('camera battery')
  const [,old,latest]=p.calls
  assert.equal(latest.q,'camera battery')
  await latest.reply(found('Battery'))
  await old.reply(found('Cam'))
  assert.deepEqual(p.titles(),['Battery'])
  assert.equal(p.$('aside p').textContent,'Battery quote')
  assert.match(p.status(),/^1 notes · camera battery · Pier$/)
  assert.ok(old.signal!.aborted)
})

test('an old reply arriving first does not end loading',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('cam'); p.type('camera battery')
  await p.calls[1].reply(found('Cam'))
  assert.deepEqual(p.titles(),[])
  assert.ok(p.$('aside').hidden)
  assert.equal(p.status(),'Loading notes…')
  assert.equal(p.$('section').getAttribute('aria-busy'),'true')
  await p.calls[2].reply(found('Battery'))
  assert.equal(p.$('section').hasAttribute('aria-busy'),false)
})

test('a late failure does not replace newer results',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('cam'); p.type('radio'); p.type('camera battery')
  await p.calls[3].reply(found('Battery'))
  await p.calls[1].fail()
  await p.calls[2].reply({error:'Service unavailable'},503)
  assert.deepEqual(p.titles(),['Battery'])
  assert.match(p.status(),/camera battery/)
  assert.ok(p.$('#retry').hidden)
})

test('typing before the first board arrives wins',async()=>{
  const p=await open()
  p.type('camera')
  await p.calls[1].reply(found('Camera'))
  await p.calls[0].reply(board())
  assert.deepEqual(p.titles(),['Camera'])
})

test('clearing the input mid-search returns to the board',async()=>{
  const p=await open()
  await p.calls[0].reply(board('Old board'))
  p.type('cam'); p.type('')
  assert.equal(p.calls[2].path,'/api/board')
  await p.calls[2].reply(board('New board'))
  await p.calls[1].reply(found('Cam'))
  assert.deepEqual(p.titles(),['New board'])
  assert.ok(p.$('aside').hidden)
  assert.match(p.status(),/All equipment/)
})

test('switching depot ignores the previous depot',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('dock'); p.depot('ridge')
  assert.equal(p.calls[2].site,'ridge')
  await p.calls[2].reply(found('Ridge dock','ridge'))
  await p.calls[1].reply(found('Pier dock'))
  assert.deepEqual(p.titles(),['Ridge dock'])
  assert.match(p.status(),/Ridge$/)
})

test('typing again replaces a pending local answer and re-enables asking',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('pair a mic')
  await p.calls[1].reply(found('Pairing'))
  p.$('#ask').focus(); p.$('#ask').click()
  assert.equal(p.calls[2].path,'/api/ask')
  assert.equal(p.document.activeElement,p.$('#ask'))
  p.$('#ask').click()
  assert.equal(p.calls.length,3,'a second press while asking is ignored')
  p.type('radio')
  assert.equal(p.$('#ask').getAttribute('aria-disabled'),'false')
  await p.calls[3].reply(found('Radio'))
  await p.calls[2].reply({...found('Late'),answer:{id:'A01',quote:'Late',text:'Late'}})
  assert.deepEqual(p.titles(),['Radio'])
  assert.equal(p.$('aside p').textContent,'Radio quote')
})

test('no matches gives an empty state without a quick answer',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('zebra')
  await p.calls[1].reply({hits:[],answer:null})
  assert.equal(p.status(),'No notes found for “zebra” · Pier')
  assert.ok(p.$('aside').hidden)
  assert.ok(p.$('#retry').hidden)
})

test('retry repeats the failed search, then returns focus to the search box',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('camera')
  await p.calls[1].fail()
  assert.match(p.status(),/^Could not load notes · camera · Pier$/)
  assert.equal(p.$('#retry').hidden,false)
  p.$('#retry').focus(); p.$('#retry').click()
  assert.equal(p.document.activeElement,p.$('#query'))
  assert.deepEqual([p.calls[2].path,p.calls[2].q],['/api/search','camera'])
  await p.calls[2].reply(found('Camera'))
  assert.deepEqual(p.titles(),['Camera'])
  assert.ok(p.$('#retry').hidden)
})

test('a malformed reply is a retryable failure, never a half-drawn page',async()=>{
  const p=await open()
  await p.calls[0].reply(board())
  p.type('camera')
  await p.calls[1].reply({hits:[{card:card('Good')},{card:null}],answer:{id:'A01',quote:'Good'}})
  assert.deepEqual(p.titles(),[])
  assert.ok(p.$('aside').hidden)
  assert.equal(p.$('#retry').hidden,false)
})
