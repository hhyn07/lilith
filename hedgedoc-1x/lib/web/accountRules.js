'use strict'
// Lilith: user name and password rules (same as HackMD's sign-up page).
// Each check returns an error message in Chinese, or null when the value is fine.

const USERNAME_MAX_LENGTH = 50
const PASSWORD_MIN_LENGTH = 8
const PASSWORD_MAX_LENGTH = 128

const USERNAME_HINT = '僅允許 a-Z、0-9 以及 - 號（- 不能是第一個字元）'
const PASSWORD_HINT = `密碼長度須為 ${PASSWORD_MIN_LENGTH} 到 ${PASSWORD_MAX_LENGTH} 個字，且包含大小寫英文字母及數字`

function checkUsername (value) {
  if (typeof value !== 'string' || value.length === 0) return '請輸入使用者名稱'
  if (value.length > USERNAME_MAX_LENGTH) return `使用者名稱最多 ${USERNAME_MAX_LENGTH} 個字`
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(value)) return '使用者名稱' + USERNAME_HINT
  return null
}

function checkPassword (value) {
  if (typeof value !== 'string' ||
      value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH ||
      !/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/[0-9]/.test(value)) {
    return PASSWORD_HINT
  }
  return null
}

// (feature 33) e-mail addresses are compared without case: "Alice@x.com" and
// "alice@x.com" are one account. New addresses are stored in lower case; older ones
// keep their spelling and are still found.
function normalizeEmail (value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

// the account with this e-mail (any case), or null; an exact match wins
// (should two old accounts differ only in case)
async function findUserByEmail (email) {
  const models = require('../models')
  const Sequelize = require('sequelize')
  const raw = typeof email === 'string' ? email.trim() : ''
  if (!raw) return null
  const exact = await models.User.findOne({ where: { email: raw } })
  if (exact) return exact
  return models.User.findOne({ where: Sequelize.where(Sequelize.fn('lower', Sequelize.col('email')), normalizeEmail(raw)) })
}

module.exports = {
  normalizeEmail,
  findUserByEmail,
  USERNAME_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  USERNAME_HINT,
  PASSWORD_HINT,
  checkUsername,
  checkPassword
}
