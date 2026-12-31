const select = selector => document.querySelector(selector)
const site = select('#site')
const depotChoice = () => select('#site input:checked')
const query = select('#query')
const status = select('#status')
const list = select('section')
const panel = select('aside')
const panelLabel = select('aside small')
const panelText = select('aside p')
const ask = select('#ask')
const retry = select('#retry')
const source = select('#source')
const notice = select('#notice')
const noticeText = select('#notice p')
const clear = select('#clear')

function render(card, quote) {
  const item = document.createElement('article')
  const code = document.createElement('small')
  code.textContent = card.site.toUpperCase() + ' / ' + card.id
  if (card.shelf) {
    const shelf = document.createElement('span')
    shelf.textContent = 'Shelf ' + card.shelf
    code.append(' ', shelf)
  }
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
    const count = document.createElement('footer')
    count.textContent = card.inspections
      ? card.inspections.toLocaleString() + ' inspections · latest #' + card.latest : 'No inspections yet'
    item.append(count)
  }
  return item
}

function hideNotice() {
  // Hiding a focused button drops keyboard focus to the page, so hand it back to the search box.
  if (notice.contains(document.activeElement)) query.focus()
  notice.hidden = retry.hidden = clear.hidden = true
}
function showNotice(text, button) {
  noticeText.textContent = text
  if (button) button.hidden = false
  notice.hidden = false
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
  const depotId = depotChoice().value
  const depot = depotChoice().parentElement.textContent
  // Reloading or sharing the page must not send a Ridge crew back to Pier.
  history.replaceState(null, '', '?' + new URLSearchParams(q ? {site:depotId,q} : {site:depotId}))
  hideNotice()
  setAsking(local)
  status.textContent = local ? 'Asking the local model. This can take up to a minute…' : 'Loading notes…'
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
    if (!cards.length) showNotice(q ? 'No ' + depot + ' note mentions “' + q + '”. Try fewer or different words.'
      : 'There are no notes for ' + depot + ' yet.', q && clear)
    status.textContent = cards.length
      ? cards.length + (cards.length === 1 ? ' note · ' : ' notes · ') + (q || 'All equipment') + ' · ' + depot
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
      panel.classList.toggle('unsupported', !found)
      panel.hidden = false
    } else {
      panelLabel.textContent = 'QUICK ANSWER'
      panelText.textContent = data.answer?.quote ?? ''
      source.hidden = true
      panel.classList.remove('unsupported')
      panel.hidden = !data.answer || !cards.length
    }
  } catch {
    if (request !== latest) return
    status.textContent = (local ? 'Could not get a local answer' : 'Could not load notes') + ' · ' + (q || 'All equipment') + ' · ' + depot
    retry.onclick = () => refresh(local)
    showNotice(local ? 'The local model did not answer. The field notes still work in ordinary search.'
      : 'The field desk did not respond. Check your connection, then try again.', retry)
  } finally {
    if (request === latest) {
      list.removeAttribute('aria-busy')
      setAsking(false)
    }
  }
}

// Pressing Enter in the search box submits the form too.
select('form').onsubmit = event => {
  event.preventDefault()
  if (!ask.hidden && !isAsking()) refresh(true)
}
clear.onclick = () => { query.value = ''; refresh() }
site.onchange = query.oninput = () => refresh()

const opened = new URLSearchParams(location.search)
const openedDepot = select('#site input[value="' + (opened.get('site') === 'ridge' ? 'ridge' : 'pier') + '"]')
openedDepot.checked = true
query.value = (opened.get('q') ?? '').slice(0,160)
fetch('/api/rag/status').then(r=>r.json()).then(s=>{ask.hidden=!s.ready}).catch(()=>{})
refresh()
