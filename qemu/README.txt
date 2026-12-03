QEMU engine binaries are placed in this folder by the Windows CI build
(scripts/fetch-qemu.ps1 resolves the QEMU dependency closure from the MSYS2 repo and stages it; see the script header
extracts qemu-system-x86_64.exe, qemu-img.exe, DLLs and BIOS files here).
electron-builder bundles this folder as extraResources/qemu.
At runtime NX Virtual also accepts a user-set QEMU folder (Settings in the
app) or a QEMU found on the system PATH.
