# Feature 32: phones (375px) and the Lighthouse check
. (Join-Path $PSScriptRoot '..\_lib\common.ps1')

Test-Check 'MOB-1' 'every page has a viewport meta tag' {
  $missing = @()
  Get-ChildItem (Join-Path $script:Hd 'public\views') -Filter *.ejs | ForEach-Object {
    $t = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
    # pages that include hedgedoc/head or index/head get it from there
    if ($t.Contains('<html') -and -not $t.Contains('name="viewport"') -and -not ($t -match "include\('(hedgedoc|index)/head'\)")) { $missing += $_.Name }
  }
  if ($missing.Count -eq 0) { $true } else { 'no viewport: ' + ($missing -join ', ') }
}

Test-Check 'MOB-1b' 'pinch-zoom is allowed (no user-scalable=no; Lighthouse accessibility)' {
  $bad = @(Get-ChildItem (Join-Path $script:Hd 'public\views') -Recurse -Filter *.ejs | Where-Object { [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8).Contains('user-scalable=no') } | ForEach-Object { $_.Name })
  if ($bad.Count -eq 0) { $true } else { 'still blocks zoom: ' + ($bad -join ', ') }
}

Test-Check 'MOB-2' 'published page bar shrinks on phones; small buttons get a touch area' {
  $c = Read-Utf8 'public\css\catppuccin.css'
  if (-not $c.Contains('.ctp-pretty-left { flex: 1 1 auto; min-width: 0;')) { return 'published page bar rule missing (it overflowed at 375px)' }
  if (-not $c.Contains('@media (pointer: coarse)')) { return 'touch area rule missing' }
  $true
}

Test-Check 'MOB-3' 'the palette fits a phone screen' {
  $c = Read-Utf8 'public\css\catppuccin.css'
  if ($c.Contains('max-height: calc(100dvh - 16px)')) { $true } else { 'phone rule for the palette missing' }
}

Test-Check 'MOB-4' 'Lighthouse (lighthouse/after): accessibility 90+ on every page' {
  $reports = @(Get-ChildItem (Join-Path $PSScriptRoot 'lighthouse\after') -Filter *.report.json -ErrorAction SilentlyContinue)
  if ($reports.Count -eq 0) { return 'WARN: no Lighthouse report yet (see README)' }
  $low = @($reports | ForEach-Object {
    $j = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8) | ConvertFrom-Json
    $a = [math]::Round($j.categories.accessibility.score * 100)
    if ($a -lt 90) { "$($_.Name)=$a" }
  })
  if ($low.Count -eq 0) { $true } else { 'below 90: ' + ($low -join ', ') }
}

Test-Check 'MOB-5' 'no session cookie inside the saved reports' {
  $bad = @(Get-ChildItem (Join-Path $PSScriptRoot 'lighthouse') -Recurse -File | Where-Object { [regex]::IsMatch([IO.File]::ReadAllText($_.FullName), 'connect\.sid=(?!REDACTED)') } | ForEach-Object { $_.Name })
  if ($bad.Count -eq 0) { $true } else { 'cookie found in: ' + ($bad -join ', ') }
}

Complete-Checks '32-mobile'
