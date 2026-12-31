import rows from '../data/manuals.json' with {type:'json'}
import { setTimeout as wait } from 'node:timers/promises'

export type Site = 'pier' | 'ridge'
export type Card = { id:string, title:string, body:string, site:Site }

export function catalog(site: Site): Card[] {
  return rows.map(([id,title,body]) => ({
    id, title, site,
    body: site === 'pier' ? body : body.replace('90 minutes','65 minutes')
      .replace('silver','teal').replace('seven','nine').replace('four','eight')
  }))
}

// Simulates an external asset provider. One provider per application.
export function provider() {
  let active = 0, peak = 0, calls = 0, rejected = 0
  return {
    stats: () => ({ active, peak, calls, rejected }),
    async fetch(card: Card) {
      calls++
      if (active >= 8) {
        rejected++
        throw new Error('Provider busy')
      }
      peak = Math.max(peak, ++active)
      try {
        await wait(55)
        return { ...card, shelf: card.site + '-' + card.id.slice(1) }
      } finally { active-- }
    }
  }
}
