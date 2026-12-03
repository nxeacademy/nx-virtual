# NX Virtual

**NX Virtual** is a VirtualBox-style virtual machine manager for Windows 10/11 (x64),
built by Nex Academy. It provides the full manager experience — VM list, create wizard,
per-VM settings, snapshots and a console — on top of the proven **QEMU** hypervisor
engine (bundled; we do not ship a from-scratch hypervisor).

## Features
- **VM manager UI**: left VM list with live status, details panel, toolbar
  (New / Settings / Start / Pause / Resume / Reset / Power Off / Discard / Remove).
- **Create-VM wizard**: name, OS type (NX OS / Linux / Windows / Other), RAM slider,
  CPU cores, virtual disk size + location (qcow2, created with qemu-img).
- **Per-VM Settings**: General (name, OS type), System (RAM, CPU, boot order),
  Storage (ISO attach/eject), Network (NAT / host-only / bridged-TAP / none),
  Display (video RAM, virtio-gpu-gl 3D toggle, 9p shared folder).
- **Snapshots**: take / restore / delete offline qcow2 snapshots (qemu-img).
- **Acceleration**: WHPX on Windows when available, automatic fallback to TCG
  emulation with an honest status label in the VM header.
- **One-click "Run NX OS"**: preset VM (4 GB RAM, 2 CPU, 25 GB disk) with your
  NX OS ISO attached.
- VM configs are stored as JSON in the app data folder; control of running VMs
  (pause/reset/power) goes over QEMU's QMP protocol.

## Downloads
See [Releases](https://github.com/nxeacademy/nx-virtual/releases) for
`NX-Virtual-Setup.exe` (installer) and `NX-Virtual-Portable.exe` (portable).
Builds are unsigned — SmartScreen may warn on first run.

## Development
```bash
npm install
npm test        # Vitest: QEMU command building, VM store, validation
npm run build   # renderer (Vite) + main process (tsc)
npm start       # build + launch in Electron
```
The Windows release is built by GitHub Actions (`.github/workflows/release.yml`);
the QEMU engine is resolved by CI from the MSYS2 repo (full dependency closure), staged into `qemu/` by `scripts/fetch-qemu.ps1`, and bundled
as extraResources. At runtime the app also accepts a user-set QEMU folder or a
system QEMU on PATH.

## Honest limitations
- Unsigned EXEs (SmartScreen warning on first run).
- Bridged networking needs a host TAP adapter (e.g. OpenVPN TAP) — QEMU on
  Windows has no built-in bridge.
- Snapshots in v1.0 are offline (VM stopped) snapshots.
- Acceleration depends on virtualization being enabled in the user's BIOS/Windows.
