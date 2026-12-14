import { randomUUID } from 'node:crypto';
import { GENESIS_HASH, chainHash, randomSecret, safeEqualHex, sha256Hex } from '../crypto/cells';
import type { SystemStore } from './store';

export type Role = 'admin' | 'kid';

export interface User {
  id: string;
  name: string;
  role: Role;
  status: 'invited' | 'active';
  /** Accent color used on the printed sheet and in the app. */
  color: string;
  createdAt: string;
}

export interface Invite {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: string;
  usedAt?: string;
}

export interface Passkey {
  credentialId: string; // base64url
  userId: string;
  publicKey: string; // base64url
  counter: number;
  transports?: string[];
  createdAt: string;
}

export interface GoogleLink {
  userId: string;
  googleEmail: string;
  refreshToken: string;
  /** Calendars the app shows for this person, and the one it writes new events to. */
  readCalendarIds: string[];
  writeCalendarId?: string;
  /** The "Family Scheduler – <name>" spreadsheet in this person's Drive. */
  taskSheetId?: string;
  updatedAt: string;
}

export interface PointsEntry {
  id: string;
  userId: string;
  delta: number;
  reason: string;
  itemRef?: string;
  by: string;
  at: string;
  prev: string;
  hash: string;
}

export interface Approval {
  id: string;
  kind: 'todo_suggestion' | 'tick_outside_app';
  userId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
}

export interface ConfigEntry {
  key: string;
  value: unknown;
}

const now = () => new Date().toISOString();
const DEFAULT_COLORS = ['#1d4ed8', '#b45309', '#047857', '#7c3aed'];

/** Everything the app stores in the encrypted system sheet. */
export class Repo {
  constructor(private store: SystemStore) {}

  // ---- users -------------------------------------------------------------
  async listUsers(): Promise<User[]> {
    return (await this.store.list<User>('users')).map((r) => r.value);
  }
  async getUser(id: string): Promise<User | undefined> {
    return (await this.store.find<User>('users', (u) => u.id === id))?.value;
  }
  async hasActiveAdmin(): Promise<boolean> {
    return (await this.listUsers()).some((u) => u.role === 'admin' && u.status === 'active');
  }
  async createUser(input: { name: string; role: Role; color?: string; status?: User['status'] }): Promise<User> {
    const count = (await this.listUsers()).length;
    const user: User = {
      id: randomUUID(),
      name: input.name.trim(),
      role: input.role,
      status: input.status ?? 'invited',
      color: input.color ?? DEFAULT_COLORS[count % DEFAULT_COLORS.length],
      createdAt: now(),
    };
    await this.store.insert('users', user);
    return user;
  }
  async updateUser(id: string, patch: Partial<Omit<User, 'id'>>): Promise<User> {
    const row = await this.store.find<User>('users', (u) => u.id === id);
    if (!row) throw new Error(`User ${id} not found`);
    const next = { ...row.value, ...patch };
    await this.store.update('users', row.index, next);
    return next;
  }

  // ---- invites -----------------------------------------------------------
  /** Returns the plain invite code once; only its hash is stored. */
  async createInvite(userId: string, ttlHours = 72): Promise<string> {
    const code = randomSecret(24);
    await this.store.insert<Invite>('invites', {
      id: randomUUID(),
      userId,
      codeHash: sha256Hex(code),
      expiresAt: new Date(Date.now() + ttlHours * 3_600_000).toISOString(),
    });
    return code;
  }
  async findValidInvite(code: string): Promise<Invite | undefined> {
    const hash = sha256Hex(code);
    const row = await this.store.find<Invite>('invites', (i) => safeEqualHex(i.codeHash, hash));
    if (!row || row.value.usedAt || new Date(row.value.expiresAt) < new Date()) return undefined;
    return row.value;
  }
  async markInviteUsed(id: string): Promise<void> {
    const row = await this.store.find<Invite>('invites', (i) => i.id === id);
    if (row) await this.store.update('invites', row.index, { ...row.value, usedAt: now() });
  }

