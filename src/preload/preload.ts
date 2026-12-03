import { contextBridge, ipcRenderer } from 'electron';
import type { VMConfig, EngineInfo, SnapshotInfo } from '../shared/types';

export interface VMState extends VMConfig {
  status: 'stopped' | 'running' | 'paused';
  accelUsed: string | null;
  startedAt: number | null;
}

const api = {
  listVMs: (): Promise<VMState[]> => ipcRenderer.invoke('vms:list'),
  createVM: (cfg: VMConfig): Promise<VMState> => ipcRenderer.invoke('vms:create', cfg),
  updateVM: (id: string, patch: Partial<VMConfig>): Promise<VMState> => ipcRenderer.invoke('vms:update', id, patch),
  deleteVM: (id: string, deleteDisk: boolean): Promise<boolean> => ipcRenderer.invoke('vms:delete', id, deleteDisk),
  startVM: (id: string): Promise<{ accelUsed: string; fellBack: boolean }> => ipcRenderer.invoke('vm:start', id),
  pauseVM: (id: string): Promise<boolean> => ipcRenderer.invoke('vm:pause', id),
  resumeVM: (id: string): Promise<boolean> => ipcRenderer.invoke('vm:resume', id),
  resetVM: (id: string): Promise<boolean> => ipcRenderer.invoke('vm:reset', id),
  powerOffVM: (id: string): Promise<boolean> => ipcRenderer.invoke('vm:poweroff', id),
  discardVM: (id: string): Promise<{ restoredSnapshot: string | null }> => ipcRenderer.invoke('vm:discard', id),
  listSnapshots: (id: string): Promise<SnapshotInfo[]> => ipcRenderer.invoke('snapshots:list', id),
  takeSnapshot: (id: string, name: string): Promise<SnapshotInfo[]> => ipcRenderer.invoke('snapshots:take', id, name),
  restoreSnapshot: (id: string, name: string): Promise<SnapshotInfo[]> => ipcRenderer.invoke('snapshots:restore', id, name),
  deleteSnapshot: (id: string, name: string): Promise<SnapshotInfo[]> => ipcRenderer.invoke('snapshots:delete', id, name),
  engineInfo: (): Promise<EngineInfo> => ipcRenderer.invoke('engine:info'),
  getQemuDir: (): Promise<string | null> => ipcRenderer.invoke('settings:getQemuDir'),
  setQemuDir: (dir: string | null): Promise<boolean> => ipcRenderer.invoke('settings:setQemuDir', dir),
  pickIso: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickIso'),
  pickFolder: (title: string): Promise<string | null> => ipcRenderer.invoke('dialog:pickFolder', title),
  pickSaveDisk: (defaultName: string): Promise<string | null> => ipcRenderer.invoke('dialog:pickSaveDisk', defaultName),
  nxosPreset: (diskPath: string, isoPath: string | null): Promise<VMConfig> => ipcRenderer.invoke('nxos:preset', diskPath, isoPath),
  openNxosDownload: (): Promise<boolean> => ipcRenderer.invoke('nxos:openDownloadPage'),
  appVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  dataDir: (): Promise<string> => ipcRenderer.invoke('app:dataDir'),
  onVMsChanged: (fn: (vms: VMState[]) => void): void => {
    ipcRenderer.on('vms:changed', (_e, vms) => fn(vms));
  },
};

contextBridge.exposeInMainWorld('nxvirtual', api);
export type NxVirtualApi = typeof api;
