import type { Card } from './catalog.ts'
import { terms } from './lexical.ts'

export type Reply = { id: string, quote: string, answer: string }
export const sentences = (body: string) => body.match(/[^.!?]+[.!?]+/g)?.map(s => s.trim()) ?? [body]

const numerals: Record<string, string> = Object.fromEntries(
  'zero one two three four five six seven eight nine ten eleven twelve'.split(' ').map((word, i) => [word, String(i)]))
// Wording that adds no fact, so an answer may introduce it. Negations are compared separately.
const filler = new Set(terms('use uses used using need needs needed must no not never without'))
const claims = (text: string) => terms(text.replace(/[’']s\b/g, '').replace(/n[’']t\b/g, ' not'))
  .filter(word => !filler.has(word)).map(word => numerals[word] ?? word)
const negations = (text: string) => text.toLowerCase().match(/\b(avoid|not|never|no|without|disable)\b|n[’']t\b/g) ?? []
const related = (a: string, b: string) => a === b ||
  Math.min(a.length, b.length) >= 3 && !/\d/.test(a + b) && (a.startsWith(b) || b.startsWith(a) || a.endsWith(b) || b.endsWith(a))

// Accepts a model reply only when its citation and every claim in it can be checked against the notes shown.
// Returns why a reply was refused, so that refusals can be counted and reviewed.
export function verify(reply: Reply, notes: Card[], question: string):
  { answer: { id: string, quote: string, text: string } } | { refused: string } {
  const text = reply.answer?.trim(), quote = reply.quote?.trim()
  if (!text || !quote || !reply.id) return { refused: 'model declined' }
  const note = notes.find(n => n.id === reply.id)
  if (!note) return { refused: 'cites a note that was not shown' }
  if (!sentences(note.body).some(s => s.includes(quote)) || terms(quote).length < 2)
    return { refused: 'quote is not in the cited note' }
  const evidence = claims(note.title + ' ' + quote), asked = claims(question)
  const said = claims(text)
  // Numbers must come from the evidence. Other words may also repeat the question.
  const unsupported = said.filter(word => !evidence.some(e => related(word, e)) &&
    (/\d/.test(word) || !asked.some(a => related(word, a))))
  if (unsupported.length) return { refused: 'unsupported: ' + unsupported.join(', ') }
  // "Use sprays" shares every fact word with "Avoid sprays".
  if ((negations(quote).length > 0) !== (negations(text).length > 0)) return { refused: 'negation differs from the quote' }
  if (!said.some(word => claims(quote).some(e => related(word, e)))) return { refused: 'answer does not use its quote' }
  return { answer: { id: note.id, quote, text } }
}
