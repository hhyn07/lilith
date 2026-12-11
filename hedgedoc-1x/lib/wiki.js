'use strict'
// Lilith (feature 31): [[note title]] links and backlinks.
//
// The notes a link may point to (the "pool"):
//   - the reader's own notes, team notes and history notes (as in search: notes the
//     reader can already find), whatever their permission (still checked below), and
//   - of the author / the team of the note the link is in: only the notes that are
//     already listed publicly (home page cards, team page: freely / editable / locked),
//     so a published note's [[links]] work for its readers.
// (review fix) Not all of the author's notes: that let anyone find "limited" /
// "protected" notes, so far reachable only through their random URL, by guessing titles.
// Only notes the reader may open count; trashed notes never do.

const book = require('./book')
const config = require('./config')
const models = require('./models')
const search = require('./search')
const teams = require('./teams')

const MAX_TITLE = 200
const MAX_BACKLINKS = 50
const LISTED = ['freely', 'editable', 'locked'] // as lib/publicNotes.js GUEST_READABLE

function parseNoteId (id) {
  return new Promise((resolve) => models.Note.parseNoteId(id, (err, noteId) => resolve(err ? null : noteId)))
}

function cleanTitle (s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
}

function likeEscape (s) {
  return String(s).replace(/[\\%_]/g, (c) => '\\' + c)
}

// "a b" -> "a%b": LIKE pattern that also matches "a  b" (titles are compared with
// spaces collapsed; the exact check is done in JS)
function loosePattern (title) {
  return title.split(' ').map(likeEscape).join('%')
}

// the note a page path belongs to: /<note>, /s/<shortid>, /p/<shortid>, /b/<book>[/<page>]
// -> { note, published } or null
async function noteFromPath (rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length > 500) return null
  let p = rawPath
  const prefix = config.urlPath ? '/' + config.urlPath : ''
  if (prefix && p.startsWith(prefix + '/')) p = p.slice(prefix.length)
  const parts = p.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s) } catch (e) { return s } })
  if (!parts.length) return null
  let note = null
  let published = false
  if ((parts[0] === 's' || parts[0] === 'p') && parts[1]) {
    published = parts[0] === 's'
    note = await models.Note.findOne({ where: { shortid: parts[1] } })
  } else if (parts[0] === 'b' && parts[1]) {
    const ref = parts[2] || parts[1]
    note = await models.Note.findOne({ where: { shortid: ref } })
    if (!note) { const id = await parseNoteId(ref); if (id) note = await models.Note.findOne({ where: { id } }) }
  } else {
    const id = await parseNoteId(parts[0])
    if (id) note = await models.Note.findOne({ where: { id } })
  }
  return note ? { note, published } : null
}

// may the request's user (or a guest) open the note? (note/util.js rules)
function canView (req, note) {
  return require('./web/note/util').checkViewPermission(req, note)
}

// SQL filter and replacements for the pool (see the top of this file)
async function poolWhere (req, fromNote) {
  const viewer = req.isAuthenticated() ? req.user.id : null
  const parts = []
  const replacements = { listed: LISTED }
  if (viewer) {
    parts.push('ownerId = :viewer')
    replacements.viewer = viewer
    const mine = await search.extraCandidates(viewer)
    if (mine.length) { parts.push('id IN (:mine)'); replacements.mine = mine }
  }
  if (fromNote) {
    if (fromNote.ownerId && fromNote.ownerId !== viewer) {
      parts.push('(ownerId = :author AND permission IN (:listed))')
      replacements.author = fromNote.ownerId
    }
    const team = teams.teamOfNote(fromNote.id)
    if (team && !(viewer && teams.roleIn(team, viewer))) { // members already have them in "mine"
      const ids = teams.notesOf(team)
      if (ids.length) { parts.push('(id IN (:teamNotes) AND permission IN (:listed))'); replacements.teamNotes = ids }
    }
  }
  if (!parts.length) return null
  return { sql: 'deletedAt IS NULL AND (' + parts.join(' OR ') + ')', replacements }
}

function hrefOf (note, published) {
  const ref = search.refOf(note)
  const markdown = models.Note.extractMeta(note.content || '').markdown
  if (book.isBook(markdown, config.serverURL)) return config.serverURL + '/b/' + encodeURIComponent(note.shortid)
  if (published) return config.serverURL + '/s/' + encodeURIComponent(note.shortid)
  return config.serverURL + '/' + encodeURIComponent(ref)
}

// what every lookup of one request shares (review fix: the pool is worked out once,
// not once per title)
async function context (req, fromPath) {
  const from = await noteFromPath(fromPath)
  const fromNote = from && canView(req, from.note) ? from.note : null
  return { req, from, fromNote, pool: await poolWhere(req, fromNote) }
}

