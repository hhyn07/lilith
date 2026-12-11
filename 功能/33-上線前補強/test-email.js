// Test for feature 33: e-mail addresses compared without case (lib/web/accountRules.js).
// Usage: node test-email.js <hedgedoc-1x dir>; prints "ok N" or the failures (ASCII only).
process.env.NODE_ENV = 'test'
process.env.CMD_DB_URL = 'sqlite::memory:'

const path = require('path')
const hd = path.resolve(process.argv[2] || '.')
process.chdir(hd)

const logger = require(path.join(hd, 'lib', 'logger'))
logger.transports.forEach((t) => { t.level = 'error' })
const models = require(path.join(hd, 'lib', 'models'))
const rules = require(path.join(hd, 'lib', 'web', 'accountRules'))

const fails = []
let n = 0
function check (name, got, want) {
  n++
  if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(name + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want))
}

async function main () {
  await models.sequelize.sync()
  check('normalize', rules.normalizeEmail('  Alice@Example.COM '), 'alice@example.com')
  check('normalize non-string', rules.normalizeEmail(null), '')

  // an account from before feature 33, stored with capitals
  const old = await models.User.create({ email: 'Old.User@Example.com', password: 'x' })
  check('old account found by lower case', (await rules.findUserByEmail('old.user@example.com') || {}).id, old.id)
  check('old account found by its own spelling', (await rules.findUserByEmail('Old.User@Example.com') || {}).id, old.id)
  check('old account found by other case', (await rules.findUserByEmail('OLD.USER@EXAMPLE.COM') || {}).id, old.id)
  check('unknown address', await rules.findUserByEmail('nobody@example.com'), null)
  check('empty address', await rules.findUserByEmail(''), null)
  check('LIKE characters are not wildcards', await rules.findUserByEmail('old_user@example.com'), null)

  // two old accounts that differ only in case: the exact spelling wins
  const twin = await models.User.create({ email: 'old.user@example.com', password: 'x' })
  check('exact match wins', (await rules.findUserByEmail('old.user@example.com') || {}).id, twin.id)
  check('exact match wins (other)', (await rules.findUserByEmail('Old.User@Example.com') || {}).id, old.id)
}

main().then(() => {
  console.log(fails.length ? fails.join('\n') : 'ok ' + n)
  process.exit(fails.length ? 1 : 0)
}, (err) => { console.log('error ' + (err && err.stack)); process.exit(2) })
