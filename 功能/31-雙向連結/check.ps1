# Feature 31: [[note title]] links and backlinks
. (Join-Path $PSScriptRoot '..\_lib\common.ps1')

Test-Check 'WIKI-1' 'tests: markdown rule, which note a link opens, backlinks, permissions' {
  $r = Invoke-Native 'node' @((Join-Path $PSScriptRoot 'test-wikilink.js'), $script:Hd)
  $line = ($r.Out -split "`n" | Where-Object { $_ -match '^(ok \d+|error )' -or $_ -match ': got ' }) -join '; '
  if ($r.Code -eq 0 -and $line -match '^ok \d+') { $true } else { "failed: $line" }
}

Test-Check 'WIKI-2' 'the rule is in the markdown renderer and in the built bundle' {
  $e = Read-Utf8 'public\js\extra.js'
  if (-not $e.Contains("md.use(require('./lib/wikilink')")) { return 'not registered in extra.js' }
  $built = @(Get-ChildItem (Join-Path $script:Hd 'public\build') -Filter 'index.*.js' | Where-Object { [IO.File]::ReadAllText($_.FullName).Contains('lilith_wikilink') })
  if ($built.Count -eq 0) { return 'WARN: bundle not rebuilt (run webpack --config webpack.prod.js)' }
  $true
}

Test-Check 'WIKI-3' 'a link to a missing note: 404 page, guests are told to sign in' {
  $r = Invoke-Http '/lilith/wiki/no-such-note-check-31'
  if ($r.Code -ne 404) { return "got $($r.Code)" }
  if (-not $r.Body.Contains('ctp-wiki-missing')) { return 'not the wiki-missing page' }
  if ($r.Body.Contains('ctp-wiki-create')) { return 'guests should not get a create button' }
  $true
}

Test-Check 'WIKI-4' 'backlinks of a note nobody may see: 404' {
  $r = Invoke-Http '/api/lilith/notes/AAAAAAAAAAAAAAAAAAAAAA/backlinks'
  if ($r.Code -eq 404) { $true } else { "got $($r.Code)" }
}

Test-Check 'WIKI-5' 'routes are registered before the note router (which matches /:noteId/:action)' {
  $a = Read-Utf8 'app.js'
  $w = $a.IndexOf("require('./lib/web/wikiRouter')")
  $n = $a.IndexOf("require('./lib/web/note/router')")
  if ($w -gt 0 -and $w -lt $n) { $true } else { 'wrong order or missing' }
}

Test-Check 'WIKI-7' 'review fixes in place: unlisted notes of the author are not in the pool; create keeps the title' {
  $w = Read-Utf8 'lib\wiki.js'
  if (-not $w.Contains("(ownerId = :author AND permission IN (:listed))")) { return 'the author pool is not limited to listed notes' }
  if (-not $w.Contains('function newNoteContent')) { return 'create does not use front matter' }
  $r = Invoke-Http '/api/lilith/wiki/create' 'POST' '{"title":"x"}'
  if ($r.Code -ne 401) { return "guest create: got $($r.Code)" }
  $true
}

Test-Check 'WIKI-6' 'eslint' {
  $r = Invoke-Native 'node_modules\.bin\eslint.cmd' @('--max-warnings', '0', 'lib\wiki.js', 'lib\web\wikiRouter.js', 'public\js\lib\wikilink.js', 'public\js\lilith-links.js', 'public\js\lib\editor\note-links.js')
  if ($r.Code -eq 0) { $true } else { $r.Out }
}

Complete-Checks '31-wikilinks'
