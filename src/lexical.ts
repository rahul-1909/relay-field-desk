import type { Card } from './catalog.ts'

// Question words and grammar that say nothing about which note is wanted.
const ignored = new Set(('a an and are be can do does for from get go goes how i in is it its me my of on or our '
  + 'should so that the then there these they this to up was what when where which while who why will with you your').split(' '))

function stem(word: string) {
  const base = word.replace(/ies$/,'y').replace(/(ing|ed|es|s)$/,'')
  return (base.length >= 3 ? base : word).replace(/e$/,'')
}
const words = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
export const terms = (text: string) => [...new Set(words(text).filter(w => !ignored.has(w)).map(stem))]

// A short form such as "mic" stands for a longer word that starts with it.
const matches = (query: string, note: string) =>
  query === note || query.length >= 3 && note.startsWith(query)

// Share of the question found in each note, from 0 to 1. Words that few notes contain count for more,
// and words found nowhere still count, so a partly understood question cannot score 1.
export function coverage(cards: Card[], query: string) {
  const notes = cards.map(card => terms(card.title + ' ' + card.body))
  const weighted = terms(query).map(term => {
    const found = notes.map(note => note.some(word => matches(term, word)))
    const count = found.filter(Boolean).length
    return { found, weight: Math.log(1 + (cards.length - count + .5) / (count + .5)) }
  })
  const total = weighted.reduce((sum, t) => sum + t.weight, 0)
  return cards.map((_, i) => total
    ? weighted.reduce((sum, t) => sum + (t.found[i] ? t.weight : 0), 0) / total : 0)
}
