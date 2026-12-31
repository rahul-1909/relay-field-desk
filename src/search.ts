import type { Card } from './catalog.ts'

export function rank(cards: Card[], query: string) {
  const words = query.toLowerCase().split(/\s+/)
  return cards.map(card => {
    const text = card.body.toLowerCase()
    const score = words.filter(w => text.includes(w)).length
    return { card, score }
  }).sort((a,b) => b.score - a.score)
}

export function answer(hits: ReturnType<typeof rank>) {
  const best = hits[0]
  if (!best) return null
  return { id: best.card.id, quote: best.card.body.split('.')[0] }
}
