import { useCallback, useEffect, useState } from 'react';
import type { VMConfig, EngineInfo, SnapshotInfo, OSType, NetworkMode, BootDevice } from '@shared/types';
import { newVMConfig } from '@shared/types';
import type { VMState } from '../preload/preload';

const api = window.nxvirtual;
const OS_LABEL: Record<OSType, string> = { nxos: 'NX OS', linux: 'Linux', windows: 'Windows', other: 'Other' };

export default function App() {
  const [vms, setVms] = useState<VMState[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [version, setVersion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAppSettings, setShowAppSettings] = useState(false);
  const [tab, setTab] = useState<'overview' | 'snapshots'>('overview');
  const [busy, setBusy] = useState(false);

  const sel = vms.find((v) => v.id === selId) ?? null;

  const refresh = useCallback(async () => {
    try {
      const list = await api.listVMs();
      setVms(list);
      setEngine(await api.engineInfo());
    } catch (e) { setError(String((e as Error).message ?? e)); }
  }, []);

  useEffect(() => {
    void refresh();
    void api.appVersion().then(setVersion).catch(() => undefined);
    api.onVMsChanged((list) => setVms(list));
  }, [refresh]);

  useEffect(() => { if (!selId && vms.length) setSelId(vms[0].id); }, [vms, selId]);

  const act = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await fn();
      await refresh();
      if (okMsg) setNotice(okMsg);
    } catch (e) {
      setError((e as Error).message ?? String(e));
    } finally { setBusy(false); }
  };

  const startVM = () => sel && act(async () => {
    const r = await api.startVM(sel.id);
    if (r.fellBack) setNotice(`Started with software emulation (TCG) — hardware acceleration (WHPX) was unavailable, so this VM will run slower.`);
    else setNotice(`Started "${sel.name}" (acceleration: ${String(r.accelUsed).toUpperCase()}). The VM console opened in QEMU's window.`);
  });
  const pauseResume = () => sel && act(() => (sel.status === 'paused' ? api.resumeVM(sel.id) : api.pauseVM(sel.id)));
  const doDiscard = () => sel && act(async () => {
    const r = await api.discardVM(sel.id);
    setNotice(r.restoredSnapshot ? `Discarded session and rolled the disk back to snapshot "${r.restoredSnapshot}".` : 'Discarded session (VM powered off; no snapshot existed to roll back to).');
  });
  const doDelete = () => {
    if (!sel) return;
    const delDisk = window.confirm(`Delete VM "${sel.name}"?\n\nOK = also delete its virtual disk file.\nCancel = keep the VM. (Use Settings > Danger via a second prompt to remove config only — see next dialog.)`);
    if (!delDisk) {
      const cfgOnly = window.confirm('Remove the VM configuration only and KEEP the disk file?');
      if (!cfgOnly) return;
      void act(() => api.deleteVM(sel.id, false), 'VM removed (disk file kept).');
      setSelId(null);
      return;
    }
    void act(() => api.deleteVM(sel.id, true), 'VM and disk deleted.');
    setSelId(null);
  };
  const runNxos = () => act(async () => {
    const folder = await api.pickFolder('Choose folder for the NX OS virtual disk');
    if (!folder) return;
    const iso = await api.pickIso();
    const diskPath = `${folder}/NX-OS-disk.qcow2`;
    const preset = await api.nxosPreset(diskPath, iso);
    await api.createVM(preset);
    setSelId(preset.id);
    setNotice(iso ? 'NX OS virtual machine created with your ISO attached. Press Start to boot it.' : 'NX OS virtual machine created (no ISO attached). Attach an ISO in Settings > Storage, or use "Get NX OS ISO".');
  });

  return (
    <div className="app">
      <div className="header">
        <div className="logo">NX <span>Virtual</span></div>
        <div className="toolbar">
          <button className="primary" disabled={busy} onClick={() => setShowWizard(true)}>＋ New</button>
          <button disabled={!sel || busy} onClick={() => setShowSettings(true)}>⚙ Settings</button>
          <button disabled={!sel || sel.status !== 'stopped' || busy} onClick={startVM}>▶ Start</button>
          <button disabled={!sel || sel.status === 'stopped' || busy} onClick={pauseResume}>{sel?.status === 'paused' ? '▶ Resume' : '⏸ Pause'}</button>
          <button disabled={!sel || sel.status === 'stopped' || busy} onClick={() => sel && act(() => api.resetVM(sel.id), 'VM reset signal sent.')}>↻ Reset</button>
          <button disabled={!sel || sel.status === 'stopped' || busy} onClick={() => sel && act(() => api.powerOffVM(sel.id), 'VM powered off.')}>⏻ Power Off</button>
          <button className="danger" disabled={!sel || busy} onClick={doDiscard}>🗑 Discard</button>
          <button disabled={!sel || sel.status !== 'stopped' || busy} onClick={doDelete}>✖ Remove</button>
          <button disabled={busy} onClick={runNxos}>🚀 Run NX OS</button>
          <button disabled={busy} onClick={() => setShowAppSettings(true)}>🧩 Engine</button>
        </div>
      </div>

      {error && <div className="error">⚠ {error}</div>}
      {notice && <div className="notice">✓ {notice}</div>}

      <div className="main">
        <div className="sidebar">
          {vms.length === 0 && <div className="empty">No virtual machines yet.<br />Click “New” to create one, or “Run NX OS” for the one-click preset.</div>}
          {vms.map((vm) => (
            <div key={vm.id} className={`vmitem ${vm.id === selId ? 'sel' : ''}`} onClick={() => { setSelId(vm.id); setTab('overview'); }}>
              <div className="nm"><span className={`dot ${vm.status}`} />{vm.name}</div>
              <div className="meta">{OS_LABEL[vm.osType]} • {vm.memoryMB} MB • {vm.cpuCores} CPU • {vm.status}</div>
            </div>
          ))}
        </div>

        <div className="details">
          {!sel && <div className="empty">Select a virtual machine to see its details.</div>}
          {sel && (
            <>
              <h2>{sel.name}</h2>
              <div className="sub">{OS_LABEL[sel.osType]} • Status: <b>{sel.status}</b>
                {sel.accelUsed && <> • Acceleration: <b>{sel.accelUsed === 'tcg' ? 'Emulation (TCG — slower)' : sel.accelUsed.toUpperCase()}</b></>}
              </div>
              <div className="tabs">
                <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Overview</button>
                <button className={tab === 'snapshots' ? 'active' : ''} onClick={() => setTab('snapshots')}>Snapshots</button>
              </div>
              {tab === 'overview' && (
                <div className="grid">
                  <div className="card"><h4>System</h4>
                    <p><b>RAM:</b> {sel.memoryMB} MB</p><p><b>CPUs:</b> {sel.cpuCores}</p>
                    <p><b>Boot order:</b> {sel.bootOrder.join(' → ')}</p></div>
                  <div className="card"><h4>Storage</h4>
                    <p><b>Disk:</b> {sel.diskPath}</p><p><b>Size:</b> {sel.diskSizeGB} GB (qcow2)</p>
                    <p><b>ISO:</b> {sel.isoPath ?? 'None attached'}</p></div>
                  <div className="card"><h4>Network</h4>
                    <p><b>Mode:</b> {sel.networkMode}</p>
                    {sel.networkMode === 'bridged' && <p><b>Adapter:</b> {sel.bridgeInterface}</p>}</div>
                  <div className="card"><h4>Display</h4>
                    <p><b>Video RAM:</b> {sel.videoMemoryMB} MB</p>
                    <p><b>3D (virtio-gpu-gl):</b> {sel.enable3D ? 'On' : 'Off'}</p>
                    <p><b>Shared folder:</b> {sel.sharedFolderPath ?? 'None'}</p></div>
                </div>
              )}
              {tab === 'snapshots' && <Snapshots vm={sel} act={act} busy={busy} />}
            </>
          )}
        </div>
      </div>

      <div className="statusbar">
        <span>Engine: <b>{engine?.version ?? 'not found'}</b>{engine ? ` (${engine.source})` : ''}</span>
        <span>Accelerators: <b>{engine?.supportedAccels.join(', ') || '—'}</b></span>
        {sel && <span>Selected: <b>{sel.name}</b> • {sel.memoryMB} MB RAM • {sel.cpuCores} CPU</span>}
        <span style={{ marginLeft: 'auto' }}>NX Virtual v{version}</span>
      </div>

      {showWizard && <Wizard onClose={() => setShowWizard(false)} act={act} onCreated={(id) => { setSelId(id); setShowWizard(false); }} />}
      {showSettings && sel && <SettingsDialog vm={sel} onClose={() => setShowSettings(false)} act={act} />}
      {showAppSettings && <EngineDialog engine={engine} onClose={() => setShowAppSettings(false)} act={act} refresh={refresh} />}
    </div>
  );
}

