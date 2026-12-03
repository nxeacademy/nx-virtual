# Downloads the official QEMU for Windows build (weilnetz) and extracts it into ./qemu
# so electron-builder can bundle the engine as extraResources.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'qemu'
$tmp = Join-Path $env:TEMP 'nxvirtual-qemu'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Write-Host 'Finding latest QEMU for Windows build...'
$base = 'https://qemu.weilnetz.de/w64/'
$years = (Invoke-WebRequest -Uri $base -UseBasicParsing).Links | ForEach-Object { $_.href } |
  Where-Object { $_ -match '^\d{4}/$' } | Sort-Object -Descending
if (-not $years) { throw 'Could not list QEMU year folders.' }
$yearUrl = $base + $years[0]
$setup = (Invoke-WebRequest -Uri $yearUrl -UseBasicParsing).Links | ForEach-Object { $_.href } |
  Where-Object { $_ -match '^qemu-w64-setup-\d+\.exe$' } | Sort-Object -Descending | Select-Object -First 1
if (-not $setup) { throw 'Could not find qemu-w64-setup exe.' }
$url = $yearUrl + $setup
Write-Host "Downloading $url"
$exe = Join-Path $tmp $setup
Invoke-WebRequest -Uri $url -OutFile $exe -UseBasicParsing

$sevenZip = 'C:\Program Files\7-Zip\7z.exe'
if (-not (Test-Path $sevenZip)) { throw '7-Zip not found on runner.' }
$extract = Join-Path $tmp 'extracted'
& $sevenZip x $exe "-o$extract" -y | Out-Null

$sys = Get-ChildItem -Path $extract -Recurse -Filter 'qemu-system-x86_64.exe' | Select-Object -First 1
if (-not $sys) { throw 'qemu-system-x86_64.exe not found in extracted installer.' }
$qdir = $sys.Directory.FullName
Write-Host "Copying QEMU from $qdir to $dest"
Get-ChildItem $dest -Exclude 'README.txt' | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item -Path (Join-Path $qdir '*') -Destination $dest -Recurse -Force
if (-not (Test-Path (Join-Path $dest 'qemu-img.exe'))) { throw 'qemu-img.exe missing after copy.' }
Write-Host 'QEMU engine staged OK:'
Get-ChildItem $dest -Filter '*.exe' | Select-Object -First 8 Name
