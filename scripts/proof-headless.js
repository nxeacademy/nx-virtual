/* Headless logic proof for NX Virtual (run: xvfb-run -a node scripts/proof-headless.js)
 * Uses the app's REAL compiled code: VMStore, QemuManager, buildQemuArgs.
 * 1) creates a qcow2 disk via the manager, 2) writes a boot sector that prints
 *    NXVIRTUAL-BOOT-OK to the serial port, 3) takes + lists a snapshot via the
 *    manager (real qemu-img output parsed by the app parser), 4) boots the VM
 *    through QemuManager.start and drives Pause/Resume/Reset/PowerOff over QMP,
 * 5) separately spawns QEMU with buildQemuArgs(headless) + -serial stdio and
 *    asserts the boot banner appears. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { VMStore } = require('../dist-electron/main/store.js');
const { QemuManager } = require('../dist-electron/main/qemuManager.js');
const { buildQemuArgs } = require('../dist-electron/shared/qemuCommand.js');
const { newVMConfig } = require('../dist-electron/shared/types.js');

const ROOT = '/tmp/nxv-proof';
fs.rmSync(ROOT, { recursive: true, force: true });
fs.mkdirSync(ROOT, { recursive: true });

function bootSector() {
  const msg = Buffer.from('NXVIRTUAL-BOOT-OK\r\n\0', 'ascii');
  const code = [];
  const push = (...b) => code.push(...b);
  push(0x31, 0xc0);             // xor ax, ax
  push(0x8e, 0xd8);             // mov ds, ax
  // UART init: IER off, DLAB=1, divisor=1, 8N1, MCR out2, FIFO on
  const uartInit = [
    [0x3f9, 0x00], [0x3fb, 0x80], [0x3f8, 0x01], [0x3f9, 0x00],
    [0x3fb, 0x03], [0x3fc, 0x0b], [0x3fa, 0xc7],
  ];
  for (const [port, val] of uartInit) {
    push(0xba, port & 0xff, (port >> 8) & 0xff); // mov dx, port
    push(0xb0, val);                              // mov al, val
    push(0xee);                                   // out dx, al
  }
  const siOperandPos = code.length + 1;
  push(0xbe, 0, 0);             // mov si, msg (patched below)
  const loopStart = code.length;
  push(0xac);                   // lodsb
  push(0x88, 0xc4);             // mov ah, al  (preserve char: the LSR poll below overwrites al)
  push(0x84, 0xc0);             // test al, al
  const jzPos = code.length; push(0x74, 0); // jz done
  push(0xba, 0xfd, 0x03);       // mov dx, 0x3fd
  const waitPos = code.length;
  push(0xec);                   // in al, dx
  push(0xa8, 0x20);             // test al, 0x20
  push(0x74, (waitPos - (code.length + 2)) & 0xff); // jz wait
  push(0x88, 0xe0);             // mov al, ah  (restore char)
  push(0xba, 0xf8, 0x03);       // mov dx, 0x3f8
  push(0xee);                   // out dx, al
  push(0xba, 0xe9, 0x00);       // mov dx, 0xe9 (QEMU debugcon)
  push(0xee);                   // out dx, al
  push(0xeb, (loopStart - (code.length + 2)) & 0xff); // jmp loop
  const donePos = code.length;
  code[jzPos + 1] = (donePos - (jzPos + 2)) & 0xff;
  push(0xfa, 0xf4);             // cli; hlt
  push(0xeb, 0xfc);             // jmp back to hlt
  const msgOffset = code.length;
  // BIOS loads the sector at 0x7C00 and we set ds=0, so SI must be the absolute address 0x7C00+offset.
  const abs = 0x7c00 + msgOffset; code[siOperandPos] = abs & 0xff; code[siOperandPos + 1] = (abs >> 8) & 0xff;
  const sector = Buffer.alloc(512);
  Buffer.from(code).copy(sector, 0);
  msg.copy(sector, msgOffset);
  sector[510] = 0x55; sector[511] = 0xaa;
  return sector;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const log = (...a) => console.log('[proof]', ...a);
  const store = new VMStore(path.join(ROOT, 'data'));
  const qemu = new QemuManager({ bundledDir: null, getUserDir: () => null, onStateChange: () => {} });

  const info = await qemu.engineInfo();
  log('engine:', info.version, '| source:', info.source, '| accels:', info.supportedAccels.join(','));
  if (!info.qemuSystemPath) throw new Error('QEMU not found');

  const vm = newVMConfig({ name: 'Proof VM', diskPath: path.join(ROOT, 'proof.qcow2'), osType: 'other', memoryMB: 256, cpuCores: 1, diskSizeGB: 1, networkMode: 'none' });
  store.create(vm);

  await qemu.createDisk(vm);
  log('disk created:', fs.existsSync(vm.diskPath), fs.statSync(vm.diskPath).size, 'bytes');

  const rawPath = path.join(ROOT, 'boot.raw');
  const rawImg = Buffer.alloc(10 * 1024 * 1024); // SeaBIOS/AHCI will not boot a 512-byte "disk"; pad to 10 MB
  bootSector().copy(rawImg, 0);
  fs.writeFileSync(rawPath, rawImg);
  execFileSync(info.qemuImgPath, ['convert', '-O', 'qcow2', rawPath, vm.diskPath]);
  log('boot sector written into qcow2');

  await qemu.takeSnapshot(vm, 'proof-snap');
  const snaps = await qemu.listSnapshots(vm);
  log('snapshots:', JSON.stringify(snaps));
  if (!snaps.some((s) => s.name === 'proof-snap')) throw new Error('snapshot not listed by app parser');

  // Direct spawn with the app's command builder (headless) to capture the serial banner.
  const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 19777, headless: true });
  log('generated args:', args.join(' '));
  const serialLog = path.join(ROOT, 'serial.log');
  const banner = await new Promise((resolve, reject) => {
    const p = spawn(info.qemuSystemPath, [...args, '-serial', `file:${serialLog}`, '-debugcon', 'stdio'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const check = () => {
      const fromSerial = fs.existsSync(serialLog) ? fs.readFileSync(serialLog, 'utf8') : '';
      if (fromSerial.includes('NXVIRTUAL-BOOT-OK')) { p.kill('SIGKILL'); resolve('serial: ' + fromSerial.trim()); }
      else if (out.includes('NXVIRTUAL-BOOT-OK')) { p.kill('SIGKILL'); resolve('debugcon: ' + out.trim()); }
    };
    p.stdout.on('data', (d) => { out += String(d); check(); });
    p.stderr.on('data', (d) => { out += String(d); });
    const iv = setInterval(check, 400);
    setTimeout(() => { clearInterval(iv); p.kill('SIGKILL'); reject(new Error('banner not seen; debugcon=' + out + ' serial=' + (fs.existsSync(serialLog) ? fs.readFileSync(serialLog, 'utf8') : '<none>'))); }, 20000);
  });
  log('serial banner captured:', banner.split('\n')[0]);

  // Full lifecycle through the manager (QMP): start -> pause -> resume -> reset -> poweroff
  const started = await qemu.start(vm);
  log('manager start OK, accelUsed =', started.accelUsed, 'fellBack =', started.fellBack);
  await sleep(800);
  await qemu.pause(vm); log('pause OK, isPaused =', qemu.isPaused(vm.id));
  await qemu.resume(vm); log('resume OK, isPaused =', qemu.isPaused(vm.id));
  await qemu.reset(vm); log('reset OK, still running =', qemu.isRunning(vm.id));
  await qemu.powerOff(vm);
  await sleep(900);
  log('poweroff OK, isRunning =', qemu.isRunning(vm.id));
  if (qemu.isRunning(vm.id)) throw new Error('VM still running after poweroff');

  await qemu.discard(vm).then((r) => log('discard (stopped, snapshot rollback) =', JSON.stringify(r)));

  log('ALL PROOF STEPS PASSED');
  process.exit(0);
})().catch((e) => { console.error('[proof] FAILED:', e.message); process.exit(1); });
