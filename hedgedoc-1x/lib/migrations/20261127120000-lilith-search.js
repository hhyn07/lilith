'use strict'
// Lilith (feature 29): full-text search over note titles and contents.
//
// SQLite only: an FTS5 table with the trigram tokenizer (matches any 3+ characters,
// so Chinese / Japanese work without a word splitter). It keeps its own copy of
// the text, keyed by the note's UUID (not by rowid: Notes has a UUID primary key,
// and its implicit rowid may change on VACUUM). Triggers keep it in step with Notes,
// whatever writes the note (editor, realtime save, list menu, API).
// Other databases get no index; lib/search.js then falls back to LIKE.

const TRIGGERS = ['lilith_search_ai', 'lilith_search_au', 'lilith_search_ad']

function isSqlite (queryInterface) {
  return queryInterface.sequelize.getDialect() === 'sqlite'
}

module.exports = {
  up: async function (queryInterface) {
    if (!isSqlite(queryInterface)) return
    const q = (sql) => queryInterface.sequelize.query(sql)
    await q("CREATE VIRTUAL TABLE IF NOT EXISTS LilithNoteSearch USING fts5(noteId UNINDEXED, title, content, tokenize = 'trigram')")
    await q(`CREATE TRIGGER IF NOT EXISTS lilith_search_ai AFTER INSERT ON Notes BEGIN
      INSERT INTO LilithNoteSearch (noteId, title, content) VALUES (new.id, coalesce(new.title, ''), coalesce(new.content, ''));
    END`)
    await q(`CREATE TRIGGER IF NOT EXISTS lilith_search_au AFTER UPDATE OF title, content ON Notes BEGIN
      DELETE FROM LilithNoteSearch WHERE noteId = old.id;
      INSERT INTO LilithNoteSearch (noteId, title, content) VALUES (new.id, coalesce(new.title, ''), coalesce(new.content, ''));
    END`)
    await q(`CREATE TRIGGER IF NOT EXISTS lilith_search_ad AFTER DELETE ON Notes BEGIN
      DELETE FROM LilithNoteSearch WHERE noteId = old.id;
    END`)
    // the notes that already exist
    await q('DELETE FROM LilithNoteSearch')
    await q("INSERT INTO LilithNoteSearch (noteId, title, content) SELECT id, coalesce(title, ''), coalesce(content, '') FROM Notes")
  },

  down: async function (queryInterface) {
    if (!isSqlite(queryInterface)) return
    for (const t of TRIGGERS) await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS ' + t)
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS LilithNoteSearch')
  }
}
