export const encoder = 'nomic-embed-text:latest'
export const generator = 'qwen2.5:1.5b'
export const models = {
  [encoder]: '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f',
  [generator]: '65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b'
}
const root = 'http://ollama:11434/api/'

export async function call(path:string, body?:object, timeout=180000, signal?:AbortSignal) {
  const limit = AbortSignal.timeout(timeout)
  const result = await fetch(root+path,{
    method:body?'POST':'GET', headers:{'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined, signal:signal ? AbortSignal.any([signal,limit]) : limit
  })
  if (!result.ok) throw Error('Ollama '+path+': '+await result.text())
  return result.json()
}

export async function installed(){
  const {models:list} = await call('tags',undefined,5000)
  return new Map<string,string>(list.map((m:{name:string,digest:string})=>[m.name,m.digest]))
}

export async function embed(input:string[], signal?:AbortSignal) {
  const {embeddings} = await call('embed',{model:encoder,input,truncate:false},undefined,signal)
  if (embeddings.length!==input.length || embeddings.some((v:number[])=>v.length!==768))
    throw Error('Unexpected embedding shape')
  return embeddings as number[][]
}
