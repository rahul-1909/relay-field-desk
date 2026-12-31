import {readFile} from 'node:fs/promises'
import {setImmediate as turn} from 'node:timers/promises'
import {JSDOM} from 'jsdom'

// Runs the real page against an API whose replies the test releases by hand,
// so response order never depends on timing.
type Call={path:string,site:string,q:string,signal?:AbortSignal,
  reply:(data:unknown,status?:number)=>Promise<void>,fail:()=>Promise<void>}
let page=0

export async function open(search='') {
  const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8')
  const {window}=new JSDOM(html,{url:'http://127.0.0.1/'+search})
  const calls:Call[]=[]
  const settle=async()=>{for(let i=0;i<5;i++) await turn()}
  const globals={document:window.document,location:window.location,history:window.history,fetch:(url:string,options:{signal?:AbortSignal}={})=>{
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
    depot(value:string){$('#site input[value='+value+']').click()},
    search:()=>window.location.search,
    titles:()=>[...window.document.querySelectorAll('section article h2')].map(e=>e.textContent),
    status:()=>$('#status').textContent as string}
}
export const card=(title:string,site='pier')=>({id:'A01',title,body:title+' body.',site})
export const found=(title:string,site='pier')=>({hits:[{card:card(title,site),score:1}],answer:{id:'A01',quote:title+' quote'}})
export const board=(title='Board')=>({items:[{...card(title),shelf:'pier-01',inspections:3,latest:9}]})
