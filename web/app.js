const select = selector => document.querySelector(selector)
const site = select('#site')
const query = select('#query')
const status = select('#status')
const list = select('section')
const panel = select('aside')

function render(card) {
  const item = document.createElement('article')
  const code = document.createElement('small')
  code.textContent = card.site.toUpperCase() + ' / ' + card.id
  const title = document.createElement('h2')
  title.textContent = card.title
  const body = document.createElement('p')
  body.textContent = card.body
  item.append(code,title,body)
  if (card.inspections !== undefined) {
    const count = document.createElement('p')
    count.textContent = card.inspections.toLocaleString() + ' inspections · latest #' + card.latest
    item.append(count)
  }
  return item
}

const ask = select('#ask')
fetch('/api/rag/status').then(r=>r.json()).then(s=>{ask.hidden=!s.ready}).catch(()=>{})
let mode = 0
async function refresh(local=false) {
  if(local && !query.value.trim()) { query.focus(); return }
  if(local || ask.disabled) mode++
  const token=mode
  ask.disabled=local
  const q = query.value.trim()
  const params = new URLSearchParams({site:site.value,q})
  status.textContent = local ? 'Asking the local model…' : 'Loading notes…'
  panel.hidden = true
  list.replaceChildren()
  try {
    const response = await fetch('/api/' + (local ? 'ask' : q ? 'search' : 'board') + '?' + params)
    if (!response.ok) throw Error('Could not load notes.')
    const data = await response.json()
    if(token!==mode) return
    const cards = data.items ?? data.hits.map(hit=>hit.card)
    status.textContent = cards.length + ' notes · ' + (q || 'All equipment')
    select('aside small').textContent = local ? 'LOCAL MODEL · CHECK THE SOURCE' : 'QUICK ANSWER'
    panel.hidden = !data.answer
    if (data.answer) select('aside p').textContent = local
      ? data.answer.text + ' · ' + data.answer.id + ' · “' + data.answer.quote + '”'
      : data.answer.quote
    else if(local) status.textContent += ' · No supported answer.'
    list.replaceChildren(...cards.map(render))
  } catch (error) {
    if(token===mode) status.textContent = error.message
  } finally {
    if(token===mode) ask.disabled=false
  }
}
ask.onclick = () => refresh(true)
site.onchange = query.oninput = () => refresh()
refresh()
