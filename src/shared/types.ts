export type OSType = 'nxos' | 'linux' | 'windows' | 'other';
export type NetworkMode = 'nat' | 'bridged' | 'hostonly' | 'none';
export type BootDevice = 'disk' | 'cdrom' | 'network';
export type AccelMode = 'whpx' | 'kvm' | 'tcg';
export type VMStatus = 'stopped' | 'running' | 'paused';

export interface VMConfig {
  id: string;
  name: string;
  osType: OSType;
  memoryMB: number;
  cpuCores: number;
  diskPath: string;
  diskSizeGB: number;
  isoPath: string | null;
  bootOrder: BootDevice[];
  networkMode: NetworkMode;
  /** TAP/bridge adapter name used when networkMode === 'bridged' (host must provide it). */
  bridgeInterface: string;
  videoMemoryMB: number;
  /** virtio-gpu with OpenGL (host permitting); falls back to standard VGA when off. */
  enable3D: boolean;
  sharedFolderPath: string | null;
  createdAt: string;
}

export interface EngineInfo {
  qemuSystemPath: string | null;
  qemuImgPath: string | null;
  qemuDir: string | null;
  version: string | null;
  supportedAccels: string[];
  source: 'bundled' | 'user' | 'path' | 'none';
}

export interface SnapshotInfo {
  name: string;
  id: string;
  sizeOnDisk: string;
  date: string;
  vmClock: string;
}

export function validateVMConfig(cfg: VMConfig): string[] {
  const errs: string[] = [];
  if (!cfg.name || !cfg.name.trim()) errs.push('VM name is required.');
  if (!['nxos', 'linux', 'windows', 'other'].includes(cfg.osType)) errs.push('Invalid OS type.');
  if (!Number.isFinite(cfg.memoryMB) || cfg.memoryMB < 128 || cfg.memoryMB > 1048576)
    errs.push('RAM must be between 128 MB and 1 TB.');
  if (!Number.isInteger(cfg.cpuCores) || cfg.cpuCores < 1 || cfg.cpuCores > 256)
    errs.push('CPU cores must be between 1 and 256.');
  if (!cfg.diskPath || !cfg.diskPath.trim()) errs.push('Disk path is required.');
  if (!Number.isFinite(cfg.diskSizeGB) || cfg.diskSizeGB < 1 || cfg.diskSizeGB > 65536)
    errs.push('Disk size must be between 1 GB and 65536 GB.');
  if (!Array.isArray(cfg.bootOrder) || cfg.bootOrder.length === 0)
    errs.push('Boot order must contain at least one device.');
  for (const d of cfg.bootOrder)
    if (!['disk', 'cdrom', 'network'].includes(d)) errs.push(`Invalid boot device: ${d}`);
  if (new Set(cfg.bootOrder).size !== cfg.bootOrder.length) errs.push('Boot order contains duplicates.');
  if (!['nat', 'bridged', 'hostonly', 'none'].includes(cfg.networkMode)) errs.push('Invalid network mode.');
  if (cfg.networkMode === 'bridged' && (!cfg.bridgeInterface || !cfg.bridgeInterface.trim()))
    errs.push('Bridged networking requires a host TAP/bridge adapter name.');
  if (!Number.isFinite(cfg.videoMemoryMB) || cfg.videoMemoryMB < 1 || cfg.videoMemoryMB > 512)
    errs.push('Video RAM must be between 1 MB and 512 MB.');
  return errs;
}

export function newVMConfig(partial: Partial<VMConfig> & { name: string; diskPath: string }): VMConfig {
  const cfg: VMConfig = {
    id: partial.id ?? `vm-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: partial.name,
    osType: partial.osType ?? 'linux',
    memoryMB: partial.memoryMB ?? 2048,
    cpuCores: partial.cpuCores ?? 2,
    diskPath: partial.diskPath,
    diskSizeGB: partial.diskSizeGB ?? 20,
    isoPath: partial.isoPath ?? null,
    bootOrder: partial.bootOrder ?? ['disk', 'cdrom'],
    networkMode: partial.networkMode ?? 'nat',
    bridgeInterface: partial.bridgeInterface ?? '',
    videoMemoryMB: partial.videoMemoryMB ?? 128,
    enable3D: partial.enable3D ?? false,
    sharedFolderPath: partial.sharedFolderPath ?? null,
    createdAt: partial.createdAt ?? new Date().toISOString(),
  };
  return cfg;
}

/** One-click preset for running NX OS (Boss spec: 4 GB RAM, 2 CPU, 25 GB disk). */
export function nxosPreset(diskPath: string, isoPath: string | null): VMConfig {
  return newVMConfig({
    name: 'NX OS',
    osType: 'nxos',
    memoryMB: 4096,
    cpuCores: 2,
    diskPath,
    diskSizeGB: 25,
    isoPath,
    bootOrder: ['cdrom', 'disk'],
    networkMode: 'nat',
    videoMemoryMB: 128,
  });
}
