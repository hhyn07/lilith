'use strict'
// Lilith (feature 29): full-text search over the notes a user may read.
//
// Which notes: the user's own, their teams' notes, and notes in their history
// (the "紀錄" list) that they may still read. Trashed notes are left out.
// How: terms of 3+ characters go through the FTS5 trigram index
// (migration 20261127120000-lilith-search); shorter terms, or a database
// without the index, use LIKE. Every term must match (AND).

const Sequelize = require('sequelize')

const config = require('./config')
const history = require('./history')
const logger = require('./logger')
const models = require('./models')
const teams = require('./teams')
const book = require('./book')

const MAX_QUERY = 100
const MAX_TERMS = 6
const MAX_CANDIDATES = 2000
const MAX_RESULTS = 30
const MAX_ROWS = 500 // rows scored per search ("total" never goes above this)
const SNIPPET_BEFORE = 30
const SNIPPET_LENGTH = 120

let ftsReady = null // null: not checked yet

async function hasIndex () {
  if (ftsReady !== null) return ftsReady
  try {
    if (models.sequelize.getDialect() !== 'sqlite') {
      ftsReady = false
    } else {
      const rows = await models.sequelize.query(
        "SELECT name FROM sqlite_master WHERE name IN ('LilithNoteSearch', 'lilith_search_ai', 'lilith_search_au', 'lilith_search_ad')",
        { type: Sequelize.QueryTypes.SELECT })
      const names = rows.map(r => r.name)
      if (names.includes('LilithNoteSearch') && names.length < 4) {
        // (review fix) a later migration that rebuilds the Notes table (SQLite changeColumn /
        // removeColumn) drops its triggers: build them and the index again
        logger.warn('search: index triggers missing, rebuilding the search index')
        await require('./migrations/20261127120000-lilith-search.js').up(models.sequelize.getQueryInterface())
      }
      ftsReady = names.includes('LilithNoteSearch')
    }
  } catch (err) {
    logger.error('search: index check failed: ' + err)
    ftsReady = false
  }
  return ftsReady
}

// "a  b" -> ['a', 'b']; quotes keep spaces: '"a b" c' -> ['a b', 'c']
function parseQuery (raw) {
  // eslint-disable-next-line no-control-regex
  const q = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_QUERY)
  const terms = []
  const re = /"([^"]+)"|(\S+)/g
  let m
  while ((m = re.exec(q)) && terms.length < MAX_TERMS) {
    const t = (m[1] || m[2]).trim().toLowerCase()
    if (t && !terms.includes(t)) terms.push(t)
  }
  return terms
}

function likePattern (term) {
  return '%' + term.replace(/[\\%_]/g, (c) => '\\' + c) + '%'
}

function ftsPhrase (term) {
  return '"' + term.replace(/"/g, '""') + '"'
}

// may this signed-in user read the note? (same rules as note/util.js checkViewPermission)
function readable (note, userId) {
  return note.ownerId === userId || !!teams.roleForNote(note.id, userId) || note.permission !== 'private'
}

function parseNoteId (id) {
  return new Promise((resolve) => {
    models.Note.parseNoteId(id, (err, noteId) => resolve(err ? null : noteId))
  })
}

// The note ids of a user's history, kept for a short while (review fix): turning each
// history entry into an id takes a few queries, and search runs on every keystroke,
// [[link]] checks on every preview. Only which notes are looked at comes from here;
// whether the user may open them is always checked on the rows themselves.
const HISTORY_CACHE_MS = 15 * 1000
const HISTORY_CACHE_MAX = 500
const historyCache = new Map() // userId -> { at, ids }
async function historyIds (userId) {
  const hit = historyCache.get(userId)
  if (hit && Date.now() - hit.at < HISTORY_CACHE_MS) return hit.ids
  const entries = await new Promise((resolve) => history.getHistory(userId, (err, h) => resolve(err ? null : h)))
  const listIds = entries ? Object.keys(entries).slice(0, MAX_CANDIDATES) : []
  const ids = (await Promise.all(listIds.map(parseNoteId))).filter(Boolean)
  if (historyCache.size >= HISTORY_CACHE_MAX) historyCache.delete(historyCache.keys().next().value)
  historyCache.set(userId, { at: Date.now(), ids })
  return ids
}

// ids (UUIDs) of the notes in the user's teams and history; owned notes are
// matched in SQL by ownerId. Teams are read fresh (in memory, cheap).
async function extraCandidates (userId) {
  const ids = new Set()
  teams.teamsOf(userId).forEach(({ teamId }) => teams.notesOf(teamId).forEach(id => ids.add(id)))
  ;(await historyIds(userId)).forEach(id => ids.add(id))
  return Array.from(ids).slice(0, MAX_CANDIDATES)
}

// readable text of a note: markdown marks dropped (approximate; only for the snippet)
function plainText (content) {
  return String(content || '')
    .replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\r?\n/, '') // YAML front matter
    .replace(/^```.*$/gm, '') // code fences (the code itself stays)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images -> alt text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links -> text
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => b || a) // [[wiki links]]
    .replace(/^[ \t]*(?:#{1,6}|>+|[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '') // headings, quotes, lists, tasks
    .replace(/[`*]+|~~/g, '') // (underscores stay: snake_case words)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// the text around the first match, on one line
