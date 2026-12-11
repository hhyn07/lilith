'use strict'
// Lilith (feature 31): [[筆記標題]] and [[筆記標題|顯示文字]] links between notes.
//
// Renders <a class="ctp-wikilink" href="<server>/lilith/wiki/<title>?from=<note>">.
// The server (lib/web/wikiRouter.js) finds the note with that title that the reader
// may open, or offers to create it. lilith-links.js marks links whose note is missing
// and shows the backlinks under the note.
// CommonJS so the unit test can load it in Node.

const MAX_TITLE = 200

function cleanTitle (s) {
  return String(s).replace(/\s+/g, ' ').trim()
}

// "Title|text" -> { title, text }
function parseInner (inner) {
  const bar = inner.indexOf('|')
  const title = cleanTitle(bar === -1 ? inner : inner.slice(0, bar))
  const text = bar === -1 ? title : cleanTitle(inner.slice(bar + 1)) || title
  return { title, text }
}

// options.href(title) -> the link target (the browser passes one that knows the server URL
// and the current note)
module.exports = function wikilinkPlugin (md, options) {
  const opts = options || {}
  const hrefOf = opts.href || ((title) => '/lilith/wiki/' + encodeURIComponent(title))

  function rule (state, silent) {
    const src = state.src
    const start = state.pos
    if (src.charCodeAt(start) !== 0x5B /* [ */ || src.charCodeAt(start + 1) !== 0x5B) return false
    const end = src.indexOf(']]', start + 2)
    if (end === -1) return false
    const inner = src.slice(start + 2, end)
    // one line, no brackets inside, not empty, not too long
    if (!inner.trim() || inner.length > MAX_TITLE || /[[\]\n\r]/.test(inner)) return false
    // "[[x]](url)" is an ordinary link whose text is "[x]"
    if (src.charCodeAt(end + 2) === 0x28 /* ( */) return false
    const { title, text } = parseInner(inner)
    if (!title) return false
    if (!silent) {
      const open = state.push('link_open', 'a', 1)
      open.attrs = [['href', hrefOf(title)], ['class', 'ctp-wikilink'], ['data-wiki-title', title]]
      const t = state.push('text', '', 0)
      t.content = text
      state.push('link_close', 'a', -1)
    }
    state.pos = end + 2
    return true
  }

  // before the normal link rule, which would otherwise read "[[x]]" as "[" + reference "[x]"
  md.inline.ruler.before('link', 'lilith_wikilink', rule)
}

module.exports.parseInner = parseInner