function Snapshots({ vm, act, busy }: { vm: VMState; act: (fn: () => Promise<unknown>, msg?: string) => Promise<void>; busy: boolean }) {
  const [snaps, setSnaps] = useState<SnapshotInfo[]>([]);
  const [name, setName] = useState('');
  const load = useCallback(() => { void api.listSnapshots(vm.id).then(setSnaps).catch(() => setSnaps([])); }, [vm.id]);
  useEffect(load, [load, vm.status]);
  const stopped = vm.status === 'stopped';
  return (
    <div>
      <p className="sub">Snapshots are stored inside the qcow2 disk. The VM must be stopped (v1.0 takes offline snapshots).</p>
      <div style={{ display: 'flex', gap: 8, maxWidth: 480 }}>
        <input placeholder="Snapshot name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!stopped || busy || !name.trim()}
          onClick={() => act(async () => { setSnaps(await api.takeSnapshot(vm.id, name.trim())); setName(''); }, `Snapshot "${name.trim()}" taken.`)}>Take</button>
      </div>
      {!stopped && <p className="sub" style={{ marginTop: 8 }}>Stop the VM to take, restore or delete snapshots.</p>}
      {snaps.length === 0 ? <div className="empty">No snapshots yet.</div> : (
        <table><thead><tr><th>Name</th><th>Size on disk</th><th>Date</th><th>VM clock</th><th /></tr></thead>
          <tbody>{snaps.map((s) => (
            <tr key={s.name}><td>{s.name}</td><td>{s.sizeOnDisk}</td><td>{s.date}</td><td>{s.vmClock}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button disabled={!stopped || busy} onClick={() => act(async () => { await api.restoreSnapshot(vm.id, s.name); }, `Restored snapshot "${s.name}".`)}>Restore</button>{' '}
                <button className="danger" disabled={!stopped || busy} onClick={() => act(async () => { setSnaps(await api.deleteSnapshot(vm.id, s.name)); }, `Snapshot "${s.name}" deleted.`)}>Delete</button>
              </td></tr>
          ))}</tbody></table>
      )}
    </div>
  );
}

