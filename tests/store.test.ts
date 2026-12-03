import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { VMStore } from '../src/main/store';
import { newVMConfig } from '../src/shared/types';

let dir: string; let store: VMStore;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nxv-store-'));
  store = new VMStore(dir);
});

describe('VMStore', () => {
  it('creates, lists, gets and persists across instances', () => {
    const cfg = newVMConfig({ name: 'Alpha', diskPath: '/d/a.qcow2' });
    store.create(cfg);
    expect(store.list()).toHaveLength(1);
    expect(store.get(cfg.id)?.name).toBe('Alpha');
    const store2 = new VMStore(dir);
    expect(store2.list()).toHaveLength(1);
    expect(store2.get(cfg.id)?.diskPath).toBe('/d/a.qcow2');
  });
  it('rejects duplicate names and invalid configs', () => {
    store.create(newVMConfig({ name: 'Alpha', diskPath: '/d/a.qcow2' }));
    expect(() => store.create(newVMConfig({ name: 'alpha', diskPath: '/d/b.qcow2' }))).toThrow(/already exists/);
    const bad = newVMConfig({ name: 'Bad', diskPath: '/d/c.qcow2' }); bad.memoryMB = 1;
    expect(() => store.create(bad)).toThrow(/RAM/);
  });
  it('updates with validation and removes', () => {
    const cfg = newVMConfig({ name: 'Alpha', diskPath: '/d/a.qcow2' });
    store.create(cfg);
    const up = store.update(cfg.id, { memoryMB: 8192 });
    expect(up.memoryMB).toBe(8192);
    expect(() => store.update(cfg.id, { cpuCores: 0 })).toThrow(/CPU/);
    store.remove(cfg.id);
    expect(store.list()).toHaveLength(0);
  });
  it('stores qemu dir setting', () => {
    expect(store.getQemuDir()).toBeNull();
    store.setQemuDir('/opt/qemu');
    expect(new VMStore(dir).getQemuDir()).toBe('/opt/qemu');
  });
});
