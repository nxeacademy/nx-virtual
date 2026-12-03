# Stages the QEMU engine into ./qemu for electron-builder (extraResources).
# Source: MSYS2 mingw64 package (the weilnetz installer site currently serves an
# invalid TLS certificate, so it cannot be used safely from CI).
# Layout produced (same as the official QEMU for Windows install):
#   qemu/qemu-system-x86_64.exe, qemu/qemu-img.exe, qemu/*.dll, qemu/share/qemu/*
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'qemu'
$tmp = Join-Path $env:TEMP 'nxvirtual-qemu'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

$mirror = 'https://mirror.msys2.org/mingw/mingw64/'
Write-Host "Listing $mirror"
$html = (Invoke-WebRequest -Uri $mirror -UseBasicParsing).Content
$matches = [regex]::Matches($html, 'mingw-w64-x86_64-qemu-[0-9][^"'' ]*?-any\.pkg\.tar\.zst') |
  ForEach-Object { $_.Value } | Sort-Object -Unique
if (-not $matches) { throw 'QEMU package not found in MSYS2 mirror listing.' }
$pkg = $matches | Select-Object -Last 1
$url = $mirror + $pkg
Write-Host "Downloading $url"
$pkgFile = Join-Path $tmp $pkg
Invoke-WebRequest -Uri $url -OutFile $pkgFile -UseBasicParsing

$extract = Join-Path $tmp 'extracted'
New-Item -ItemType Directory -Force -Path $extract | Out-Null
# Windows bsdtar (tar.exe) supports zstd on current runner images.
& tar.exe -xf $pkgFile -C $extract
if ($LASTEXITCODE -ne 0) { throw "tar extraction failed with $LASTEXITCODE" }

$binDir = Join-Path $extract 'mingw64\bin'
$shareDir = Join-Path $extract 'mingw64\share'
if (-not (Test-Path (Join-Path $binDir 'qemu-system-x86_64.exe'))) { throw 'qemu-system-x86_64.exe not found in package.' }
if (-not (Test-Path (Join-Path $binDir 'qemu-img.exe'))) { throw 'qemu-img.exe not found in package.' }

Write-Host "Copying engine into $dest"
Get-ChildItem $dest -Exclude 'README.txt' | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item -Path (Join-Path $binDir '*') -Destination $dest -Recurse -Force
Copy-Item -Path $shareDir -Destination (Join-Path $dest 'share') -Recurse -Force

# Smoke check: the staged binaries must actually run.
& (Join-Path $dest 'qemu-img.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-img.exe does not run.' }
& (Join-Path $dest 'qemu-system-x86_64.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-system-x86_64.exe does not run.' }
Write-Host 'QEMU engine staged OK.'
