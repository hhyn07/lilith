'use strict'
// Lilith (feature 31): [[note title]] links.
//   GET  /lilith/wiki/:title?from=<page path>   open the note with that title (or offer to create it)
//   POST /api/lilith/wiki/exists                 which of these titles have a note (marks missing links)
//   GET  /api/lilith/notes/:noteId/backlinks     notes linking to this one

const Router = require('express').Router
const bodyParser = require('body-parser')
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

const config = require('../config')
const errors = require('../errors')
const logger = require('../logger')
const models = require('../models')
const wiki = require('../wiki')
const noteUtil = require('./note/util')
const limits = require('./middleware/rateLimit')

const wikiRouter = module.exports = Router()
const jsonParser = bodyParser.json({ limit: '16kb' })
const MAX_TITLES = 100

const limit = rateLimit({
  windowMs: 60 * 1000,
  limit: 240,
  keyGenerator: (req) => req.user ? req.user.id : ipKeyGenerator(req.ip),
  handler: (req, res) => errors.errorTooManyRequests(res)
})

function handle (fn) {
  return (req, res) => fn(req, res).catch(err => {
    logger.error('wiki: ' + (err && err.stack ? err.stack : err))
    if (!res.headersSent) res.status(500).json({ error: '發生錯誤' })
  })
}

wikiRouter.get('/lilith/wiki/:title', limit, handle(async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : ''
  const found = await wiki.resolve(req, req.params.title, from)
  if (found && found.note) return res.redirect(found.href)
  res.status(404).render('wiki-missing.ejs', {
    title: wiki.cleanTitle(req.params.title),
    signin: req.isAuthenticated(),
    canCreate: req.isAuthenticated() && !config.disableNoteCreation
  })
}))

wikiRouter.post('/api/lilith/wiki/exists', limit, jsonParser, handle(async (req, res) => {
  if (!req.is('application/json')) return res.status(415).json({ error: '需要 JSON' })
  const titles = Array.isArray(req.body && req.body.titles) ? req.body.titles.filter(t => typeof t === 'string').slice(0, MAX_TITLES) : []
  const from = typeof req.body.from === 'string' ? req.body.from : ''
  const out = {}
  // the pool is worked out once for all titles (review fix), then one small query per title
  const ctx = await wiki.context(req, from)
  for (const t of Array.from(new Set(titles.map(wiki.cleanTitle).filter(Boolean)))) {
    const found = await wiki.resolveIn(ctx, t)
    out[t] = !!(found && found.note)
  }
  res.set('Cache-Control', 'no-store')
  res.json({ exists: out })
}))

// the "建立" button of the missing-link page: a note whose title is exactly the link's
// (review fix: the old way, "# " + title, read "a*b*c" as "abc" and made a new note per click)
const limitNewNotes = config.rateLimitNewNotes > 0 ? limits.newNotes : (req, res, next) => next()
wikiRouter.post('/api/lilith/wiki/create', limitNewNotes, jsonParser, handle(async (req, res) => {
  if (!req.isAuthenticated()) return res.status(401).json({ error: '請先登入' })
  if (!req.is('application/json')) return res.status(415).json({ error: '需要 JSON' })
  if (config.disableNoteCreation) return res.status(403).json({ error: '不能建立筆記' })
  const title = wiki.cleanTitle(req.body && req.body.title)
  if (!title) return res.status(400).json({ error: '沒有標題' })
  // clicked twice, or created meanwhile: open the one there is
  const found = await wiki.resolve(req, title, '')
  if (found.note) return res.json({ href: found.href, created: false })
  const content = wiki.newNoteContent(title)
  const note = await models.Note.create({ ownerId: req.user.id, content, title: models.Note.parseNoteTitle(content) })
  res.status(201).json({ href: config.serverURL + '/' + encodeURIComponent(models.Note.encodeNoteId(note.id)), created: true })
}))

wikiRouter.get('/api/lilith/notes/:noteId/backlinks', limit, handle(async (req, res) => {
  const id = await new Promise((resolve) => models.Note.parseNoteId(req.params.noteId, (err, v) => resolve(err ? null : v)))
  let note = id ? await models.Note.findOne({ where: { id } }) : null
  if (!note) note = await models.Note.findOne({ where: { shortid: String(req.params.noteId).slice(0, 50) } })
  if (!note || !noteUtil.checkViewPermission(req, note)) return res.status(404).json({ error: '找不到這篇筆記' })
  res.set('Cache-Control', 'no-store')
  res.json({ backlinks: await wiki.backlinks(req, note) })
}))
