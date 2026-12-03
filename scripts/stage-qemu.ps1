# Stages the QEMU engine (installed by MSYS2 pacman in CI) into ./qemu for
# electron-builder (extraResources), in the official QEMU-for-Windows layout:
#   qemu/qemu-system-x86_64.exe, qemu/qemu-img.exe, qemu/*.dll, qemu/share/qemu/*
param([Parameter(Mandatory=$true)][string]$MingwDir)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'qemu'

$binDir = Join-Path $MingwDir 'bin'
$shareQemu = Join-Path $MingwDir 'share\qemu'
if (-not (Test-Path (Join-Path $binDir 'qemu-system-x86_64.exe'))) { throw "qemu-system-x86_64.exe not found in $binDir" }
if (-not (Test-Path (Join-Path $binDir 'qemu-img.exe'))) { throw "qemu-img.exe not found in $binDir" }
if (-not (Test-Path $shareQemu)) { throw "share\qemu not found in $MingwDir" }

Write-Host "Copying engine from $MingwDir into $dest"
Get-ChildItem $dest -Exclude 'README.txt' | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $binDir 'qemu-system-x86_64.exe') $dest
Copy-Item (Join-Path $binDir 'qemu-img.exe') $dest
# All DLLs pacman placed in bin/ are the dependency closure QEMU needs.
Copy-Item (Join-Path $binDir '*.dll') $dest
New-Item -ItemType Directory -Force -Path (Join-Path $dest 'share') | Out-Null
Copy-Item $shareQemu (Join-Path $dest 'share\qemu') -Recurse -Force

& (Join-Path $dest 'qemu-img.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-img.exe does not run.' }
& (Join-Path $dest 'qemu-system-x86_64.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Staged qemu-system-x86_64.exe does not run.' }
$size = (Get-ChildItem $dest -Recurse | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("QEMU engine staged OK ({0:N1} MB)." -f $size)
