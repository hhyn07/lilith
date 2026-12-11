// Tests for feature 31: the [[link]] markdown rule (public/js/lib/wikilink.js) and
// lib/wiki.js (which note a link opens, backlinks), on an in-memory database.
// Usage: node test-wikilink.js <hedgedoc-1x dir>; prints "ok N" or the failures (ASCII only).
process.env.NODE_ENV = 'test'
process.env.CMD_DB_URL = 'sqlite::memory:'

const path = require('path')
const hd = path.resolve(process.argv[2] || '.')
process.chdir(hd)

const logger = require(path.join(hd, 'lib', 'logger'))
logger.transports.forEach((t) => { t.level = 'error' })
const markdownit = require(path.join(hd, 'node_modules', 'markdown-it'))
const wikilink = require(path.join(hd, 'public', 'js', 'lib', 'wikilink.js'))
const models = require(path.join(hd, 'lib', 'models'))
const wiki = require(path.join(hd, 'lib', 'wiki'))
const migration = require(path.join(hd, 'lib', 'migrations', '20261127120000-lilith-search.js'))

const fails = []
let n = 0
function check (name, got, want) {
  n++
  if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(name + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want))
}

// ---- markdown rule ----
const md = markdownit().use(wikilink, { href: (t) => '/w/' + encodeURIComponent(t) })
const html = (s) => md.renderInline(s)
check('basic', html('see [[My Note]]'), 'see <a href="/w/My%20Note" class="ctp-wikilink" data-wiki-title="My Note">My Note</a>')
check('alias text', html('[[筆記|這裡]]'), '<a href="/w/%E7%AD%86%E8%A8%98" class="ctp-wikilink" data-wiki-title="筆記">這裡</a>')
check('spaces collapsed', html('[[  a   b ]]'), '<a href="/w/a%20b" class="ctp-wikilink" data-wiki-title="a b">a b</a>')
check('empty is text', html('[[ ]]'), '[[ ]]')
check('unclosed is text', html('[[abc'), '[[abc')
check('nested brackets are text', html('[[a[b]]'), '[[a[b]]')
check('[[x]](url) stays a normal link', html('[[x]](http://e.com)'), '<a href="http://e.com">[x]</a>')
check('html in title escaped', html('[[<img src=x onerror=1>]]'), '<a href="/w/%3Cimg%20src%3Dx%20onerror%3D1%3E" class="ctp-wikilink" data-wiki-title="&lt;img src=x onerror=1&gt;">&lt;img src=x onerror=1&gt;</a>')
check('quote in title escaped', html('[["q"]]'), '<a href="/w/%22q%22" class="ctp-wikilink" data-wiki-title="&quot;q&quot;">&quot;q&quot;</a>')
check('inside code untouched', html('`[[x]]`'), '<code>[[x]]</code>')
check('two links', (html('[[a]] and [[b]]').match(/ctp-wikilink/g) || []).length, 2)
check('task list unaffected', md.render('- [ ] todo'), '<ul>\n<li>[ ] todo</li>\n</ul>\n')

// ---- resolve / backlinks ----
const reqFor = (user) => ({ isAuthenticated: () => !!user, user: user || undefined })

