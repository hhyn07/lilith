'use strict'
// Lilith (feature 29): GET /api/lilith/search?q=  full-text search for the
// command palette (feature 30). Signed-in users only; searches the notes the
// user may read (lib/search.js). An empty q lists the recently changed notes.

const Router = require('express').Router
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

const errors = require('../errors')
const logger = require('../logger')
const search = require('../search')

const searchRouter = module.exports = Router()

// the palette searches as you type (debounced); this only stops a runaway script
const searchLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  keyGenerator: (req) => req.user ? req.user.id : ipKeyGenerator(req.ip),
  handler: (req, res) => errors.errorTooManyRequests(res)
})

searchRouter.get('/api/lilith/search', searchLimit, async function (req, res) {
  if (!req.isAuthenticated()) return res.status(401).json({ error: '請先登入' })
  try {
    const limit = parseInt(req.query.limit, 10) || undefined
    res.set('Cache-Control', 'no-store')
    res.json(await search.search(req.user.id, typeof req.query.q === 'string' ? req.query.q : '', { limit }))
  } catch (err) {
    logger.error('search: failed: ' + err)
    res.status(500).json({ error: '搜尋失敗' })
  }
})