  // ---- passkeys ----------------------------------------------------------
  async addPasskey(p: Omit<Passkey, 'createdAt'>): Promise<void> {
    await this.store.insert<Passkey>('passkeys', { ...p, createdAt: now() });
  }
  async getPasskey(credentialId: string): Promise<Passkey | undefined> {
    return (await this.store.find<Passkey>('passkeys', (p) => p.credentialId === credentialId))?.value;
  }
  async listPasskeys(userId: string): Promise<Passkey[]> {
    return (await this.store.list<Passkey>('passkeys')).map((r) => r.value).filter((p) => p.userId === userId);
  }
  async updatePasskeyCounter(credentialId: string, counter: number): Promise<void> {
    const row = await this.store.find<Passkey>('passkeys', (p) => p.credentialId === credentialId);
    if (row) await this.store.update('passkeys', row.index, { ...row.value, counter });
  }

  // ---- google links ------------------------------------------------------
  async getGoogleLink(userId: string): Promise<GoogleLink | undefined> {
    return (await this.store.find<GoogleLink>('googleLinks', (g) => g.userId === userId))?.value;
  }
  async listGoogleLinks(): Promise<GoogleLink[]> {
    return (await this.store.list<GoogleLink>('googleLinks')).map((r) => r.value);
  }
  async upsertGoogleLink(userId: string, patch: Partial<Omit<GoogleLink, 'userId'>>): Promise<GoogleLink> {
    const row = await this.store.find<GoogleLink>('googleLinks', (g) => g.userId === userId);
    const base: GoogleLink = row?.value ?? { userId, googleEmail: '', refreshToken: '', readCalendarIds: [], updatedAt: now() };
    const next: GoogleLink = { ...base, ...patch, userId, updatedAt: now() };
    if (row) await this.store.update('googleLinks', row.index, next);
    else await this.store.insert('googleLinks', next);
    return next;
  }

  // ---- points (append-only, hash-chained) --------------------------------
  async listPoints(userId?: string): Promise<PointsEntry[]> {
    const all = (await this.store.list<PointsEntry>('points')).map((r) => r.value);
    return userId ? all.filter((p) => p.userId === userId) : all;
  }
  async addPoints(input: { userId: string; delta: number; reason: string; by: string; itemRef?: string }): Promise<PointsEntry> {
    const all = await this.listPoints();
    const prev = all.length ? all[all.length - 1].hash : GENESIS_HASH;
    const body = { id: randomUUID(), ...input, at: now(), prev };
    const entry: PointsEntry = { ...body, hash: chainHash(prev, body) };
    await this.store.insert('points', entry);
    return entry;
  }
  async balance(userId: string): Promise<number> {
    return (await this.listPoints(userId)).reduce((sum, p) => sum + p.delta, 0);
  }
  /** Returns the index of the first broken link, or -1 when the whole ledger is intact. */
  async verifyLedger(): Promise<number> {
    const all = await this.listPoints();
    let prev = GENESIS_HASH;
    for (let i = 0; i < all.length; i++) {
      const { hash, ...body } = all[i];
      if (body.prev !== prev || chainHash(prev, body) !== hash) return i;
      prev = hash;
    }
    return -1;
  }

  // ---- approvals ---------------------------------------------------------
  async addApproval(input: Pick<Approval, 'kind' | 'userId' | 'payload'>): Promise<Approval> {
    const a: Approval = { id: randomUUID(), ...input, status: 'pending', createdAt: now() };
    await this.store.insert('approvals', a);
    return a;
  }
  async listApprovals(status?: Approval['status']): Promise<Approval[]> {
    const all = (await this.store.list<Approval>('approvals')).map((r) => r.value);
    return status ? all.filter((a) => a.status === status) : all;
  }
  async decideApproval(id: string, status: 'approved' | 'rejected', by: string): Promise<Approval> {
    const row = await this.store.find<Approval>('approvals', (a) => a.id === id);
    if (!row) throw new Error(`Approval ${id} not found`);
    const next: Approval = { ...row.value, status, decidedBy: by, decidedAt: now() };
    await this.store.update('approvals', row.index, next);
    return next;
  }

  // ---- config ------------------------------------------------------------
  async getConfig<T>(key: string): Promise<T | undefined> {
    return (await this.store.find<ConfigEntry>('config', (c) => c.key === key))?.value.value as T | undefined;
  }
  async setConfig(key: string, value: unknown): Promise<void> {
    const row = await this.store.find<ConfigEntry>('config', (c) => c.key === key);
    if (row) await this.store.update('config', row.index, { key, value });
    else await this.store.insert<ConfigEntry>('config', { key, value });
  }
  /** Point values live here (keyed by template or item ID) so kids cannot edit them in their own sheet. */
  async pointValue(ref: string): Promise<number> {
    return (await this.getConfig<number>(`points:${ref}`)) ?? 0;
  }
}
