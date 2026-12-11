/* Lilith (feature 30): command palette, opened with Ctrl+K / Cmd+K or the search button.
 *
 * Type to search the full text of your notes (feature 29, /api/lilith/search) and to
 * filter commands (new note, pages, flavors, editor modes). Arrow keys move, Enter opens,
 * Ctrl/Cmd+Enter opens a note in a new tab, Esc closes.
 * Loaded by catppuccin.js on every page. Guests only get the commands.
 */
(function () {
  if (window.lilithPalette) return
  const me = document.getElementById('lilith-palette-script')
  const base = (me && me.getAttribute('data-base')) || location.origin
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '')
  const KEY_LABEL = isMac ? '⌘K' : 'Ctrl K'

  // a page inside the book editing frame: open the palette of the outer page
  function hostPalette () {
    try {
      if (window.top !== window && window.top.lilithPalette && window.top.location.origin === location.origin) return window.top.lilithPalette
    } catch (e) {}
    return null
  }

  function el (tag, cls, text) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    return e
  }

  // text with the search terms wrapped in <mark> (no HTML from the server is ever parsed)
  function highlight (target, text, terms) {
    target.textContent = ''
    if (!terms.length) { target.textContent = text; return }
    const lower = text.toLowerCase()
    let i = 0
    while (i < text.length) {
      let at = -1
      let len = 0
      terms.forEach(function (t) {
        const j = lower.indexOf(t, i)
        if (j !== -1 && (at === -1 || j < at || (j === at && t.length > len))) { at = j; len = t.length }
      })
      if (at === -1) { target.appendChild(document.createTextNode(text.slice(i))); break }
      if (at > i) target.appendChild(document.createTextNode(text.slice(i, at)))
      target.appendChild(el('mark', null, text.slice(at, at + len)))
      i = at + len
    }
  }

  function ago (time) {
    const s = Math.max(0, (Date.now() - time) / 1000)
    if (s < 60) return '剛剛'
    if (s < 3600) return Math.floor(s / 60) + ' 分鐘前'
    if (s < 86400) return Math.floor(s / 3600) + ' 小時前'
    if (s < 86400 * 30) return Math.floor(s / 86400) + ' 天前'
    const d = new Date(time)
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate()
  }

  // same splitting as lib/search.js parseQuery
  function termsOf (q) {
    const out = []
    const re = /"([^"]+)"|(\S+)/g
    let m
    while ((m = re.exec(q)) && out.length < 6) {
      const t = (m[1] || m[2]).trim().toLowerCase()
      if (t && out.indexOf(t) === -1) out.push(t)
    }
    return out
  }

  // ---- commands ----
  function clickIf (selector) {
    const b = document.querySelector(selector)
    if (b) { b.click(); return true }
    return false
  }
  function commands (signedIn) {
    const list = []
    if (signedIn) {
      list.push({ icon: 'fa-plus', title: '新增筆記', keys: 'new note xin', run: () => { location.href = base + '/new' } })
      list.push({ icon: 'fa-clock-o', title: '前往紀錄', keys: 'history home ji lu', run: () => { location.href = base + '/' } })
      list.push({ icon: 'fa-bolt', title: '前往我的活動', keys: 'activity', run: () => { location.href = base + '/activity' } })
      list.push({ icon: 'fa-trash-o', title: '前往垃圾桶', keys: 'trash', run: () => { location.href = base + '/trash' } })
    } else {
      list.push({ icon: 'fa-sign-in', title: '登入', keys: 'login sign in', run: () => { location.href = base + '/login' } })
      list.push({ icon: 'fa-user-plus', title: '註冊', keys: 'register sign up', run: () => { location.href = base + '/register' } })
      list.push({ icon: 'fa-home', title: '回到首頁', keys: 'home', run: () => { location.href = base + '/' } })
    }
    // the editor page (feature 19's top bar)
    if (document.querySelector('.ui-edit')) {
      list.push({ icon: 'fa-pencil', title: '切換到編輯模式', keys: 'edit mode', run: () => clickIf('.ui-edit') })
      list.push({ icon: 'fa-columns', title: '切換到雙欄模式', keys: 'both split', run: () => clickIf('.ui-both') })
      list.push({ icon: 'fa-eye', title: '切換到檢視模式', keys: 'view preview', run: () => clickIf('.ui-view') })
    }
    if (document.querySelector('.ui-share')) {
      list.push({ icon: 'fa-share-alt', title: '分享這篇筆記', keys: 'share publish', run: () => clickIf('.ui-share') })
    }
    if (window.lilithTheme) {
      window.lilithTheme.flavors.forEach(function (f) {
        list.push({ icon: 'fa-paint-brush', title: '配色：' + f.name, keys: 'theme flavor color ' + f.id, run: () => window.lilithTheme.set(f.id) })
      })
      list.push({ icon: 'fa-adjust', title: '配色：跟隨系統', keys: 'theme flavor auto system', run: () => window.lilithTheme.set('auto') })
    }
    list.push({ icon: 'fa-keyboard-o', title: '快捷鍵：' + KEY_LABEL + ' 開啟這個面板', keys: 'shortcut help', run: () => {} })
    return list
  }
  function commandMatches (cmd, terms) {
    const hay = (cmd.title + ' ' + cmd.keys).toLowerCase()
    return terms.every(t => hay.indexOf(t) !== -1)
  }

  // ---- the dialog ----
  let root, input, listBox, status, lastFocus
  let items = [] // { el, run(newTab) }
  let active = -1
  let signedIn = null // unknown until the first answer
  let seq = 0
  let timer = null

  function build () {
    root = el('div', 'ctp-palette')
    root.hidden = true
    const backdrop = el('div', 'ctp-palette-backdrop')
    backdrop.addEventListener('mousedown', close)
    const box = el('div', 'ctp-palette-box')
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-label', '搜尋與指令')
    const bar = el('div', 'ctp-palette-bar')
    bar.appendChild(el('i', 'fa fa-search ctp-palette-icon')).setAttribute('aria-hidden', 'true')
    input = el('input', 'ctp-palette-input')
    input.type = 'search'
    input.placeholder = '搜尋筆記內容，或輸入指令…'
    input.setAttribute('autocomplete', 'off')
    input.setAttribute('spellcheck', 'false')
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-expanded', 'true')
    input.setAttribute('aria-controls', 'ctp-palette-list')
    input.setAttribute('aria-autocomplete', 'list')
    bar.appendChild(input)
    const esc = el('kbd', 'ctp-palette-kbd', 'Esc')
    esc.addEventListener('click', close)
    bar.appendChild(esc)
    listBox = el('div', 'ctp-palette-list')
    listBox.id = 'ctp-palette-list'
    listBox.setAttribute('role', 'listbox')
    status = el('div', 'ctp-palette-status')
    status.setAttribute('aria-live', 'polite')
    const foot = el('div', 'ctp-palette-foot')
    foot.innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd> 選擇</span><span><kbd>Enter</kbd> 開啟</span><span><kbd>' + (isMac ? '⌘' : 'Ctrl') + '</kbd><kbd>Enter</kbd> 新分頁</span>'
    box.appendChild(bar)
    box.appendChild(listBox)
    box.appendChild(status)
    box.appendChild(foot)
    root.appendChild(backdrop)
    root.appendChild(box)
    document.body.appendChild(root)

    input.addEventListener('input', function () {
      clearTimeout(timer)
      timer = setTimeout(refresh, 150)
    })
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } else if (e.key === 'Enter') {
        e.preventDefault()
        if (e.isComposing) return // choosing a word in an IME
        clearTimeout(timer)
        if (items[active]) items[active].run(e.ctrlKey || e.metaKey)
      } else if (e.key === 'Escape') { e.preventDefault(); close() } else if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1) }
    })
  }

  function move (step) {
    if (!items.length) return
    setActive((active + step + items.length) % items.length)
  }
  function setActive (i) {
    if (items[active]) items[active].el.setAttribute('aria-selected', 'false')
    active = i
    const it = items[active]
    if (!it) { input.removeAttribute('aria-activedescendant'); return }
    it.el.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', it.el.id)
    it.el.scrollIntoView({ block: 'nearest' })
  }

  function addItem (node, run) {
    node.id = 'ctp-palette-opt-' + items.length
    node.setAttribute('role', 'option')
    node.setAttribute('aria-selected', 'false')
    const index = items.length
    node.addEventListener('mousemove', function () { if (active !== index) setActive(index) })
    node.addEventListener('click', function (e) { e.preventDefault(); run(e.ctrlKey || e.metaKey) })
    listBox.appendChild(node)
    items.push({ el: node, run })
  }

  function noteRow (n, terms) {
    const row = el('a', 'ctp-palette-item ctp-palette-note')
    row.href = n.href
    const icon = el('i', 'fa ' + (n.book ? 'fa-book' : 'fa-file-text-o') + ' ctp-palette-item-icon')
    icon.setAttribute('aria-hidden', 'true')
    row.appendChild(icon)
    const main = el('div', 'ctp-palette-main')
    const title = el('div', 'ctp-palette-title')
    if (n.permission === 'private') {
      const lock = el('i', 'fa fa-lock ctp-palette-lock')
      lock.title = '私人'
      title.appendChild(lock)
    }
    const t = el('span')
    highlight(t, n.title, terms)
    title.appendChild(t)
    main.appendChild(title)
    if (n.snippet) {
      const sn = el('div', 'ctp-palette-snippet')
      highlight(sn, n.snippet, terms)
      main.appendChild(sn)
    }
    const meta = el('div', 'ctp-palette-meta')
    if (n.team) meta.appendChild(el('span', 'ctp-palette-chip', '團隊'))
    ;(n.tags || []).slice(0, 3).forEach(tag => meta.appendChild(el('span', 'ctp-palette-chip', tag)))
    meta.appendChild(el('span', 'ctp-palette-time', ago(n.time)))
    main.appendChild(meta)
    row.appendChild(main)
    addItem(row, function (newTab) {
      if (newTab) window.open(n.href, '_blank', 'noopener')
      else location.href = n.href
    })
  }

  function commandRow (cmd, terms) {
    const row = el('div', 'ctp-palette-item ctp-palette-cmd')
    const icon = el('i', 'fa ' + cmd.icon + ' ctp-palette-item-icon')
    icon.setAttribute('aria-hidden', 'true')
    row.appendChild(icon)
    const title = el('div', 'ctp-palette-title')
    highlight(title, cmd.title, terms)
    row.appendChild(title)
    addItem(row, function () { close(); cmd.run() })
  }

  function render (q, notes, info) {
    const terms = termsOf(q)
    listBox.textContent = ''
    items = []
    active = -1
    if (notes && notes.length) {
      listBox.appendChild(el('div', 'ctp-palette-group', q ? '筆記' : '最近的筆記'))
      notes.forEach(n => noteRow(n, terms))
    }
    const cmds = commands(signedIn).filter(c => commandMatches(c, terms))
    if (cmds.length) {
      listBox.appendChild(el('div', 'ctp-palette-group', '指令'))
      cmds.forEach(c => commandRow(c, terms))
    }
    if (!items.length) {
      const empty = el('div', 'ctp-palette-empty')
      empty.appendChild(el('i', 'fa fa-search')).setAttribute('aria-hidden', 'true')
      empty.appendChild(el('p', null, '找不到「' + q + '」'))
      empty.appendChild(el('p', 'ctp-palette-hint', '試試別的關鍵字，或用空格分開多個關鍵字（全部都要符合）。'))
      listBox.appendChild(empty)
    }
    status.textContent = info || ''
    if (items.length) setActive(0)
  }

  function refresh () {
    const q = input.value.trim()
    const mine = ++seq
    if (signedIn === false) return render(q, null, '')
    root.classList.add('ctp-palette-loading')
    fetch(base + '/api/lilith/search?q=' + encodeURIComponent(q) + (q ? '' : '&limit=6'), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) {
        if (r.status === 401) { signedIn = false; return null }
        return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || '搜尋失敗'); signedIn = true; return d })
      })
      .then(function (d) {
        if (mine !== seq || root.hidden) return // an older answer, or closed meanwhile
        root.classList.remove('ctp-palette-loading')
        const info = d && q ? (d.total > d.results.length ? '顯示前 ' + d.results.length + ' 筆，共 ' + d.total + ' 筆' : '共 ' + d.results.length + ' 筆') : ''
        render(q, d ? d.results : null, info)
      })
      .catch(function (err) {
        if (mine !== seq) return
        root.classList.remove('ctp-palette-loading')
        render(q, null, err.message || '搜尋失敗')
      })
  }

  function open (initial) {
    const host = hostPalette()
    if (host) return host.open(initial)
    if (!root) build()
    if (!root.hidden) { input.select(); return }
    lastFocus = document.activeElement
    root.hidden = false
    document.documentElement.classList.add('ctp-palette-open')
    input.value = initial || ''
    buttons.forEach(b => b.setAttribute('aria-expanded', 'true'))
    render(input.value, null, '')
    refresh()
    setTimeout(function () { input.focus(); input.select() }, 0)
  }

  function close () {
    if (!root || root.hidden) return
    root.hidden = true
    seq++ // drop answers still on the way
    document.documentElement.classList.remove('ctp-palette-open')
    buttons.forEach(b => b.setAttribute('aria-expanded', 'false'))
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus() } catch (e) {} }
  }

  // Ctrl+K / Cmd+K anywhere, before the editor sees it (capture phase).
  // This takes over the Sublime keymap's Ctrl+K chords in the editor (README).
  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault()
      e.stopPropagation()
      if (root && !root.hidden) close()
      else open()
    }
  }, true)

  // a search button next to every notification bell (the slot is shown for signed-in users)
  const buttons = []
  document.querySelectorAll('.ctp-bell-slot').forEach(function (slot) {
    const b = el('button', 'ctp-bell ctp-search-btn')
    b.type = 'button'
    b.title = '搜尋（' + KEY_LABEL + '）'
    b.setAttribute('aria-label', '搜尋筆記與指令')
    b.setAttribute('aria-haspopup', 'dialog')
    b.setAttribute('aria-expanded', 'false')
    b.innerHTML = '<i class="fa fa-search" aria-hidden="true"></i>'
    b.addEventListener('click', function (e) { e.stopPropagation(); open() })
    slot.insertBefore(b, slot.firstChild)
    buttons.push(b)
  })

  // other openers (the editor's phone menu: feature 32)
  document.querySelectorAll('.ctp-palette-open').forEach(function (a) {
    a.style.cursor = 'pointer'
    a.addEventListener('click', function (e) { e.preventDefault(); open() })
  })

  window.lilithPalette = { open, close }
})()
