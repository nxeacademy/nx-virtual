# Stages the QEMU engine into ./qemu for electron-builder (extraResources).
# Source: MSYS2 mingw64 package, fetched from the first reachable official mirror.
# (The weilnetz installer site serves an invalid TLS cert from CI, and the main
# MSYS2 mirror sometimes answers direct file downloads with a bot-check page, so
# several mirrors are tried and the payload is verified by its zstd magic bytes.)
# Layout produced (same as the official QEMU for Windows install):
#   qemu/qemu-system-x86_64.exe, qemu/qemu-img.exe, qemu/*.dll, qemu/share/qemu/*
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'qemu'
$tmp = Join-Path $env:TEMP 'nxvirtual-qemu'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

$mirrors = @(
  'https://mirror.msys2.org/mingw/mingw64/',
  'https://repo.msys2.org/mingw/mingw64/',
  'https://ftp2.osuosl.org/pub/msys2/mingw/mingw64/',
  'https://mirrors.tuna.tsinghua.edu.cn/msys2/mingw/mingw64/',
  'https://mirror.yandex.ru/mirrors/msys2/mingw/mingw64/'
)

$pkg = $null
$pkgFile = $null
foreach ($mirror in $mirrors) {
  try {
    Write-Host "Trying mirror $mirror"
    $html = (Invoke-WebRequest -Uri $mirror -UseBasicParsing).Content
    $found = [regex]::Matches($html, 'mingw-w64-x86_64-qemu-[0-9][^"'' ]*?-any\.pkg\.tar\.zst') |
      ForEach-Object { $_.Value } | Sort-Object -Unique | Select-Object -Last 1
    if (-not $found) { Write-Host '  package not listed here'; continue }
    $candidate = Join-Path $tmp $found
    Invoke-WebRequest -Uri ($mirror + $found) -OutFile $candidate -UseBasicParsing
    $bytes = [System.IO.File]::ReadAllBytes($candidate)
    if ($bytes.Length -gt 1000000 -and $bytes[0] -eq 0x28 -and $bytes[1] -eq 0xB5 -and $bytes[2] -eq 0x2F -and $bytes[3] -eq 0xFD) {
      $pkg = $found; $pkgFile = $candidate
      Write-Host "  OK: $found ($($bytes.Length) bytes, zstd magic verified)"
      break
    }
    Write-Host "  download was not a zstd package (bot-check page?), trying next mirror"
  } catch {
    Write-Host "  mirror failed: $($_.Exception.Message)"
  }
}
if (-not $pkgFile) { throw 'Could not download the QEMU package from any MSYS2 mirror.' }

$extract = Join-Path $tmp 'extracted'
New-Item -ItemType Directory -Force -Path $extract | Out-Null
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

& (Join-Path $dest 'qemu-img.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-img.exe does not run.' }
& (Join-Path $dest 'qemu-system-x86_64.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-system-x86_64.exe does not run.' }
Write-Host 'QEMU engine staged OK.'
