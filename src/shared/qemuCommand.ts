import type { VMConfig, AccelMode } from './types';

export interface QemuLaunchOptions {
  accel: AccelMode;
  qmpPort: number;
  /** When true, add -display none (headless smoke tests). Default false: QEMU opens its console window. */
  headless?: boolean;
}

const BOOT_CHAR: Record<string, string> = { disk: 'd', cdrom: 'c', network: 'n' };

export function diskInterfaceFor(osType: VMConfig['osType']): 'virtio' | 'ide' {
  // Windows/other guests may lack virtio drivers on install media -> IDE is the safe default there.
  return osType === 'linux' || osType === 'nxos' ? 'virtio' : 'ide';
}

export function netModelFor(osType: VMConfig['osType']): string {
  return osType === 'windows' || osType === 'other' ? 'e1000' : 'virtio-net-pci';
}

/** Build the full qemu-system-x86_64 argument list for a VM. Pure — unit tested. */
export function buildQemuArgs(vm: VMConfig, opts: QemuLaunchOptions): string[] {
  const args: string[] = [];
  args.push('-name', vm.name);
  args.push('-machine', `q35,accel=${opts.accel}`);
  args.push('-cpu', opts.accel === 'tcg' ? 'qemu64' : 'host');
  args.push('-m', String(vm.memoryMB));
  args.push('-smp', String(vm.cpuCores));

  // Boot order
  const order = vm.bootOrder.map((d) => BOOT_CHAR[d]).join('');
  args.push('-boot', `order=${order},menu=on`);

  // Hard disk
  const diskIf = diskInterfaceFor(vm.osType);
  args.push('-drive', `file=${vm.diskPath},format=qcow2,if=${diskIf},index=0`);

  // CD-ROM / ISO
  if (vm.isoPath) {
    args.push('-drive', `file=${vm.isoPath},media=cdrom,if=ide,index=2,readonly=on`);
  }

  // Display
  if (vm.enable3D) {
    args.push('-device', 'virtio-vga-gl');
    if (!opts.headless) args.push('-display', 'gtk,gl=on');
  } else {
    args.push('-device', `VGA,vgamem_mb=${vm.videoMemoryMB}`);
  }
  if (opts.headless) args.push('-display', 'none');

  // Network
  const model = netModelFor(vm.osType);
  switch (vm.networkMode) {
    case 'nat':
      args.push('-nic', `user,model=${model}`);
      break;
    case 'hostonly':
      // User networking with outbound restricted: guest can reach host services, not the internet.
      args.push('-nic', `user,model=${model},restrict=on,net=192.168.76.0/24,host=192.168.76.2`);
      break;
    case 'bridged':
      // Requires a host TAP-Win32/OpenVPN TAP adapter with that name on Windows hosts.
      args.push('-nic', `tap,model=${model},ifname=${vm.bridgeInterface}`);
      break;
    case 'none':
      args.push('-nic', 'none');
      break;
  }

  // Shared folder (9p virtfs; guest must support 9p — Linux/NX OS guests do)
  if (vm.sharedFolderPath) {
    args.push('-virtfs', `local,path=${vm.sharedFolderPath},mount_tag=hostshare,security_model=none,readonly=off`);
  }

  // QMP control socket (used for Pause / Resume / Reset / Power Off)
  args.push('-qmp', `tcp:127.0.0.1:${opts.qmpPort},server,nowait`);
  args.push('-rtc', 'base=localtime');
  args.push('-usb');
  args.push('-device', 'usb-tablet');
  return args;
}

export function buildCreateDiskArgs(diskPath: string, sizeGB: number): string[] {
  return ['create', '-f', 'qcow2', diskPath, `${sizeGB}G`];
}
export function buildSnapshotCreateArgs(diskPath: string, name: string): string[] {
  return ['snapshot', '-c', name, diskPath];
}
export function buildSnapshotApplyArgs(diskPath: string, name: string): string[] {
  return ['snapshot', '-a', name, diskPath];
}
export function buildSnapshotDeleteArgs(diskPath: string, name: string): string[] {
  return ['snapshot', '-d', name, diskPath];
}
export function buildSnapshotListArgs(diskPath: string): string[] {
  return ['snapshot', '-l', diskPath];
}

/** Parse `qemu-img snapshot -l` output into structured rows. */
export function parseSnapshotList(output: string): import('./types').SnapshotInfo[] {
  const rows: import('./types').SnapshotInfo[] = [];
  for (const line of output.split(/\r?\n/)) {
    // Real format: ID  TAG  VM SIZE (e.g. "0 B" / "12.5 MiB")  DATE  VM CLOCK  [ICOUNT]
    const m = line.match(/^\s*(\d+)\s+(\S+)\s+(.+?)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+(\d{2}:\d{2}:\d{2}\.\d+)/);
    if (m) rows.push({ id: m[1], name: m[2], sizeOnDisk: m[3], date: m[4], vmClock: m[5] });
  }
  return rows;
}

export function defaultQmpPort(vmId: string): number {
  let h = 0;
  for (let i = 0; i < vmId.length; i++) h = (h * 31 + vmId.charCodeAt(i)) >>> 0;
  return 19000 + (h % 2000);
}