function snippetOf (content, terms) {
  const text = plainText(content)
  if (!terms.length) return text.slice(0, SNIPPET_LENGTH)
  const lower = text.toLowerCase()
  let at = -1
  for (const t of terms) {
    const i = lower.indexOf(t)
    if (i !== -1 && (at === -1 || i < at)) at = i
  }
  if (at === -1) return text.slice(0, SNIPPET_LENGTH)
  const start = Math.max(0, at - SNIPPET_BEFORE)
  return (start > 0 ? '…' : '') + text.slice(start, start + SNIPPET_LENGTH) + (start + SNIPPET_LENGTH < text.length ? '…' : '')
}

function countOf (haystack, term) {
  let n = 0
  let i = haystack.indexOf(term)
  while (i !== -1 && n < 50) { n++; i = haystack.indexOf(term, i + term.length) }
  return n
}

function refOf (note) {
  return note.alias || models.Note.encodeNoteId(note.id)
}

// search(userId, q) -> { results: [...], index: 'fts5' | 'like' }
// with an empty q: the recently changed notes, for the command palette
async function search (userId, rawQuery, options = {}) {
  const terms = parseQuery(rawQuery)
  const limit = Math.min(options.limit || MAX_RESULTS, MAX_RESULTS)
  const useFts = await hasIndex()
  const extra = await extraCandidates(userId)

  const where = ['n.deletedAt IS NULL', extra.length ? '(n.ownerId = :userId OR n.id IN (:extra))' : 'n.ownerId = :userId']
  const replacements = { userId, extra }
  terms.forEach((term, i) => {
    if (useFts && Array.from(term).length >= 3) {
      where.push(`n.id IN (SELECT noteId FROM LilithNoteSearch WHERE LilithNoteSearch MATCH :fts${i})`)
      replacements['fts' + i] = ftsPhrase(term)
    } else {
      where.push(`(n.title LIKE :like${i} ESCAPE '\\' OR n.content LIKE :like${i} ESCAPE '\\')`)
      replacements['like' + i] = likePattern(term)
    }
  })
  // (review fix) notes whose title has the first term come first, so an old note with a
  // matching title is not cut off by the row limit
  if (terms.length) replacements.titleFirst = likePattern(terms[0])
  const rows = await models.sequelize.query(
    `SELECT n.id, n.ownerId, n.permission, n.title, n.content, n.alias, n.shortid, n.updatedAt, n.lastchangeAt
       FROM Notes n WHERE ${where.join(' AND ')}
       ORDER BY ${terms.length ? "CASE WHEN n.title LIKE :titleFirst ESCAPE '\\' THEN 0 ELSE 1 END, " : ''}coalesce(n.lastchangeAt, n.updatedAt) DESC LIMIT ${MAX_ROWS}`,
    { replacements, type: Sequelize.QueryTypes.SELECT })

  const scored = rows.filter(n => readable(n, userId)).map(n => {
    const lowerTitle = String(n.title || '').toLowerCase()
    const lowerContent = String(n.content || '').toLowerCase()
    let score = 0
    terms.forEach(t => {
      if (lowerTitle.includes(t)) score += 100
      score += Math.min(countOf(lowerContent, t), 20)
    })
    return { n, score, time: new Date(n.lastchangeAt || n.updatedAt).getTime() }
  })
  if (terms.length) scored.sort((a, b) => b.score - a.score || b.time - a.time)

  // only the shown results get their tags and book check (both render the markdown)
  const results = scored.slice(0, limit).map(({ n, score, time }) => {
    const markdown = models.Note.extractMeta(n.content || '').markdown
    const isBook = book.isBook(markdown, config.serverURL)
    const ref = refOf(n)
    let tags = []
    try { tags = models.Note.parseNoteInfo(n.content || '').tags || [] } catch (err) { tags = [] }
    return {
      id: ref,
      title: n.title || 'Untitled',
      snippet: snippetOf(n.content, terms),
      tags,
      owned: n.ownerId === userId,
      team: !!teams.teamOfNote(n.id),
      permission: n.permission,
      book: isBook,
      href: config.serverURL + (isBook ? '/b/' + encodeURIComponent(n.shortid) : '/' + encodeURIComponent(ref)),
      time,
      score
    }
  })
  return { terms, index: useFts ? 'fts5' : 'like', total: scored.length, results }
}

module.exports = { search, extraCandidates, readable, refOf, plainText, parseQuery, snippetOf, likePattern, ftsPhrase, _reset: () => { ftsReady = null; historyCache.clear() } }
