import * as fs from 'node:fs';
import * as path from 'node:path';
import { VMConfig, validateVMConfig } from '../shared/types';

interface StoreData { vms: VMConfig[]; settings: { qemuDir: string | null } }

export class VMStore {
  private file: string;
  private data: StoreData;

  constructor(baseDir: string) {
    fs.mkdirSync(baseDir, { recursive: true });
    this.file = path.join(baseDir, 'nx-virtual-vms.json');
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StoreData;
        if (!Array.isArray(this.data.vms)) this.data.vms = [];
        if (!this.data.settings) this.data.settings = { qemuDir: null };
      } catch {
        this.data = { vms: [], settings: { qemuDir: null } };
      }
    } else {
      this.data = { vms: [], settings: { qemuDir: null } };
      this.save();
    }
  }

  private save(): void {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  list(): VMConfig[] { return [...this.data.vms]; }
  get(id: string): VMConfig | undefined { return this.data.vms.find((v) => v.id === id); }

  create(cfg: VMConfig): VMConfig {
    const errs = validateVMConfig(cfg);
    if (errs.length) throw new Error(errs.join(' '));
    if (this.data.vms.some((v) => v.id === cfg.id)) throw new Error('A VM with this id already exists.');
    if (this.data.vms.some((v) => v.name.toLowerCase() === cfg.name.toLowerCase()))
      throw new Error(`A VM named "${cfg.name}" already exists.`);
    this.data.vms.push(cfg);
    this.save();
    return cfg;
  }

  update(id: string, patch: Partial<VMConfig>): VMConfig {
    const idx = this.data.vms.findIndex((v) => v.id === id);
    if (idx < 0) throw new Error('VM not found.');
    const next = { ...this.data.vms[idx], ...patch, id };
    const errs = validateVMConfig(next);
    if (errs.length) throw new Error(errs.join(' '));
    this.data.vms[idx] = next;
    this.save();
    return next;
  }

  remove(id: string): void {
    this.data.vms = this.data.vms.filter((v) => v.id !== id);
    this.save();
  }

  getQemuDir(): string | null { return this.data.settings.qemuDir; }
  setQemuDir(dir: string | null): void { this.data.settings.qemuDir = dir; this.save(); }
}
