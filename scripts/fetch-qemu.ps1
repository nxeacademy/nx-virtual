# Stages the QEMU engine into ./qemu (official QEMU-for-Windows layout) by
# resolving the MSYS2 dependency closure directly from the repo database.
# Why not pacman / the weilnetz installer:
#  - weilnetz.de serves an invalid TLS certificate from CI runners.
#  - mirror.msys2.org 403s GitHub runner IPs (pacman DB sync ends up empty),
#    but repo.msys2.org serves both the DB and the packages fine.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'qemu'
$tmp = Join-Path $env:TEMP 'nxvirtual-qemu'
$repo = 'https://repo.msys2.org/mingw/ucrt64'
$dbName = 'ucrt64.db'
$treePrefix = 'ucrt64'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Write-Host 'Downloading repo database...'
$dbFile = Join-Path $tmp $dbName
Invoke-WebRequest -Uri "$repo/$dbName" -OutFile $dbFile -UseBasicParsing
$dbDir = Join-Path $tmp 'db'
New-Item -ItemType Directory -Force -Path $dbDir | Out-Null
& tar.exe -xf $dbFile -C $dbDir
if ($LASTEXITCODE -ne 0) { throw 'Failed to extract repo db' }

# Parse desc files: name -> version, depends[]
$pkgs = @{}
Get-ChildItem $dbDir -Directory | ForEach-Object {
  $descPath = Join-Path $_.FullName 'desc'
  if (-not (Test-Path $descPath)) { return }
  $desc = Get-Content $descPath -Raw
  $name = [regex]::Match($desc, '%NAME%\s*\r?\n([^\r\n]+)').Groups[1].Value.Trim()
  $version = [regex]::Match($desc, '%VERSION%\s*\r?\n([^\r\n]+)').Groups[1].Value.Trim()
  $depBlock = [regex]::Match($desc, '(?s)%DEPENDS%\s*\r?\n(.*?)(?=\r?\n%|\z)').Groups[1].Value
  $deps = @()
  if ($depBlock) {
    $deps = $depBlock -split '\r?\n' | ForEach-Object { ($_ -split '[<>=]')[0].Trim() } | Where-Object { $_ }
  }
  $provBlock = [regex]::Match($desc, '(?s)%PROVIDES%\s*\r?\n(.*?)(?=\r?\n%|\z)').Groups[1].Value
  $provides = @()
  if ($provBlock) {
    $provides = $provBlock -split '\r?\n' | ForEach-Object { ($_ -split '[<>=]')[0].Trim() } | Where-Object { $_ }
  }
  if ($name) { $pkgs[$name] = @{ Version = $version; Deps = $deps; Provides = $provides } }
}
# Virtual-name map (e.g. mingw-w64-ucrt-x86_64-SDL2 is provided by sdl2-compat)
$providesMap = @{}
foreach ($k in $pkgs.Keys) { foreach ($v in $pkgs[$k].Provides) { if (-not $providesMap.ContainsKey($v)) { $providesMap[$v] = $k } } }
Write-Host "Repo database parsed: $($pkgs.Count) packages"

# BFS dependency closure (mingw packages only; mingw binaries do not need msys pkgs)
$seeds = @('mingw-w64-ucrt-x86_64-qemu', 'mingw-w64-ucrt-x86_64-qemu-image-util')
$closure = [System.Collections.Generic.HashSet[string]]::new()
$queue = [System.Collections.Generic.Queue[string]]::new()
foreach ($s in $seeds) {
  if (-not $pkgs.ContainsKey($s)) { throw "Seed package $s not in repo database" }
  if ($closure.Add($s)) { $queue.Enqueue($s) }
}
while ($queue.Count -gt 0) {
  $cur = $queue.Dequeue()
  foreach ($d in $pkgs[$cur].Deps) {
    if ($d -notlike 'mingw-w64-*') { continue }
    $real = $null
    if ($pkgs.ContainsKey($d)) { $real = $d }
    elseif ($providesMap.ContainsKey($d)) { $real = $providesMap[$d] }
    if ($real -and $closure.Add($real)) { $queue.Enqueue($real) }
  }
}
Write-Host "Dependency closure: $($closure.Count) packages"

$tree = Join-Path $tmp 'tree'
New-Item -ItemType Directory -Force -Path $tree | Out-Null
foreach ($name in $closure) {
  $ver = $pkgs[$name].Version
  $file = "$name-$ver-any.pkg.tar.zst"
  $local = Join-Path $tmp $file
  Invoke-WebRequest -Uri "$repo/$file" -OutFile $local -UseBasicParsing
  & tar.exe -xf $local -C $tree
  if ($LASTEXITCODE -ne 0) { throw "Extraction failed for $file" }
}
Write-Host 'Closure downloaded and extracted.'

$binDir = Join-Path $tree "$treePrefix\bin"
$shareQemu = Join-Path $tree "$treePrefix\share\qemu"
if (-not (Test-Path (Join-Path $binDir 'qemu-system-x86_64.exe'))) { throw 'qemu-system-x86_64.exe missing from closure tree' }
if (-not (Test-Path (Join-Path $binDir 'qemu-img.exe'))) { throw 'qemu-img.exe missing from closure tree' }
if (-not (Test-Path $shareQemu)) { throw 'share/qemu missing from closure tree' }

Write-Host "Copying engine into $dest"
Get-ChildItem $dest -Exclude 'README.txt' | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $binDir 'qemu-system-x86_64.exe') $dest
Copy-Item (Join-Path $binDir 'qemu-img.exe') $dest
Copy-Item (Join-Path $binDir '*.dll') $dest
New-Item -ItemType Directory -Force -Path (Join-Path $dest 'share') | Out-Null
Copy-Item $shareQemu (Join-Path $dest 'share\qemu') -Recurse -Force

& (Join-Path $dest 'qemu-img.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-img.exe does not run.' }
$sysOut = & (Join-Path $dest 'qemu-system-x86_64.exe') --version 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host "Staged qemu-system failed: exit=$LASTEXITCODE out=$sysOut"
  $treeDlls = (Get-ChildItem (Join-Path $binDir '*.dll')).Count
  $destDlls = (Get-ChildItem (Join-Path $dest '*.dll')).Count
  Write-Host "DLL count: tree bin=$treeDlls staged=$destDlls"
  $env:PATH = "$binDir;$env:PATH"
  $treeOut = & (Join-Path $binDir 'qemu-system-x86_64.exe') --version 2>&1
  Write-Host "Tree run: exit=$LASTEXITCODE out=$treeOut"
  # Which DLLs does the exe import that are absent from the staged folder?
  $bytes = [System.IO.File]::ReadAllBytes((Join-Path $binDir 'qemu-system-x86_64.exe'))
  $ascii = [System.Text.Encoding]::ASCII.GetString($bytes)
  $imports = [regex]::Matches($ascii, '[A-Za-z0-9_.+-]+\.dll') | ForEach-Object { $_.Value } | Sort-Object -Unique
  foreach ($imp in $imports) {
    if (-not (Test-Path (Join-Path $dest $imp)) -and -not (Test-Path (Join-Path $env:SystemRoot "System32\$imp"))) {
      Write-Host "MISSING DLL: $imp"
    }
  }
  throw 'Staged qemu-system-x86_64.exe does not run.'
}
$size = (Get-ChildItem $dest -Recurse | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("QEMU engine staged OK ({0:N1} MB)." -f $size)
