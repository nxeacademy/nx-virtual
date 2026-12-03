QEMU engine binaries are placed in this folder by the Windows CI build
(scripts/stage-qemu.ps1 copies the QEMU engine that CI installs via MSYS2 pacman and
extracts qemu-system-x86_64.exe, qemu-img.exe, DLLs and BIOS files here).
electron-builder bundles this folder as extraResources/qemu.
At runtime NX Virtual also accepts a user-set QEMU folder (Settings in the
app) or a QEMU found on the system PATH.
