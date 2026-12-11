# Feature 33: before going online -- container image, e-mail without case, secrets kept out
. (Join-Path $PSScriptRoot '..\_lib\common.ps1')

$query = Join-Path $PSScriptRoot '..\_lib\db-query.js'

Test-Check 'DEP-1' 'e-mail lookups ignore case (test)' {
  $r = Invoke-Native 'node' @((Join-Path $PSScriptRoot 'test-email.js'), $script:Hd)
  $line = ($r.Out -split "`n" | Where-Object { $_ -match '^(ok \d+|error )' -or $_ -match ': got ' }) -join '; '
  if ($r.Code -eq 0 -and $line -match '^ok \d+') { $true } else { "failed: $line" }
}

Test-Check 'DEP-2' 'sign-in, sign-up, profile and team lookups all use findUserByEmail' {
  $files = @('lib\web\auth\email\index.js', 'lib\web\profileRouter.js', 'lib\web\teamRouter.js')
  $bad = @($files | Where-Object { -not (Read-Utf8 $_).Contains('findUserByEmail(') })
  if ($bad.Count -eq 0) { $true } else { 'not using it: ' + ($bad -join ', ') }
}

Test-Check 'DEP-3' 'no two accounts share an e-mail in different case' {
  $rows = @((Invoke-NodeScript $query @('SELECT lower(email) AS e FROM Users WHERE email IS NOT NULL GROUP BY lower(email) HAVING count(*) > 1') | ConvertFrom-Json) | ForEach-Object { $_ })
  if ($rows.Count -eq 0) { $true } else { "WARN: $($rows.Count) address(es) used by more than one account" }
}

Test-Check 'DEP-4' 'the image never contains secrets or data (.dockerignore)' {
  $d = Read-Utf8 '.dockerignore'
  $need = @('config.json', '*.sqlite', '.env', 'node_modules', 'public/build')
  $miss = @($need | Where-Object { -not ($d -split "`r?`n" -contains $_) })
  if ($miss.Count -eq 0) { $true } else { 'not ignored: ' + ($miss -join ', ') }
}

Test-Check 'DEP-5' 'git ignores .env but keeps .env.example' {
  $a = Invoke-Git @('check-ignore', '-q', '.env')
  $b = Invoke-Git @('check-ignore', '-q', '.env.example')
  if ($a.Code -eq 0 -and $b.Code -ne 0) { $true } else { ".env ignored: $($a.Code -eq 0), .env.example ignored: $($b.Code -eq 0)" }
}

Test-Check 'DEP-6' 'compose publishes on 127.0.0.1 only and keeps data in volumes' {
  $c = Read-Utf8 'docker-compose.yml'
  if (-not $c.Contains('"127.0.0.1:${LILITH_PORT:-3000}:${LILITH_PORT:-3000}"')) { return 'port is not bound to 127.0.0.1 (same port inside and out)' }
  if (-not ($c.Contains('lilith-data:/data') -and $c.Contains('lilith-uploads:/app/public/uploads'))) { return 'volumes missing' }
  $true
}

Test-Check 'DEP-7' 'the image runs as a normal user and has a health check' {
  $f = Read-Utf8 'Dockerfile'
  if ($f.Contains('USER node') -and $f.Contains('HEALTHCHECK')) { $true } else { 'USER node / HEALTHCHECK missing' }
}

Test-Check 'DEP-9' 'the image build copies the yarn patch and has git; an empty session secret falls back' {
  $f = Read-Utf8 'Dockerfile'
  if (-not $f.Contains('COPY .yarn/patches ./.yarn/patches')) { return 'yarn patch not copied (install fails)' }
  if (-not $f.Contains('install -y --no-install-recommends git')) { return 'git missing (GitHub dependencies)' }
  if (-not (Read-Utf8 'lib\config\index.js').Contains("config.sessionSecret === 'secret' || !config.sessionSecret")) { return 'empty secret not handled' }
  $true
}

Test-Check 'DEP-8' 'eslint' {
  $r = Invoke-Native 'node_modules\.bin\eslint.cmd' @('--max-warnings', '0', 'lib\web\accountRules.js', 'lib\web\auth\email\index.js', 'lib\web\profileRouter.js', 'lib\web\teamRouter.js')
  if ($r.Code -eq 0) { $true } else { $r.Out }
}

Complete-Checks '33-deploy'
