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
const source = select('#source')

function render(card, quote) {
  const item = document.createElement('article')
  const code = document.createElement('small')
  code.textContent = card.site.toUpperCase() + ' / ' + card.id
  const title = document.createElement('h2')
  title.textContent = card.title
  const body = document.createElement('p')
  if (quote) {
    const [before, ...after] = card.body.split(quote)
    const mark = document.createElement('mark')
    mark.textContent = quote
    body.append(before, mark, after.join(quote))
    item.tabIndex = -1 // Lets the source button move focus here.
  } else body.textContent = card.body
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
  const depotId = site.value
  const depot = site.selectedOptions[0].textContent
  hideRetry()
  setAsking(local)
  status.textContent = local ? 'Asking the local model…' : 'Loading notes…'
  list.setAttribute('aria-busy','true')
  panel.hidden = true
  list.replaceChildren()
  try {
    const params = new URLSearchParams({site:depotId,q})
    const response = await fetch('/api/' + (local ? 'ask' : q ? 'search' : 'board') + '?' + params, {signal:request.signal})
    if (!response.ok) throw Error('HTTP ' + response.status)
    const data = await response.json()
    // An abort can arrive after the body has been read, so check ownership as well.
    if (request !== latest) return
    const notes = data.items ?? data.hits.map(hit=>hit.card)
    // Show a local answer only if this depot's results contain the note and the exact quote it cites.
    const cited = local && data.answer?.quote
      ? notes.findIndex(card => card.id === data.answer.id && card.site === depotId && card.body.includes(data.answer.quote)) : -1
    const cards = notes.map((card,i) => render(card, i === cited && data.answer.quote))
    list.replaceChildren(...cards)
    status.textContent = cards.length
      ? cards.length + ' notes · ' + (q || 'All equipment') + ' · ' + depot
      : 'No notes found' + (q ? ' for “' + q + '”' : '') + ' · ' + depot
    if (local) {
      const found = cited >= 0
      status.textContent += found ? ' · Answer from ' + data.answer.id : ' · No supported answer'
      panelLabel.textContent = found ? 'LOCAL MODEL · CHECK THE SOURCE' : 'NO SUPPORTED ANSWER'
      panelText.textContent = found ? data.answer.text
        : 'The ' + depot + ' notes do not clearly answer this.' + (cards.length ? ' The closest notes are below.' : '')
      if (found) {
        source.textContent = 'Show “' + data.answer.quote + '” in ' + data.answer.id
        source.onclick = () => cards[cited].focus()
      }
      source.hidden = !found
      panel.hidden = false
    } else {
      panelLabel.textContent = 'QUICK ANSWER'
      panelText.textContent = data.answer?.quote ?? ''
      source.hidden = true
      panel.hidden = !data.answer || !cards.length
    }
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
