import { spawn, execFile, ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import type { VMConfig, EngineInfo, AccelMode, SnapshotInfo } from '../shared/types';
import {
  buildQemuArgs, buildCreateDiskArgs, buildSnapshotCreateArgs, buildSnapshotApplyArgs,
  buildSnapshotDeleteArgs, buildSnapshotListArgs, parseSnapshotList, defaultQmpPort,
} from '../shared/qemuCommand';

export interface RunningVM {
  proc: ChildProcess;
  qmpPort: number;
  accelUsed: AccelMode;
  paused: boolean;
  startedAt: number;
}

function execFileP(file: string, args: string[], timeout = 15000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${file} ${args.join(' ')} failed: ${stderr || err.message}`));
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

export class QemuManager {
  private running = new Map<string, RunningVM>();
  private listeners: Array<() => void> = [];

  constructor(
    private opts: {
      bundledDir: string | null;
      getUserDir: () => string | null;
      onStateChange: () => void;
    },
  ) {}

  onChange(fn: () => void): void { this.listeners.push(fn); }
  private emit(): void { this.opts.onStateChange(); for (const f of this.listeners) f(); }

  private candidateDirs(): Array<{ dir: string; source: EngineInfo['source'] }> {
    const out: Array<{ dir: string; source: EngineInfo['source'] }> = [];
    const user = this.opts.getUserDir();
    if (user) out.push({ dir: user, source: 'user' });
    if (this.opts.bundledDir) out.push({ dir: this.opts.bundledDir, source: 'bundled' });
    out.push({ dir: '', source: 'path' }); // PATH lookup
    return out;
  }

  private exeName(base: string): string {
    return process.platform === 'win32' ? `${base}.exe` : base;
  }

  async engineInfo(): Promise<EngineInfo> {
    for (const cand of this.candidateDirs()) {
      const sys = cand.dir ? path.join(cand.dir, this.exeName('qemu-system-x86_64')) : this.exeName('qemu-system-x86_64');
      const img = cand.dir ? path.join(cand.dir, this.exeName('qemu-img')) : this.exeName('qemu-img');
      if (cand.dir && !fs.existsSync(sys)) continue;
      try {
        const ver = await execFileP(sys, ['--version'], 8000);
        const version = ver.stdout.split(/\r?\n/)[0].trim();
        let accels: string[] = [];
        try {
          const a = await execFileP(sys, ['-accel', 'help'], 8000);
          accels = (a.stdout + a.stderr).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        } catch { /* accel list optional */ }
        return {
          qemuSystemPath: sys, qemuImgPath: img,
          qemuDir: cand.dir || null, version, supportedAccels: accels,
          source: cand.source,
        };
      } catch { /* try next candidate */ }
    }
    return { qemuSystemPath: null, qemuImgPath: null, qemuDir: null, version: null, supportedAccels: [], source: 'none' };
  }

  private async requireImg(): Promise<string> {
    const info = await this.engineInfo();
    if (!info.qemuImgPath) throw new Error('QEMU engine not found. Install QEMU, use the bundled engine, or set the QEMU folder in Settings.');
    return info.qemuImgPath;
  }

  async createDisk(vm: VMConfig): Promise<void> {
    const img = await this.requireImg();
    fs.mkdirSync(path.dirname(vm.diskPath), { recursive: true });
    await execFileP(img, buildCreateDiskArgs(vm.diskPath, vm.diskSizeGB), 120000);
  }

  async listSnapshots(vm: VMConfig): Promise<SnapshotInfo[]> {
    const img = await this.requireImg();
    if (!fs.existsSync(vm.diskPath)) return [];
    const { stdout } = await execFileP(img, buildSnapshotListArgs(vm.diskPath));
    return parseSnapshotList(stdout);
  }
  async takeSnapshot(vm: VMConfig, name: string): Promise<void> {
    if (this.running.has(vm.id)) throw new Error('Stop the VM before taking a snapshot (offline snapshots only in v1.0).');
    const img = await this.requireImg();
    await execFileP(img, buildSnapshotCreateArgs(vm.diskPath, name), 120000);
  }
  async restoreSnapshot(vm: VMConfig, name: string): Promise<void> {
    if (this.running.has(vm.id)) throw new Error('Stop the VM before restoring a snapshot.');
    const img = await this.requireImg();
    await execFileP(img, buildSnapshotApplyArgs(vm.diskPath, name), 120000);
  }
  async deleteSnapshot(vm: VMConfig, name: string): Promise<void> {
    if (this.running.has(vm.id)) throw new Error('Stop the VM before deleting a snapshot.');
    const img = await this.requireImg();
    await execFileP(img, buildSnapshotDeleteArgs(vm.diskPath, name), 120000);
  }

  isRunning(id: string): boolean { return this.running.has(id); }
  isPaused(id: string): boolean { return this.running.get(id)?.paused ?? false; }
  runningInfo(id: string): RunningVM | undefined { return this.running.get(id); }

  async start(vm: VMConfig): Promise<{ accelUsed: AccelMode; fellBack: boolean }> {
    if (this.running.has(vm.id)) throw new Error('VM is already running.');
    const info = await this.engineInfo();
    if (!info.qemuSystemPath) throw new Error('QEMU engine not found. Install QEMU, use the bundled engine, or set the QEMU folder in Settings.');
    if (!fs.existsSync(vm.diskPath)) await this.createDisk(vm);

    const accels = info.supportedAccels.join(' ').toLowerCase();
    const preferred: AccelMode =
      process.platform === 'win32' && accels.includes('whpx') ? 'whpx'
      : process.platform === 'linux' && accels.includes('kvm') ? 'kvm'
      : 'tcg';

    const tryStart = (accel: AccelMode): Promise<{ accelUsed: AccelMode; fellBack: boolean }> =>
      new Promise((resolve, reject) => {
        const args = buildQemuArgs(vm, { accel, qmpPort: defaultQmpPort(vm.id) });
        const proc = spawn(info.qemuSystemPath!, args, { windowsHide: false });
        let stderr = '';
        proc.stderr?.on('data', (d) => { stderr += String(d); });
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          this.running.set(vm.id, { proc, qmpPort: defaultQmpPort(vm.id), accelUsed: accel, paused: false, startedAt: Date.now() });
          proc.on('exit', () => { this.running.delete(vm.id); this.emit(); });
          this.emit();
          resolve({ accelUsed: accel, fellBack: accel !== preferred });
        }, 1600);
        proc.on('error', (e) => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          reject(new Error(`Failed to launch QEMU: ${e.message}`));
        });
        proc.on('exit', (code) => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          reject(new Error(`QEMU exited immediately (code ${code}). ${stderr.trim()}`));
        });
      });

    try {
      return await tryStart(preferred);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (preferred !== 'tcg' && /accel|whpx|kvm/i.test(msg)) {
        // Honest fallback: hardware acceleration unavailable -> software emulation (slower).
        return tryStart('tcg');
      }
      throw e;
    }
  }

  private qmpCommand(vm: VMConfig, command: string): Promise<void> {
    const run = this.running.get(vm.id);
    if (!run) return Promise.reject(new Error('VM is not running.'));
    return new Promise((resolve, reject) => {
      const sock = net.connect(run.qmpPort, '127.0.0.1');
      let buf = '';
      let phase = 0;
      let done = false;
      const succeed = () => { if (done) return; done = true; try { sock.destroy(); } catch { /* noop */ } resolve(); };
      const fail = (e: Error) => {
        if (done) return;
        // 'quit' makes QEMU exit: the socket typically resets/closes without a
        // readable response. If the command was already sent, that IS success.
        if (command === 'quit' && phase === 2) { succeed(); return; }
        done = true;
        try { sock.destroy(); } catch { /* noop */ }
        reject(e);
      };
      sock.setTimeout(6000, () => fail(new Error('QMP timed out.')));
      sock.on('error', fail);
      sock.on('close', () => { if (!done) fail(new Error('QMP connection closed.')); });
      sock.on('data', (d) => {
        buf += String(d);
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          let msg: any;
          try { msg = JSON.parse(line); } catch { continue; }
          if (phase === 0 && msg.QMP) {
            phase = 1;
            sock.write(JSON.stringify({ execute: 'qmp_capabilities' }) + '\n');
          } else if (phase === 1 && (msg.return !== undefined || msg.error)) {
            if (msg.error) return fail(new Error(`QMP: ${JSON.stringify(msg.error)}`));
            phase = 2;
            sock.write(JSON.stringify({ execute: command }) + '\n');
          } else if (phase === 2 && (msg.return !== undefined || msg.error)) {
            if (msg.error) return fail(new Error(`QMP: ${JSON.stringify(msg.error)}`));
            succeed();
          }
        }
      });
    });
  }

  async pause(vm: VMConfig): Promise<void> {
    await this.qmpCommand(vm, 'stop');
    const r = this.running.get(vm.id); if (r) r.paused = true;
    this.emit();
  }
  async resume(vm: VMConfig): Promise<void> {
    await this.qmpCommand(vm, 'cont');
    const r = this.running.get(vm.id); if (r) r.paused = false;
    this.emit();
  }
  async reset(vm: VMConfig): Promise<void> {
    await this.qmpCommand(vm, 'system_reset');
    const r = this.running.get(vm.id); if (r) r.paused = false;
    this.emit();
  }
  async powerOff(vm: VMConfig): Promise<void> {
    await this.qmpCommand(vm, 'quit');
  }
  /** Discard: power off immediately and roll the disk back to the newest snapshot (if any). */
  async discard(vm: VMConfig): Promise<{ restoredSnapshot: string | null }> {
    if (this.running.has(vm.id)) {
      try { await this.qmpCommand(vm, 'quit'); } catch { this.running.get(vm.id)?.proc.kill(); }
      // give qemu a moment to release the disk
      await new Promise((r) => setTimeout(r, 700));
      this.running.delete(vm.id);
      this.emit();
    }
    const snaps = await this.listSnapshots(vm);
    if (snaps.length) {
      const newest = snaps[snaps.length - 1];
      await this.restoreSnapshot(vm, newest.name);
      return { restoredSnapshot: newest.name };
    }
    return { restoredSnapshot: null };
  }
}
