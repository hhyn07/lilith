# Feature 29: full-text search (SQLite FTS5 trigram index + LIKE for short terms)
. (Join-Path $PSScriptRoot '..\_lib\common.ps1')

$query = Join-Path $PSScriptRoot '..\_lib\db-query.js'

Test-Check 'SEARCH-1' 'integration test (in-memory database): matching, permissions, index kept in step' {
  $r = Invoke-Native 'node' @((Join-Path $PSScriptRoot 'test-search.js'), $script:Hd)
  $line = ($r.Out -split "`n" | Where-Object { $_ -match '^(ok \d+|error )' -or $_ -match ': got ' }) -join '; '
  if ($r.Code -eq 0 -and $line -match '^ok \d+') { $true } else { "failed: $line" }
}

Test-Check 'SEARCH-2' 'the index table and its three triggers exist' {
  $rows = @((Invoke-NodeScript $query @("SELECT name FROM sqlite_master WHERE name IN ('LilithNoteSearch','lilith_search_ai','lilith_search_au','lilith_search_ad')") | ConvertFrom-Json) | ForEach-Object { $_.name })
  if ($rows.Count -eq 4) { $true } else { 'found only: ' + ($rows -join ', ') + ' (start the server once to run the migration)' }
}

Test-Check 'SEARCH-3' 'every note has exactly one index row' {
  $o = (Invoke-NodeScript $query @("SELECT (SELECT count(*) FROM Notes) AS notes, (SELECT count(*) FROM LilithNoteSearch) AS idx, (SELECT count(*) FROM (SELECT noteId FROM LilithNoteSearch GROUP BY noteId HAVING count(*) > 1)) AS dup, (SELECT count(*) FROM LilithNoteSearch s WHERE NOT EXISTS (SELECT 1 FROM Notes n WHERE n.id = s.noteId)) AS orphan") | ConvertFrom-Json)[0]
  if ($o.notes -eq $o.idx -and $o.dup -eq 0 -and $o.orphan -eq 0) { $true } else { "notes $($o.notes), index rows $($o.idx), duplicated $($o.dup), orphan $($o.orphan)" }
}

Test-Check 'SEARCH-4' 'guests get 401 from the search API' {
  $r = Invoke-Http '/api/lilith/search?q=test'
  if ($r.Code -eq 401) { $true } else { "got $($r.Code)" }
}

Test-Check 'SEARCH-5' 'search only reads notes the user may open (readable() and deletedAt in the query)' {
  $s = Read-Utf8 'lib\search.js'
  if (-not $s.Contains("note.permission !== 'private'")) { return 'readable() rule changed' }
  if (-not $s.Contains('n.deletedAt IS NULL')) { return 'trashed notes are not excluded' }
  if (-not $s.Contains('.filter(n => readable(n, userId))')) { return 'results are not filtered by readable()' }
  $true
}

Test-Check 'SEARCH-6' 'eslint' {
  $r = Invoke-Native 'node_modules\.bin\eslint.cmd' @('--max-warnings', '0', 'lib\search.js', 'lib\web\searchRouter.js', 'lib\migrations\20261127120000-lilith-search.js')
  if ($r.Code -eq 0) { $true } else { $r.Out }
}

Complete-Checks '29-search'
