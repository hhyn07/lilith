# Feature 30: command palette (Ctrl+K / Cmd+K, search button, phone menu item)
. (Join-Path $PSScriptRoot '..\_lib\common.ps1')

Test-Check 'PAL-1' 'the palette script is served' {
  $r = Invoke-Http '/js/lilith-palette.js'
  if ($r.Code -eq 200 -and $r.Body.Contains('window.lilithPalette')) { $true } else { "got $($r.Code)" }
}

Test-Check 'PAL-2' 'catppuccin.js loads the palette and the links script with its own cache version' {
  $c = Read-Utf8 'public\js\catppuccin.js'
  if (-not $c.Contains("['lilith-palette', 'lilith-links']")) { return 'loader missing' }
  if (-not $c.Contains("'?v=' + selfMatch[2]")) { return 'cache version not passed on' }
  $true
}

Test-Check 'PAL-3' 'every page uses one cache version for catppuccin.js / .css' {
  $versions = @{}
  Get-ChildItem (Join-Path $script:Hd 'public\views') -Recurse -Filter *.ejs | ForEach-Object {
    $t = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
    [regex]::Matches($t, 'catppuccin\.(js|css)\?v=(\d+)') | ForEach-Object { $versions[$_.Groups[2].Value] = 1 }
  }
  if ($versions.Count -eq 1) { $true } else { 'versions in use: ' + (($versions.Keys | Sort-Object) -join ', ') }
}

Test-Check 'PAL-4' 'no server text is put in as HTML (only fixed strings use innerHTML)' {
  $p = Read-Utf8 'public\js\lilith-palette.js'
  $lines = @($p -split "`n" | Where-Object { $_ -match 'innerHTML\s*=' })
  $bad = @($lines | Where-Object { $_ -notmatch "innerHTML = '<" })
  if ($bad.Count -eq 0) { $true } else { 'check these: ' + ($bad -join ' | ') }
}

Test-Check 'PAL-5' 'Ctrl+K is caught before the editor (capture phase) and the phone menu has an entry' {
  $p = Read-Utf8 'public\js\lilith-palette.js'
  $h = Read-Utf8 'public\views\hedgedoc\header.ejs'
  if (-not $p.Contains('}, true)')) { return 'keydown listener is not in the capture phase' }
  if (-not $h.Contains('ctp-palette-open')) { return 'editor phone menu has no search item' }
  $true
}

Test-Check 'PAL-6' 'eslint' {
  $r = Invoke-Native 'node_modules\.bin\eslint.cmd' @('--max-warnings', '0', 'public\js\lilith-palette.js', 'public\js\catppuccin.js')
  if ($r.Code -eq 0) { $true } else { $r.Out }
}

Complete-Checks '30-palette'
