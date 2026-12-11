/* Lilith (feature 31): [[note title]] links, in the browser.
 *
 *  - marks [[links]] whose note does not exist (or the reader may not open it): dashed, faded
 *  - "連到這裡的筆記" (backlinks) under the note: editor preview, published page, book page
 *  - the "建立" button of the page a missing link opens (wiki-missing.ejs)
 * Loaded by catppuccin.js on every page.
 */
(function () {
  if (window.lilithLinks) return
  window.lilithLinks = true
  const me = document.getElementById('lilith-links-script')
  const base = (me && me.getAttribute('data-base')) || location.origin

  function el (tag, cls, text) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    return e
  }
  function json (method, path, body) {
    return fetch(base + path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {} }).then(function (d) { if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status)); return d })
    })
  }

  // ---- the page a missing link opens ----
  const create = document.querySelector('.ctp-wiki-create')
  if (create) {
    create.addEventListener('click', function () {
      create.disabled = true
      json('POST', '/api/lilith/wiki/create', { title: create.getAttribute('data-title') })
        .then(function (d) { location.href = d.href },
          function (err) { document.querySelector('.ctp-wiki-msg').textContent = err.message || '建立失敗'; create.disabled = false })
    })
  }
  document.querySelectorAll('.ctp-wiki-back').forEach(function (a) {
    if (history.length > 1 && document.referrer) a.addEventListener('click', function (e) { e.preventDefault(); history.back() })
  })

  const doc = document.getElementById('doc')
  if (!doc || !doc.classList.contains('markdown-body')) return

  // which note is this page? (same paths as lib/wiki.js noteFromPath)
  function noteRef () {
    let p = location.pathname
    const prefix = new URL(base + '/').pathname.replace(/\/$/, '')
    if (prefix && p.indexOf(prefix + '/') === 0) p = p.slice(prefix.length)
    const parts = p.split('/').filter(Boolean)
    if (!parts.length) return null
    if ((parts[0] === 's' || parts[0] === 'p') && parts[1]) return parts[1]
    if (parts[0] === 'b' && parts[1]) return parts[2] || parts[1]
    return parts[0]
  }

  // ---- missing links ----
  const known = {} // title -> { exists, at }
  const KEEP_MS = 30 * 1000
  let markTimer = null
  function markLinks () {
    const links = Array.from(doc.querySelectorAll('a.ctp-wikilink'))
    if (!links.length) return
    const now = Date.now()
    const ask = []
    links.forEach(function (a) {
      const t = a.getAttribute('data-wiki-title')
      if (t && !(known[t] && now - known[t].at < KEEP_MS) && ask.indexOf(t) === -1) ask.push(t)
    })
    const paint = function () {
      links.forEach(function (a) {
        const k = known[a.getAttribute('data-wiki-title')]
        const missing = !!k && !k.exists
        a.classList.toggle('ctp-wikilink-missing', missing)
        if (missing) a.title = '還沒有這篇筆記，點一下可以建立'
        else a.removeAttribute('title')
      })
    }
    if (!ask.length) return paint()
    json('POST', '/api/lilith/wiki/exists', { titles: ask.slice(0, 100), from: location.pathname })
      .then(function (d) {
        Object.keys(d.exists || {}).forEach(function (t) { known[t] = { exists: d.exists[t], at: Date.now() } })
        paint()
      }).catch(function () {})
  }
  // (feature 32, Lighthouse "aria-hidden-focus") the heading anchors HedgeDoc adds are hidden
  // from screen readers but still reached with Tab: take them out of the Tab order
  function quietAnchors () {
    doc.querySelectorAll('a.anchor[aria-hidden="true"]:not([tabindex])').forEach(function (a) { a.setAttribute('tabindex', '-1') })
  }
  function scheduleMark () {
    clearTimeout(markTimer)
    markTimer = setTimeout(function () { quietAnchors(); markLinks() }, 400)
  }

  // ---- backlinks ----
  const ref = noteRef()
  let panel = null
  let loading = false
  function ago (time) {
    const d = new Date(time)
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate()
  }
  function loadBacklinks () {
    if (!ref || loading) return
    loading = true
    json('GET', '/api/lilith/notes/' + encodeURIComponent(ref) + '/backlinks')
      .then(function (d) {
        loading = false
        const list = d.backlinks || []
        if (!list.length) { if (panel) panel.hidden = true; return }
        if (!panel) {
          panel = el('section', 'ctp-backlinks hidden-print')
          panel.setAttribute('aria-labelledby', 'ctp-backlinks-title')
          doc.parentNode.insertBefore(panel, doc.nextSibling)
        }
        panel.hidden = false
        panel.textContent = ''
        const h = el('h2', 'ctp-backlinks-title')
        h.id = 'ctp-backlinks-title'
        h.appendChild(el('i', 'fa fa-link')).setAttribute('aria-hidden', 'true')
        h.appendChild(document.createTextNode(' 連到這裡的筆記'))
        h.appendChild(el('span', 'ctp-backlinks-count', String(list.length)))
        panel.appendChild(h)
        const ul = el('ul', 'ctp-backlinks-list')
        list.forEach(function (b) {
          const li = el('li')
          const a = el('a', 'ctp-backlink')
          a.href = b.href
          a.appendChild(el('span', 'ctp-backlink-title', b.title))
          if (b.snippet) a.appendChild(el('span', 'ctp-backlink-snippet', b.snippet))
          a.appendChild(el('span', 'ctp-backlink-time', ago(b.time)))
          li.appendChild(a)
          ul.appendChild(li)
        })
        panel.appendChild(ul)
      }, function () { loading = false })
  }

  // the editor re-renders the preview as you type; the published / book page renders once
  if (window.MutationObserver) new MutationObserver(scheduleMark).observe(doc, { childList: true, subtree: true })
  scheduleMark()
  loadBacklinks()
  // another note may have linked here meanwhile
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadBacklinks(); scheduleMark() } })
})()
