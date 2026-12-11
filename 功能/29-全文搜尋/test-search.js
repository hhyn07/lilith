// Integration test for lib/search.js (feature 29), on an in-memory database.
// Usage: node test-search.js <hedgedoc-1x dir>; prints "ok N" or the failures (ASCII only).
process.env.NODE_ENV = 'test'
process.env.CMD_DB_URL = 'sqlite::memory:'

const path = require('path')
const hd = path.resolve(process.argv[2] || '.')
process.chdir(hd)

const logger = require(path.join(hd, 'lib', 'logger'))
logger.transports.forEach((t) => { t.level = 'error' })
const models = require(path.join(hd, 'lib', 'models'))
const search = require(path.join(hd, 'lib', 'search'))
const migration = require(path.join(hd, 'lib', 'migrations', '20261127120000-lilith-search.js'))

const fails = []
let n = 0
function check (name, got, want) {
  n++
  if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(name + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want))
}
const titles = (r) => r.results.map(x => x.title).sort()

async function main () {
  await models.sequelize.sync()
  // one note made before the index exists: the migration must pick it up
  const alice = await models.User.create({ email: 'search-a@example.com', password: 'x' })
  const bob = await models.User.create({ email: 'search-b@example.com', password: 'x' })
  await models.Note.create({ ownerId: alice.id, content: '# Before index\n\nolder text about quantum', title: 'Before index', permission: 'private' })
  await migration.up(models.sequelize.getQueryInterface())
  search._reset()

  const mk = (owner, title, body, permission) => models.Note.create({ ownerId: owner.id, content: '# ' + title + '\n\n' + body, title, permission: permission || 'private' })
  const a1 = await mk(alice, 'Meeting notes', 'We talked about the 資訊安全 plan and 期中報告.')
  await mk(alice, '購物清單', 'milk, eggs, 咖啡豆')
  await mk(bob, 'Bob secret', 'quantum secret of bob', 'private')
  const bobPublic = await mk(bob, 'Bob public', 'quantum public of bob', 'editable')

  // ---- basics ----
  let r = await search.search(alice.id, 'quantum')
  check('index used', r.index, 'fts5')
  check('pre-existing note is indexed', titles(r), ['Before index'])
  r = await search.search(alice.id, '資訊安全')
  check('CJK 4 chars (fts)', titles(r), ['Meeting notes'])
  r = await search.search(alice.id, '咖啡')
  check('CJK 2 chars (like fallback)', titles(r), ['購物清單'])
  r = await search.search(alice.id, 'MEETING')
  check('case-insensitive', titles(r), ['Meeting notes'])
  r = await search.search(alice.id, 'meeting 期中')
  check('AND of terms', titles(r), ['Meeting notes'])
  r = await search.search(alice.id, 'meeting 咖啡')
  check('AND with no common note', r.results.length, 0)
  r = await search.search(alice.id, '"about the"')
  check('quoted phrase', titles(r), ['Meeting notes'])
  r = await search.search(alice.id, '100%')
  check('LIKE wildcard escaped', r.results.length, 0)
  r = await search.search(alice.id, '"')
  check('lone quote does not throw', Array.isArray(r.results), true)

  // ---- permissions ----
  r = await search.search(alice.id, 'bob')
  check('other users notes not in history are not searched', r.results.length, 0)
  // put both of bob's notes in alice's history
  const history = {}
  for (const note of [bobPublic, await models.Note.findOne({ where: { title: 'Bob secret' } })]) {
    const id = models.Note.encodeNoteId(note.id)
    history[id] = { id, text: note.title, time: Date.now(), tags: [], pinned: false }
  }
  await models.User.update({ history: JSON.stringify(Object.values(history)) }, { where: { id: alice.id } })
  r = await search.search(alice.id, 'of bob')
  check('history is cached for a moment (15 s)', titles(r), [])
  search._reset()
  r = await search.search(alice.id, 'of bob')
  check('history note readable, private one hidden', titles(r), ['Bob public'])

  // ---- index stays in step ----
  await a1.update({ content: '# Meeting notes\n\nnow about 魔法少女', title: 'Meeting notes' })
  r = await search.search(alice.id, '資訊安全')
  check('update removes old text', r.results.length, 0)
  r = await search.search(alice.id, '魔法少女')
  check('update adds new text', titles(r), ['Meeting notes'])
  // the same calls as the trash (noteListRouter.js). Not a1.destroy({ force: true }):
  // that instance form also deletes the owner (upstream belongsTo onDelete/hooks, see README E1)
  await models.Note.destroy({ where: { id: a1.id } }) // paranoid: goes to the trash
  r = await search.search(alice.id, '魔法少女')
  check('trashed note hidden', r.results.length, 0)
  await models.Note.destroy({ where: { id: a1.id }, force: true })
  const left = await models.sequelize.query('SELECT count(*) AS c FROM LilithNoteSearch WHERE noteId = :id', { replacements: { id: a1.id }, type: models.Sequelize.QueryTypes.SELECT })
  check('hard delete removes index row', left[0].c, 0)
  check('owner survives the hard delete', !!(await models.User.findByPk(alice.id)), true)

  // ---- output ----
  r = await search.search(alice.id, 'eggs')
  const hit = r.results[0] || {}
  check('snippet contains the term', /eggs/.test(hit.snippet || ''), true)
  check('href to the editor', /\/[A-Za-z0-9_-]+$/.test(hit.href || ''), true)
  r = await search.search(alice.id, '')
  check('empty query lists recent notes', r.results.length >= 2, true)

  // ---- helpers ----
  check('plainText drops markdown', search.plainText('---\ntitle: x\n---\n# Head\n\n- [x] **bold** `code` [link](http://a) [[Wiki|shown]] my_var\n###### tags: `t`'), 'Head bold code link shown my_var tags: t')
  check('parseQuery', search.parseQuery('  A  "b c"  a  '), ['a', 'b c'])
  check('ftsPhrase escapes quotes', search.ftsPhrase('x"y'), '"x""y"')
  check('likePattern escapes', search.likePattern('5%_\\'), '%5\\%\\_\\\\%')

  // ---- migration down / up again ----
  await migration.down(models.sequelize.getQueryInterface())
  search._reset()
  r = await search.search(alice.id, 'eggs')
  check('without the index: LIKE fallback', [r.index, titles(r)], ['like', ['購物清單']])
}

main().then(() => {
  console.log(fails.length ? fails.join('\n') : 'ok ' + n)
  process.exit(fails.length ? 1 : 0)
}, (err) => { console.log('error ' + (err && err.stack)); process.exit(2) })