function Wizard({ onClose, act, onCreated }: { onClose: () => void; act: (fn: () => Promise<unknown>, msg?: string) => Promise<void>; onCreated: (id: string) => void }) {
  const [name, setName] = useState('New VM');
  const [osType, setOsType] = useState<OSType>('linux');
  const [memoryMB, setMemoryMB] = useState(2048);
  const [cpuCores, setCpuCores] = useState(2);
  const [diskSizeGB, setDiskSizeGB] = useState(20);
  const [diskPath, setDiskPath] = useState('');
  const [isoPath, setIsoPath] = useState<string | null>(null);

  const pickDisk = async () => { const p = await api.pickSaveDisk(`${name.replace(/[^\w -]/g, '') || 'vm'}.qcow2`); if (p) setDiskPath(p); };
  const create = () => act(async () => {
    if (!diskPath) throw new Error('Choose a location for the virtual disk first.');
    const cfg: VMConfig = newVMConfig({ name, osType, memoryMB, cpuCores, diskSizeGB, diskPath, isoPath, bootOrder: isoPath ? ['cdrom', 'disk'] : ['disk', 'cdrom'] });
    await api.createVM(cfg);
    onCreated(cfg.id);
  }, `Virtual machine "${name}" created (disk ${diskSizeGB} GB).`);

  return (
    <div className="modal-back"><div className="modal">
      <h3>Create Virtual Machine</h3>
      <label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} />
      <label>OS type</label>
      <select value={osType} onChange={(e) => setOsType(e.target.value as OSType)}>
        <option value="nxos">NX OS</option><option value="linux">Linux</option>
        <option value="windows">Windows</option><option value="other">Other</option>
      </select>
      <div className="row">
        <div><label>RAM: {memoryMB} MB</label><input type="range" min={256} max={32768} step={256} value={memoryMB} onChange={(e) => setMemoryMB(Number(e.target.value))} /></div>
        <div><label>CPU cores: {cpuCores}</label><input type="range" min={1} max={16} step={1} value={cpuCores} onChange={(e) => setCpuCores(Number(e.target.value))} /></div>
      </div>
      <label>Virtual disk size: {diskSizeGB} GB</label>
      <input type="range" min={4} max={500} step={1} value={diskSizeGB} onChange={(e) => setDiskSizeGB(Number(e.target.value))} />
      <label>Disk location (.qcow2)</label>
      <div style={{ display: 'flex', gap: 8 }}><input value={diskPath} readOnly placeholder="Not chosen" /><button onClick={pickDisk}>Browse…</button></div>
      <label>Installer ISO (optional)</label>
      <div style={{ display: 'flex', gap: 8 }}><input value={isoPath ?? ''} readOnly placeholder="None" />
        <button onClick={async () => setIsoPath(await api.pickIso())}>Browse…</button>
        {isoPath && <button onClick={() => setIsoPath(null)}>Clear</button>}</div>
      <div className="actions"><button onClick={onClose}>Cancel</button><button className="primary" onClick={create}>Create VM</button></div>
    </div></div>
  );
}

