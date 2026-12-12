import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * A row store keeps one opaque (encrypted) string per row, per logical tab.
 * Row index = position in the array returned by readAll.
 * Implementations: Google Sheets (production), JSON file (local dev), memory (tests).
 */
export interface RowStore {
  readAll(tab: string): Promise<string[]>;
  append(tab: string, cell: string): Promise<void>;
  update(tab: string, index: number, cell: string): Promise<void>;
  replaceAll(tab: string, cells: string[]): Promise<void>;
}

export class MemoryRowStore implements RowStore {
  private data = new Map<string, string[]>();
  async readAll(tab: string) {
    return [...(this.data.get(tab) ?? [])];
  }
  async append(tab: string, cell: string) {
    const rows = this.data.get(tab) ?? [];
    rows.push(cell);
    this.data.set(tab, rows);
  }
  async update(tab: string, index: number, cell: string) {
    const rows = this.data.get(tab) ?? [];
    if (index < 0 || index >= rows.length) throw new Error(`Row ${index} out of range in ${tab}`);
    rows[index] = cell;
  }
  async replaceAll(tab: string, cells: string[]) {
    this.data.set(tab, [...cells]);
  }
  /** Test helper: raw access, e.g. to simulate tampering. */
  raw(tab: string) {
    return this.data.get(tab) ?? [];
  }
}

/** Local development store: .data/system.json holds the same encrypted cells production keeps in Sheets. */
export class FileRowStore implements RowStore {
  constructor(private file = path.join(process.cwd(), '.data', 'system.json')) {}

  private async load(): Promise<Record<string, string[]>> {
    try {
      return JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
  }
  private async save(data: Record<string, string[]>) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, this.file);
  }
  async readAll(tab: string) {
    return (await this.load())[tab] ?? [];
  }
  async append(tab: string, cell: string) {
    const data = await this.load();
    (data[tab] ??= []).push(cell);
    await this.save(data);
  }
  async update(tab: string, index: number, cell: string) {
    const data = await this.load();
    const rows = data[tab] ?? [];
    if (index < 0 || index >= rows.length) throw new Error(`Row ${index} out of range in ${tab}`);
    rows[index] = cell;
    await this.save(data);
  }
  async replaceAll(tab: string, cells: string[]) {
    const data = await this.load();
    data[tab] = [...cells];
    await this.save(data);
  }
}
