const select = selector => document.querySelector(selector)
const site = select('#site')
const query = select('#query')
const status = select('#status')
const list = select('section')
const panel = select('aside')
const panelLabel = select('aside small')
const panelText = select('aside p')
const ask = select('#ask')
const retry = select('#retry')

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

function hideRetry() {
  // Hiding a focused button drops keyboard focus to the page, so hand it back to the search box.
  if (document.activeElement === retry) query.focus()
  retry.hidden = true
}

// aria-disabled, unlike disabled, leaves keyboard focus on the button while the model runs.
const setAsking = busy => ask.setAttribute('aria-disabled', String(busy))
const isAsking = () => ask.getAttribute('aria-disabled') === 'true'

// Only the request that owns `latest` may touch the page. Starting another one replaces it.
let latest
async function refresh(local=false) {
  const q = query.value.trim()
  if (local && !q) { query.focus(); return }
  latest?.abort()
  const request = latest = new AbortController()
  const depot = site.selectedOptions[0].textContent
  hideRetry()
  setAsking(local)
  status.textContent = local ? 'Asking the local model…' : 'Loading notes…'
  list.setAttribute('aria-busy','true')
  panel.hidden = true
  list.replaceChildren()
  try {
    const params = new URLSearchParams({site:site.value,q})
    const response = await fetch('/api/' + (local ? 'ask' : q ? 'search' : 'board') + '?' + params, {signal:request.signal})
    if (!response.ok) throw Error('HTTP ' + response.status)
    const data = await response.json()
    // An abort can arrive after the body has been read, so check ownership as well.
    if (request !== latest) return
    const cards = (data.items ?? data.hits.map(hit=>hit.card)).map(render)
    list.replaceChildren(...cards)
    status.textContent = cards.length
      ? cards.length + ' notes · ' + (q || 'All equipment') + ' · ' + depot
      : 'No notes found' + (q ? ' for “' + q + '”' : '') + ' · ' + depot
    panelLabel.textContent = local ? 'LOCAL MODEL · CHECK THE SOURCE' : 'QUICK ANSWER'
    panel.hidden = !data.answer || !cards.length
    if (data.answer) panelText.textContent = local
      ? data.answer.text + ' · ' + data.answer.id + ' · “' + data.answer.quote + '”'
      : data.answer.quote
    else if(local) status.textContent += ' · No supported answer.'
  } catch {
    if (request !== latest) return
    status.textContent = (local ? 'Could not get a local answer' : 'Could not load notes') + ' · ' + (q || 'All equipment') + ' · ' + depot
    retry.onclick = () => refresh(local)
    retry.hidden = false
  } finally {
    if (request === latest) {
      list.removeAttribute('aria-busy')
      setAsking(false)
    }
  }
}

ask.onclick = () => { if (!isAsking()) refresh(true) }
site.onchange = query.oninput = () => refresh()
fetch('/api/rag/status').then(r=>r.json()).then(s=>{ask.hidden=!s.ready}).catch(()=>{})
refresh()