function SettingsDialog({ vm, onClose, act }: { vm: VMState; onClose: () => void; act: (fn: () => Promise<unknown>, msg?: string) => Promise<void> }) {
  const [f, setF] = useState<VMConfig>({ ...vm });
  const stopped = vm.status === 'stopped';
  const set = (p: Partial<VMConfig>) => setF((x) => ({ ...x, ...p }));
  const toggleBoot = (d: BootDevice) => {
    const has = f.bootOrder.includes(d);
    set({ bootOrder: has ? f.bootOrder.filter((x) => x !== d) : [...f.bootOrder, d] });
  };
  const moveBoot = (d: BootDevice, dir: -1 | 1) => {
    const arr = [...f.bootOrder]; const i = arr.indexOf(d); const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]]; set({ bootOrder: arr });
  };
  const save = () => act(async () => { await api.updateVM(vm.id, f); onClose(); }, 'Settings saved.');
  return (
    <div className="modal-back"><div className="modal">
      <h3>Settings — {vm.name}</h3>
      {!stopped && <p className="sub">VM is {vm.status}. Stop it before changing hardware settings (changes are blocked while running).</p>}
      <fieldset disabled={!stopped} style={{ border: 0, padding: 0, margin: 0 }}>
        <label>General — Name</label><input value={f.name} onChange={(e) => set({ name: e.target.value })} />
        <label>OS type</label>
        <select value={f.osType} onChange={(e) => set({ osType: e.target.value as OSType })}>
          <option value="nxos">NX OS</option><option value="linux">Linux</option><option value="windows">Windows</option><option value="other">Other</option>
        </select>
        <div className="row">
          <div><label>System — RAM: {f.memoryMB} MB</label><input type="range" min={256} max={32768} step={256} value={f.memoryMB} onChange={(e) => set({ memoryMB: Number(e.target.value) })} /></div>
          <div><label>CPU cores: {f.cpuCores}</label><input type="range" min={1} max={16} value={f.cpuCores} onChange={(e) => set({ cpuCores: Number(e.target.value) })} /></div>
        </div>
        <label>System — Boot order (top = first)</label>
        {(['disk', 'cdrom', 'network'] as BootDevice[]).map((d) => (
          <div key={d} className="check">
            <input type="checkbox" checked={f.bootOrder.includes(d)} onChange={() => toggleBoot(d)} />
            <span style={{ flex: 1 }}>{d === 'disk' ? 'Hard Disk' : d === 'cdrom' ? 'CD/DVD (ISO)' : 'Network'}</span>
            <button disabled={!f.bootOrder.includes(d)} onClick={() => moveBoot(d, -1)}>↑</button>
            <button disabled={!f.bootOrder.includes(d)} onClick={() => moveBoot(d, 1)}>↓</button>
          </div>
        ))}
        <label>Storage — Installer ISO</label>
        <div style={{ display: 'flex', gap: 8 }}><input value={f.isoPath ?? ''} readOnly placeholder="None attached" />
          <button onClick={async () => { const p = await api.pickIso(); if (p) set({ isoPath: p }); }}>Attach…</button>
          {f.isoPath && <button onClick={() => set({ isoPath: null })}>Eject</button>}</div>
        <label>Network — Mode</label>
        <select value={f.networkMode} onChange={(e) => set({ networkMode: e.target.value as NetworkMode })}>
          <option value="nat">NAT (internet via host)</option>
          <option value="hostonly">Host-only (isolated, no internet)</option>
          <option value="bridged">Bridged (TAP adapter required)</option>
          <option value="none">Not attached</option>
        </select>
        {f.networkMode === 'bridged' && (<><label>TAP/bridge adapter name on host</label>
          <input value={f.bridgeInterface} onChange={(e) => set({ bridgeInterface: e.target.value })} placeholder="e.g. tap0" /></>)}
        <div className="row">
          <div><label>Display — Video RAM: {f.videoMemoryMB} MB</label><input type="range" min={16} max={256} step={16} value={f.videoMemoryMB} onChange={(e) => set({ videoMemoryMB: Number(e.target.value) })} /></div>
          <div><label>Shared folder (9p, Linux/NX OS guests)</label>
            <div style={{ display: 'flex', gap: 8 }}><input value={f.sharedFolderPath ?? ''} readOnly placeholder="None" />
              <button onClick={async () => { const p = await api.pickFolder('Shared folder'); if (p) set({ sharedFolderPath: p }); }}>…</button>
              {f.sharedFolderPath && <button onClick={() => set({ sharedFolderPath: null })}>✖</button>}</div></div>
        </div>
        <div className="check"><input type="checkbox" checked={f.enable3D} onChange={(e) => set({ enable3D: e.target.checked })} />
          <span>3D acceleration (virtio-gpu-gl — needs host OpenGL support)</span></div>
      </fieldset>
      <div className="actions"><button onClick={onClose}>Close</button><button className="primary" disabled={!stopped} onClick={save}>Save</button></div>
    </div></div>
  );
}

