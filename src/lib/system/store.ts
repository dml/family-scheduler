import { decryptCell, encryptCell, type KeyRing } from '../crypto/cells';
import type { RowStore } from './rowStore';

/** 'passkeys' is unused since login moved to Google; kept so old rows still decrypt and rotate. */
export type SystemTab = 'users' | 'invites' | 'passkeys' | 'googleLinks' | 'points' | 'approvals' | 'config';

export interface Row<T> {
  index: number;
  value: T;
}

/**
 * Typed, encrypted access to the system sheet.
 * Reads decrypt every row of a tab (fine at family scale) and are cached briefly;
 * any write to a tab drops that tab's cache.
 */
export class SystemStore {
  private cache = new Map<SystemTab, { at: number; rows: Row<unknown>[] }>();

  constructor(
    private rows: RowStore,
    private ring: KeyRing,
    private ttlMs = 15_000,
  ) {}

  async list<T>(tab: SystemTab): Promise<Row<T>[]> {
    const hit = this.cache.get(tab);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.rows as Row<T>[];
    const cells = await this.rows.readAll(tab);
    const rows = cells
      .map((cell, index) => ({ cell, index }))
      .filter(({ cell }) => cell.length > 0)
      .map(({ cell, index }) => ({ index, value: decryptCell<T>(this.ring, tab, cell) }));
    this.cache.set(tab, { at: Date.now(), rows });
    return rows;
  }

  async find<T>(tab: SystemTab, pred: (v: T) => boolean): Promise<Row<T> | undefined> {
    return (await this.list<T>(tab)).find((r) => pred(r.value));
  }

  async insert<T>(tab: SystemTab, value: T): Promise<void> {
    await this.rows.append(tab, encryptCell(this.ring, tab, value));
    this.cache.delete(tab);
  }

  async update<T>(tab: SystemTab, index: number, value: T): Promise<void> {
    await this.rows.update(tab, index, encryptCell(this.ring, tab, value));
    this.cache.delete(tab);
  }

  /** Decrypt everything with any known key and write it back with the current key. */
  async reencryptAll(tabs: SystemTab[]): Promise<number> {
    let count = 0;
    for (const tab of tabs) {
      const cells = await this.rows.readAll(tab);
      const out = cells.map((cell) => (cell ? encryptCell(this.ring, tab, decryptCell(this.ring, tab, cell)) : cell));
      await this.rows.replaceAll(tab, out);
      this.cache.delete(tab);
      count += out.filter(Boolean).length;
    }
    return count;
  }

  clearCache() {
    this.cache.clear();
  }
}

export const ALL_TABS: SystemTab[] = ['users', 'invites', 'passkeys', 'googleLinks', 'points', 'approvals', 'config'];
