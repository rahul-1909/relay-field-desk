import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { catalog, provider } from './catalog.ts'
import { db, boardInspections, history, reserve, InvalidCursor } from './database.ts'
import { ask } from './rag.ts'
import { installed,models } from './ollama.ts'
import { rank, answer } from './search.ts'
import { searchCache } from './cache.ts'
import { limiter } from './limit.ts'

function whenClosed(res: ServerResponse) {
  const stop = new AbortController()
  res.on('close', () => stop.abort())
  return stop
}

export function createDesk(assets = provider()) {
  const assetSlots = limiter(8) // The provider rejects a ninth call, so all boards share these.
  const recent = searchCache()
  const server = createServer(async (req,res) => {
    function json(value:unknown, status=200) {
      res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify(value))
    }
    try {
      const {pathname,searchParams} = new URL(req.url!, 'http://localhost')
      const file = new Map([['/','index.html'],['/app.js','app.js'],['/style.css','style.css']]).get(pathname)
      if (file) {
        const data = await readFile(new URL('../web/'+file, import.meta.url))
        res.setHeader('Content-Type', file.endsWith('js')?'text/javascript':file.endsWith('css')?'text/css':'text/html')
        res.end(data)
        return
      }
      if (pathname === '/health') {
        await db.query('SELECT 1 FROM seed_version')
        return json({ready:true})
      }
      if (pathname === '/api/rag/status') {
        const table=await db.query("SELECT to_regclass('notes') AS name")
        if (!table.rows[0].name) return json({ready:false})
        const local=await installed().catch(()=>new Map())
        return json({ready:Object.entries(models).every(([k,v])=>local.get(k)===v)})
      }
      const site = searchParams.get('site')
      if (site !== 'pier' && site !== 'ridge') return json({error:'Unknown site'},400)
      const cards = catalog(site)
      if (pathname === '/api/history') {
        const before = searchParams.get('before')
        return json(await history(site,before))
      }
      if (pathname === '/api/reserve' && req.method === 'POST') {
        const card = searchParams.get('card')
        const key = req.headers['idempotency-key']
        if (!card || !cards.some(c=>c.id===card) || typeof key!=='string' || !key.trim() || key.length>100)
          return json({error:'Invalid card or request key'},400)
        const booking = await reserve(site,card,key)
        return booking ? json(booking) : json({error:'Out of stock'},409)
      }
      if (pathname === '/api/board') {
        // Stops this board's queued provider calls once it has failed or the browser has gone.
        const stop = whenClosed(res)
        try {
          const [summaries, ...items] = await Promise.all([
            boardInspections(site, cards.map(c => c.id)),
            ...cards.map(card => assetSlots(() => assets.fetch(card), stop.signal))
          ])
          return json({items: items.map(item => ({...item, ...summaries.get(item.id)}))})
        } catch(error) {
          stop.abort()
          throw error
        }
      }
      if (pathname === '/api/search' || pathname === '/api/ask') {
        const q = searchParams.get('q')?.trim() ?? ''
        if (!q || q.length>160) return json({error:'Use 1 to 160 characters'},400)
        if (pathname === '/api/ask') {
          const gone = whenClosed(res).signal
          try { return json(await ask(site,q,gone)) }
          catch(error) {
            if (gone.aborted) return
            console.error(error)
            return json({error:'Local answer unavailable. Check the rag profile and rag:setup.'},503)
          }
        }
        await wait(q.length <= 3 ? 750 : 60)
        return json(recent.get(site, q, () => {
          const hits = rank(cards,q).filter(hit => hit.score > 0).slice(0,5)
          return {hits, answer: answer(hits)}
        }))
      }
      json({error:'Unknown route'},404)
    } catch(error) {
      if (error instanceof InvalidCursor) return json({error:'Invalid before cursor'},400)
      json({error:'Service unavailable'},503)
    }
  })
  return {server, stats: assets.stats, cache: recent.stats}
}