function EngineDialog({ engine, onClose, act, refresh }: { engine: EngineInfo | null; onClose: () => void; act: (fn: () => Promise<unknown>, msg?: string) => Promise<void>; refresh: () => Promise<void> }) {
  const [dir, setDir] = useState<string | null>(null);
  useEffect(() => { void api.getQemuDir().then(setDir); }, []);
  return (
    <div className="modal-back"><div className="modal">
      <h3>QEMU Engine</h3>
      <p><b>Status:</b> {engine?.version ?? 'Not found'}</p>
      <p><b>Source:</b> {engine?.source ?? '—'} {engine?.qemuDir ? `• ${engine.qemuDir}` : ''}</p>
      <p><b>Binary:</b> {engine?.qemuSystemPath ?? '—'}</p>
      <p><b>Accelerators:</b> {engine?.supportedAccels.join(', ') || '—'}</p>
      <p className="sub">NX Virtual uses the bundled QEMU engine when present. You can instead point it at a QEMU folder you installed yourself (folder containing qemu-system-x86_64). Hardware acceleration (WHPX on Windows) is used automatically when available; otherwise VMs run in emulation (TCG) and the status is shown honestly in the VM header.</p>
      <label>Custom QEMU folder</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={dir ?? ''} readOnly placeholder="Using bundled / system QEMU" />
        <button onClick={async () => { const p = await api.pickFolder('QEMU folder'); if (p) { setDir(p); await act(() => api.setQemuDir(p), 'QEMU folder saved.'); await refresh(); } }}>Browse…</button>
        {dir && <button onClick={() => { setDir(null); void act(() => api.setQemuDir(null), 'Reverted to bundled / system QEMU.').then(refresh); }}>Clear</button>}
      </div>
      <label>NX OS</label>
      <button onClick={() => void api.openNxosDownload()}>Get NX OS ISO (GitHub releases)…</button>
      <div className="actions"><button onClick={onClose}>Close</button></div>
    </div></div>
  );
}
