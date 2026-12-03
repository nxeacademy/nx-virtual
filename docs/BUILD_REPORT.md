# NX Virtual v1.0.0 — Build Report

## What was built
NX Virtual is a VirtualBox-style VM manager for Windows 10/11 x64 (Electron + React +
TypeScript, secure IPC with contextIsolation/sandbox, electron-builder NSIS Setup +
Portable). The hypervisor engine is **QEMU** (bundled by CI as extraResources) — no
from-scratch hypervisor, per the master plan.

**Stack choice:** Electron + React + TS over .NET WinForms because it reuses the proven
NX Cartoon Studio pipeline (Vitest unit tests, electron-builder, GitHub Actions
windows-latest release) and the QEMU/QMP control logic is identical across hosts.

## Features (all wired, no dead buttons)
- VM list sidebar with live status (stopped/running/paused + accelerator label), details
  panel (System / Storage / Network / Display cards), status bar (engine version, source,
  supported accelerators, selected VM specs).
- Toolbar: New, Settings, Start, Pause/Resume, Reset, Power Off, Discard (power off +
  roll disk back to newest snapshot), Remove (config-only or config+disk).
- Create-VM wizard: name, OS type (NX OS/Linux/Windows/Other), RAM slider, CPU cores,
  disk size + save-location picker (qcow2 created via qemu-img), optional ISO attach.
- Per-VM Settings dialog: General (name, OS type), System (RAM/CPU + boot-order
  enable/reorder), Storage (ISO attach/eject), Network (NAT / host-only / bridged-TAP /
  none), Display (video RAM, virtio-gpu-gl 3D toggle, 9p shared folder).
- Snapshots tab: take/restore/delete offline qcow2 snapshots (VM stopped), real
  `qemu-img snapshot -l` parsing.
- Engine dialog: engine status/source, custom QEMU folder picker (overrides bundled),
  "Get NX OS ISO" link.
- "Run NX OS" one-click preset: 4 GB RAM, 2 CPU, 25 GB disk, ISO picker, boot CD first.
- Running-VM control over QMP (stop/cont/system_reset/quit). Acceleration: WHPX on
  Windows (KVM on Linux) preferred, automatic TCG fallback with an honest UI label.

## Bugs found during verification (fixed, cycles restarted)
1. Vitest found no tests (inherited renderer Vite root) → added `vitest.config.ts`.
2. Snapshot-list parser failed on real QEMU 8.2 output (multi-word VM SIZE + ICOUNT
   column) → parser regex fixed, regression test uses the real output format.
3. Power Off threw ECONNRESET: QEMU closes the QMP socket on `quit` → qmpCommand now
   treats socket close after a sent `quit` as success (found by the headless proof).

## Verification evidence
- Unit tests: **21/21 pass** (QEMU command building, validation, NX OS preset, VM store
  CRUD + persistence, snapshot parsing) — `tests/`.
- Local build: Vite renderer + tsc main/preload — clean.
- Headless QEMU proof (`scripts/proof-headless.js`, QEMU 8.2.2, Xvfb): disk created via
  the app manager, snapshot taken/listed via the app parser, a boot sector booted with
  the **app-generated command line** printed `NXVIRTUAL-BOOT-OK` on the serial port, and
  the full manager lifecycle (start → pause → resume → reset → power off → discard with
  snapshot rollback) passed over QMP. Log: `docs/evidence/proof-cycle1.log`.
- **Two consecutive clean cycles** (tests + build + proof): `docs/evidence/cycle1.log`,
  `docs/evidence/cycle2.log`.
- Windows CI + release: see "Release" section (updated after the tag build).

## Release
- Repo: https://github.com/nxeacademy/nx-virtual
- Release: PENDING_CI (updated below after verification)

## Honest limitations
- EXEs are **unsigned** (SmartScreen warning on first run).
- Engine is QEMU — not a from-scratch hypervisor.
- Hardware acceleration depends on the user's PC (virtualization enabled; WHPX
  available). Without it, VMs run in TCG emulation (slower) and the app says so.
- The installed Windows app was built by GitHub Actions CI but **not smoke-tested on a
  real Windows PC** by us; the manager/QMP logic was verified on Linux against real QEMU.
- Bridged networking requires a host TAP adapter (QEMU on Windows has no built-in bridge).
- Snapshots are offline-only in v1.0; shared folders need guest 9p support (Linux/NX OS).
