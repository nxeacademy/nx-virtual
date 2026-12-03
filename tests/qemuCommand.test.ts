import { describe, it, expect } from 'vitest';
import { buildQemuArgs, buildCreateDiskArgs, buildSnapshotCreateArgs, parseSnapshotList, defaultQmpPort } from '../src/shared/qemuCommand';
import { newVMConfig, nxosPreset, validateVMConfig } from '../src/shared/types';

const base = () => newVMConfig({ name: 'Test', diskPath: '/tmp/test.qcow2', osType: 'linux' });

describe('buildQemuArgs', () => {
  it('includes memory, cpus, name and qcow2 drive', () => {
    const vm = base(); vm.memoryMB = 4096; vm.cpuCores = 4;
    const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 19001 });
    expect(args).toContain('-m'); expect(args).toContain('4096');
    expect(args).toContain('-smp'); expect(args).toContain('4');
    expect(args.join(' ')).toContain('file=/tmp/test.qcow2,format=qcow2,if=virtio,index=0');
    expect(args.join(' ')).toContain('accel=tcg');
    expect(args).toContain('-cpu'); expect(args).toContain('qemu64');
  });
  it('uses host cpu and whpx accel when accelerated', () => {
    const args = buildQemuArgs(base(), { accel: 'whpx', qmpPort: 19001 });
    expect(args.join(' ')).toContain('accel=whpx');
    expect(args).toContain('host');
  });
  it('maps boot order to -boot order string with cdrom first', () => {
    const vm = base(); vm.bootOrder = ['cdrom', 'disk'];
    const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 });
    expect(args[args.indexOf('-boot') + 1]).toBe('order=cd,menu=on');
  });
  it('attaches ISO as readonly cdrom', () => {
    const vm = base(); vm.isoPath = '/isos/nx.iso';
    const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 });
    expect(args.join(' ')).toContain('file=/isos/nx.iso,media=cdrom,if=ide,index=2,readonly=on');
  });
  it('uses ide disk + e1000 nic for windows guests', () => {
    const vm = base(); vm.osType = 'windows';
    const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 });
    expect(args.join(' ')).toContain('if=ide,index=0');
    expect(args.join(' ')).toContain('model=e1000');
  });
  it('network modes map correctly', () => {
    const vm = base();
    expect(buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 }).join(' ')).toContain('user,model=virtio-net-pci');
    vm.networkMode = 'hostonly';
    expect(buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 }).join(' ')).toContain('restrict=on');
    vm.networkMode = 'bridged'; vm.bridgeInterface = 'tap0';
    expect(buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 }).join(' ')).toContain('tap,model=virtio-net-pci,ifname=tap0');
    vm.networkMode = 'none';
    const a = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 });
    expect(a[a.indexOf('-nic') + 1]).toBe('none');
  });
  it('headless adds -display none, windowed 3D adds virtio-vga-gl', () => {
    const vm = base();
    expect(buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1, headless: true }).join(' ')).toContain('-display none');
    vm.enable3D = true;
    const args = buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 });
    expect(args.join(' ')).toContain('virtio-vga-gl');
    expect(args.join(' ')).toContain('gtk,gl=on');
  });
  it('shared folder adds virtfs with hostshare tag', () => {
    const vm = base(); vm.sharedFolderPath = '/home/user/share';
    expect(buildQemuArgs(vm, { accel: 'tcg', qmpPort: 1 }).join(' ')).toContain('mount_tag=hostshare');
  });
  it('always adds a QMP control endpoint', () => {
    const args = buildQemuArgs(base(), { accel: 'tcg', qmpPort: 19555 });
    expect(args.join(' ')).toContain('-qmp tcp:127.0.0.1:19555,server,nowait');
  });
});

describe('disk + snapshot arg builders', () => {
  it('create disk args', () => {
    expect(buildCreateDiskArgs('/d/a.qcow2', 25)).toEqual(['create', '-f', 'qcow2', '/d/a.qcow2', '25G']);
  });
  it('snapshot create args', () => {
    expect(buildSnapshotCreateArgs('/d/a.qcow2', 's1')).toEqual(['snapshot', '-c', 's1', '/d/a.qcow2']);
  });
  it('parses qemu-img snapshot -l output', () => {
    const out = 'Snapshot list:\nID        TAG               VM SIZE                DATE       VM CLOCK     ICOUNT\n1         s1                   0 B 2026-12-04 10:11:12 00:00:00.000          --\n2         before-upgrade     12.5 MiB 2026-12-05 09:00:01 01:02:03.456          --\n';
    const rows = parseSnapshotList(out);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: '1', name: 's1', sizeOnDisk: '0 B', date: '2026-12-04 10:11:12', vmClock: '00:00:00.000' });
    expect(rows[1]).toMatchObject({ id: '2', name: 'before-upgrade', sizeOnDisk: '12.5 MiB' });
  });
  it('qmp port is stable per vm id and in range', () => {
    const p1 = defaultQmpPort('vm-abc'); const p2 = defaultQmpPort('vm-abc');
    expect(p1).toBe(p2); expect(p1).toBeGreaterThanOrEqual(19000); expect(p1).toBeLessThan(21000);
  });
});

describe('validateVMConfig + presets', () => {
  it('accepts a valid config', () => { expect(validateVMConfig(base())).toEqual([]); });
  it('rejects bad ram, cpus, empty boot order, duplicate boot devices', () => {
    const vm = base(); vm.memoryMB = 32; expect(validateVMConfig(vm).join(' ')).toMatch(/RAM/);
    const vm2 = base(); vm2.cpuCores = 0; expect(validateVMConfig(vm2).join(' ')).toMatch(/CPU/);
    const vm3 = base(); vm3.bootOrder = []; expect(validateVMConfig(vm3).join(' ')).toMatch(/Boot order/);
    const vm4 = base(); vm4.bootOrder = ['disk', 'disk']; expect(validateVMConfig(vm4).join(' ')).toMatch(/duplicates/);
  });
  it('bridged mode requires adapter name', () => {
    const vm = base(); vm.networkMode = 'bridged'; vm.bridgeInterface = '';
    expect(validateVMConfig(vm).join(' ')).toMatch(/Bridged/);
  });
  it('NX OS preset matches Boss spec (4GB/2CPU/25GB)', () => {
    const p = nxosPreset('/d/nx.qcow2', '/i/nx.iso');
    expect(p.memoryMB).toBe(4096); expect(p.cpuCores).toBe(2); expect(p.diskSizeGB).toBe(25);
    expect(p.osType).toBe('nxos'); expect(p.bootOrder[0]).toBe('cdrom');
    expect(validateVMConfig(p)).toEqual([]);
  });
});