// the note [[title]] points to: { title, note, href } (note null when there is none)
async function resolveIn (ctx, rawTitle) {
  const title = cleanTitle(rawTitle)
  if (!title || !ctx.pool) return { title, note: null }
  const { req, from, fromNote, pool } = ctx
  const rows = await models.sequelize.query(
    `SELECT * FROM Notes WHERE ${pool.sql} AND title LIKE :loose ESCAPE '\\' ORDER BY coalesce(lastchangeAt, updatedAt) DESC LIMIT 50`,
    { replacements: Object.assign({ loose: loosePattern(title) }, pool.replacements), model: models.Note, mapToModel: true })
  // same title once spaces are collapsed, without case (LIKE is case-insensitive for ASCII only)
  const lower = title.toLowerCase()
  const notes = rows.filter(n => cleanTitle(n.title).toLowerCase() === lower && canView(req, n))
  if (!notes.length) return { title, note: null }
  const viewer = req.isAuthenticated() ? req.user.id : null
  const fromTeam = fromNote ? teams.teamOfNote(fromNote.id) : null
  const score = (n) => (fromTeam && teams.teamOfNote(n.id) === fromTeam ? 4 : 0) +
    (fromNote && n.ownerId === fromNote.ownerId ? 2 : 0) + (viewer && n.ownerId === viewer ? 1 : 0)
  notes.sort((a, b) => score(b) - score(a)) // stable: the most recently changed first within a score
  const note = notes[0]
  return { title, note, href: hrefOf(note, !!(from && from.published)) }
}

async function resolve (req, rawTitle, fromPath) {
  return resolveIn(await context(req, fromPath), rawTitle)
}

// notes (that this reader may open) linking to `note`: [[its title]], or a markdown link to it
async function backlinks (req, note) {
  const pool = await poolWhere(req, note)
  if (!pool) return []
  const title = cleanTitle(note.title)
  const ors = []
  const replacements = Object.assign({ self: note.id }, pool.replacements)
  const hasTitle = title && title !== 'Untitled'
  if (hasTitle) {
    // a rough filter ("[[" somewhere, then the title); the exact rule is the regex below,
    // which also allows spaces inside the brackets: [[ Title ]] (review fix)
    ors.push("content LIKE :wiki ESCAPE '\\'")
    replacements.wiki = '%[[%' + loosePattern(title) + '%'
  }
  const refs = [models.Note.encodeNoteId(note.id), note.alias, note.shortid].filter(Boolean)
  refs.forEach((ref, i) => {
    ors.push(`content LIKE :ref${i}a ESCAPE '\\'`, `content LIKE :ref${i}b ESCAPE '\\'`)
    replacements[`ref${i}a`] = '%/' + likeEscape(ref) + ')%'
    replacements[`ref${i}b`] = '%/' + likeEscape(ref) + '#%'
  })
  if (!ors.length) return []
  const rows = await models.sequelize.query(
    `SELECT * FROM Notes WHERE ${pool.sql} AND id != :self AND (${ors.join(' OR ')})
       ORDER BY coalesce(lastchangeAt, updatedAt) DESC LIMIT 200`,
    { replacements, model: models.Note, mapToModel: true })
  const titleRe = hasTitle ? new RegExp('\\[\\[\\s*' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+') + '\\s*(\\||\\]\\])', 'i') : null
  return rows.filter(n => canView(req, n)).filter(n => {
    const c = n.content || ''
    if (titleRe && titleRe.test(c)) return true
    return refs.some(ref => c.includes('/' + ref + ')') || c.includes('/' + ref + '#'))
  }).slice(0, MAX_BACKLINKS).map(n => ({
    title: n.title || 'Untitled',
    href: hrefOf(n, false),
    snippet: snippetAround(n.content, titleRe, refs),
    time: new Date(n.lastchangeAt || n.updatedAt).getTime()
  }))
}

function snippetAround (content, titleRe, refs) {
  const text = String(content || '')
  const m = titleRe ? titleRe.exec(text) : null
  let at = m ? m.index : -1
  if (at === -1) refs.some(ref => { at = text.indexOf('/' + ref); return at !== -1 })
  const start = Math.max(0, at - 40)
  return search.plainText(text.slice(start, start + 160))
}

// the content of a new note titled `title`, whatever characters it has: the title goes in
// the YAML front matter (a "# a*b*c" heading would be read as "abc", review fix), the
// heading shows it with the markdown characters escaped
function newNoteContent (title) {
  const shown = title.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, '\\$&')
  return '---\ntitle: ' + JSON.stringify(title) + '\n---\n\n# ' + shown + '\n\n'
}

module.exports = { resolve, resolveIn, context, backlinks, noteFromPath, cleanTitle, newNoteContent }
