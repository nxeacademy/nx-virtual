import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { VMStore } from './store';
import { QemuManager } from './qemuManager';
import type { VMConfig } from '../shared/types';
import { nxosPreset } from '../shared/types';

let win: BrowserWindow | null = null;
let store: VMStore;
let qemu: QemuManager;

function dataDir(): string {
  // Portable-friendly: when NX_VIRTUAL_PORTABLE_DATA is set (portable build), keep data beside the app.
  if (process.env.NX_VIRTUAL_PORTABLE_DATA) return process.env.NX_VIRTUAL_PORTABLE_DATA;
  if ((process as any).resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'app.asar')) === false && process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'NXVirtualData');
  }
  return app.getPath('userData');
}

function bundledQemuDir(): string | null {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'qemu'),
    path.join(app.getAppPath(), 'qemu'),
    path.join(path.dirname(app.getPath('exe')), 'resources', 'qemu'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(path.join(c, process.platform === 'win32' ? 'qemu-system-x86_64.exe' : 'qemu-system-x86_64'))) return c;
  }
  return candidates[0] ?? null;
}

function vmState(vm: VMConfig) {
  const running = qemu.isRunning(vm.id);
  const info = qemu.runningInfo(vm.id);
  return {
    ...vm,
    status: !running ? 'stopped' : info?.paused ? 'paused' : 'running',
    accelUsed: info?.accelUsed ?? null,
    startedAt: info?.startedAt ?? null,
  };
}

function pushState(): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('vms:changed', store.list().map(vmState));
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 560,
    title: 'NX Virtual',
    backgroundColor: '#12122b',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'));
}

app.whenReady().then(() => {
  store = new VMStore(dataDir());
  qemu = new QemuManager({
    bundledDir: bundledQemuDir(),
    getUserDir: () => store.getQemuDir(),
    onStateChange: pushState,
  });

  ipcMain.handle('vms:list', () => store.list().map(vmState));
  ipcMain.handle('vms:create', async (_e, cfg: VMConfig) => {
    const created = store.create(cfg);
    try { await qemu.createDisk(created); }
    catch (e) { store.remove(created.id); throw e; }
    pushState();
    return vmState(created);
  });
  ipcMain.handle('vms:update', (_e, id: string, patch: Partial<VMConfig>) => {
    const updated = store.update(id, patch);
    pushState();
    return vmState(updated);
  });
  ipcMain.handle('vms:delete', async (_e, id: string, deleteDisk: boolean) => {
    const vm = store.get(id);
    if (!vm) throw new Error('VM not found.');
    if (qemu.isRunning(id)) throw new Error('Stop the VM before deleting it.');
    store.remove(id);
    if (deleteDisk && fs.existsSync(vm.diskPath)) fs.unlinkSync(vm.diskPath);
    pushState();
    return true;
  });
  ipcMain.handle('vm:start', async (_e, id: string) => {
    const vm = store.get(id); if (!vm) throw new Error('VM not found.');
    const res = await qemu.start(vm);
    pushState();
    return res;
  });
  ipcMain.handle('vm:pause', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.pause(vm); pushState(); return true; });
  ipcMain.handle('vm:resume', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.resume(vm); pushState(); return true; });
  ipcMain.handle('vm:reset', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.reset(vm); pushState(); return true; });
  ipcMain.handle('vm:poweroff', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.powerOff(vm); pushState(); return true; });
  ipcMain.handle('vm:discard', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); const r = await qemu.discard(vm); pushState(); return r; });

  ipcMain.handle('snapshots:list', async (_e, id: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); return qemu.listSnapshots(vm); });
  ipcMain.handle('snapshots:take', async (_e, id: string, name: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.takeSnapshot(vm, name); return qemu.listSnapshots(vm); });
  ipcMain.handle('snapshots:restore', async (_e, id: string, name: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.restoreSnapshot(vm, name); return qemu.listSnapshots(vm); });
  ipcMain.handle('snapshots:delete', async (_e, id: string, name: string) => { const vm = store.get(id); if (!vm) throw new Error('VM not found.'); await qemu.deleteSnapshot(vm, name); return qemu.listSnapshots(vm); });

  ipcMain.handle('engine:info', () => qemu.engineInfo());
  ipcMain.handle('settings:getQemuDir', () => store.getQemuDir());
  ipcMain.handle('settings:setQemuDir', (_e, dir: string | null) => { store.setQemuDir(dir); return true; });

  ipcMain.handle('dialog:pickIso', async () => {
    const r = await dialog.showOpenDialog({ title: 'Select ISO image', filters: [{ name: 'ISO images', extensions: ['iso', 'img'] }], properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:pickFolder', async (_e, title: string) => {
    const r = await dialog.showOpenDialog({ title, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:pickSaveDisk', async (_e, defaultName: string) => {
    const r = await dialog.showSaveDialog({ title: 'Virtual disk location', defaultPath: defaultName, filters: [{ name: 'QCOW2 disk', extensions: ['qcow2'] }] });
    return r.canceled ? null : r.filePath ?? null;
  });
  ipcMain.handle('nxos:preset', (_e, diskPath: string, isoPath: string | null) => nxosPreset(diskPath, isoPath));
  ipcMain.handle('nxos:openDownloadPage', async () => { await shell.openExternal('https://github.com/nxeacademy/nx-os/releases'); return true; });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:dataDir', () => dataDir());

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