async function main () {
  await models.sequelize.sync()
  await migration.up(models.sequelize.getQueryInterface())
  const alice = await models.User.create({ email: 'wiki-a@example.com', password: 'x' })
  const bob = await models.User.create({ email: 'wiki-b@example.com', password: 'x' })
  const mk = (owner, title, body, permission) => models.Note.create({ ownerId: owner.id, content: '# ' + title + '\n\n' + body, title, permission: permission || 'private' })

  const target = await mk(alice, 'Target Note', 'the target')
  const linker = await mk(alice, 'Linker', 'goes to [[target note]] here')
  const aliasLinker = await mk(alice, 'Alias linker', 'see [[Target Note|that one]]')
  const mdLinker = await mk(alice, 'Markdown linker', 'see [x](/' + models.Note.encodeNoteId(target.id) + ')')
  await mk(alice, 'Unrelated', 'no links, mentions Target Note in plain text')
  const bobPrivate = await mk(bob, 'Bob private', 'links [[Target Note]] secretly', 'private')
  const bobTarget = await mk(bob, 'Shared Title', 'bob version', 'editable')
  const aliceShared = await mk(alice, 'Shared Title', 'alice version', 'editable')
  const bobPage = await mk(bob, 'Bob page', 'see [[Shared Title]]', 'editable')

  const A = reqFor(alice)
  const B = reqFor(bob)
  const guest = reqFor(null)

  let r = await wiki.resolve(A, 'TARGET note', '/' + models.Note.encodeNoteId(linker.id))
  check('resolve: case-insensitive title', r.note && r.note.id, target.id)
  check('resolve: href to the editor', /\/[A-Za-z0-9_-]{10,}$/.test(r.href), true)
  r = await wiki.resolve(A, 'Target Note', '/s/' + linker.shortid)
  check('resolve: from a published page -> published href', r.href.endsWith('/s/' + target.shortid), true)
  r = await wiki.resolve(A, 'Nothing like this', '')
  check('resolve: missing', r.note, null)
  r = await wiki.resolve(B, 'Target Note', '/' + models.Note.encodeNoteId(bobPrivate.id))
  check('resolve: never a note the reader may not open', r.note, null)
  r = await wiki.resolve(guest, 'Target Note', '/s/' + linker.shortid)
  check('resolve: guest, private target', r.note, null)
  // same title from two owners: the author of the linking note wins
  r = await wiki.resolve(A, 'Shared Title', '/s/' + bobPage.shortid)
  check('resolve: author of the linking page wins', r.note && r.note.id, bobTarget.id)
  r = await wiki.resolve(A, 'Shared Title', '/' + models.Note.encodeNoteId(aliceShared.id))
  check('resolve: own note wins elsewhere', r.note && r.note.id, aliceShared.id)
  r = await wiki.resolve(guest, 'Shared Title', '/s/' + bobPage.shortid)
  check('resolve: guest on a published page', r.note && r.note.id, bobTarget.id)
  r = await wiki.resolve(guest, 'Shared Title', '/garbage/path/../x')
  check('resolve: guest without a page', r === null || r.note === null, true)

  let b = (await wiki.backlinks(A, target)).map(x => x.title).sort()
  check('backlinks: [[title]], [[title|text]], markdown link; not plain text, not private others', b, ['Alias linker', 'Linker', 'Markdown linker'])
  check('backlinks: snippet shows the link', /target note/i.test((await wiki.backlinks(A, target)).find(x => x.title === 'Linker').snippet), true)
  b = (await wiki.backlinks(B, target)).map(x => x.title).sort()
  // (the API answers 404 before this: bob may not open alice's private target; here only
  // the filter is tested) bob sees his own note, none of alice's private ones
  check('backlinks: other reader sees only what they may open', b, ['Bob private'])
  await models.Note.destroy({ where: { id: aliasLinker.id } })
  b = (await wiki.backlinks(A, target)).map(x => x.title).sort()
  check('backlinks: trashed notes left out', b, ['Linker', 'Markdown linker'])
  void mdLinker

  // ---- review fixes ----
  // (2) another reader cannot find the author's unlisted notes by guessing titles
  const eve = await models.User.create({ email: 'wiki-e@example.com', password: 'x' })
  const E = reqFor(eve)
  await mk(bob, 'Salary 2026', 'unlisted', 'limited')
  const bobDiary = await mk(bob, 'Diary', 'see [[Bob page]]', 'protected')
  r = await wiki.resolve(E, 'Salary 2026', '/s/' + bobPage.shortid)
  check('review 2: unlisted note of the author not found by others', r.note, null)
  r = await wiki.resolve(B, 'Salary 2026', '/s/' + bobPage.shortid)
  check('review 2: the author finds it', !!r.note, true)
  r = await wiki.resolve(E, 'Shared Title', '/s/' + bobPage.shortid)
  check('review 2: listed (editable) notes of the author still work', r.note && r.note.id, bobTarget.id)
  b = (await wiki.backlinks(E, bobPage)).map(x => x.title)
  check('review 2: backlinks do not reveal unlisted notes to others', b, [])
  b = (await wiki.backlinks(B, bobPage)).map(x => x.title)
  check('review 2: the author sees them', b, [bobDiary.title])
  // (4) a title with markdown characters survives creation
  const odd = 'a*b*c [x] #1'
  const content = wiki.newNoteContent(odd)
  check('review 4: title kept', models.Note.parseNoteTitle(content), odd)
  const oddNote = await models.Note.create({ ownerId: alice.id, content, title: models.Note.parseNoteTitle(content) })
  r = await wiki.resolve(A, odd, '')
  check('review 4: and the link finds it', r.note && r.note.id, oddNote.id)
  // (4b) a stored title with two spaces still matches
  const spaced = await models.Note.create({ ownerId: alice.id, content: '---\ntitle: "two  spaces"\n---\n', title: 'two  spaces' })
  r = await wiki.resolve(A, 'two spaces', '')
  check('review 4b: spaces collapsed on both sides', r.note && r.note.id, spaced.id)
  // (6) spaces inside the brackets count as a backlink
  const spacedLink = await mk(alice, 'Spaced link', 'see [[ Target Note ]] too')
  b = (await wiki.backlinks(A, target)).map(x => x.title)
  check('review 6: [[ Title ]] is a backlink', b.includes(spacedLink.title), true)

  // ---- page paths ----
  const p = await wiki.noteFromPath('/b/' + linker.shortid + '/' + target.shortid)
  check('noteFromPath: book page', p && p.note.id, target.id)
  check('noteFromPath: junk', await wiki.noteFromPath('/%E0%A4%A'), null)
}

main().then(() => {
  console.log(fails.length ? fails.join('\n') : 'ok ' + n)
  process.exit(fails.length ? 1 : 0)
}, (err) => { console.log('error ' + (err && err.stack)); process.exit(2) })
