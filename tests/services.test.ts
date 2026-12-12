import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@/lib/crypto/cells';
import { LocalPersonalData } from '@/lib/data/localPersonal';
import { WeekService } from '@/lib/services/weekService';
import { Repo, type User } from '@/lib/system/repo';
import { MemoryRowStore } from '@/lib/system/rowStore';
import { SystemStore } from '@/lib/system/store';

const WEEK = '2026-W51';

let rows: MemoryRowStore;
let repo: Repo;
let weeks: WeekService;
let dima: User;
let jegor: User;
let ania: User;

beforeEach(async () => {
  rows = new MemoryRowStore();
  repo = new Repo(new SystemStore(rows, parseKeyRing(randomBytes(32).toString('base64'), 1), 0));
  weeks = new WeekService(repo, new LocalPersonalData(mkdtempSync(path.join(tmpdir(), 'fs-'))));
  dima = await repo.createUser({ name: 'Dima', role: 'admin', status: 'active' });
  jegor = await repo.createUser({ name: 'Jegor', role: 'kid', status: 'active' });
  ania = await repo.createUser({ name: 'Ania', role: 'kid', status: 'active' });
});

describe('permissions', () => {
  it('lets kids see siblings but not edit them', async () => {
    await expect(weeks.getWeek(jegor, ania.id, WEEK)).resolves.toBeTruthy();
    await expect(weeks.getWeek(jegor, dima.id, WEEK)).rejects.toThrow(/uprawnień/);
    await expect(weeks.addEvent(jegor, ania.id, { title: 'x', date: '2026-12-14', start: '10:00', end: '11:00' })).rejects.toThrow();
  });

  it('turns kids’ todos into suggestions for an admin', async () => {
    const res = await weeks.addItem(jegor, jegor.id, { kind: 'task', title: 'Posprzątaj biurko', date: '2026-12-15' });
    expect(res.suggestionId).toBeDefined();
    expect((await weeks.getWeek(jegor, jegor.id, WEEK)).items).toHaveLength(0);
    await weeks.approveSuggestion(dima, res.suggestionId!, true, 3);
    expect((await weeks.getWeek(jegor, jegor.id, WEEK)).items.map((i) => i.title)).toEqual(['Posprzątaj biurko']);
  });
});

describe('points', () => {
  it('count at once when a kid ticks, and an admin can undo', async () => {
    const tpl = await weeks.addRecurringDuty(dima, jegor.id, { title: 'Pościel łóżko', weekdays: [1, 2, 3, 4, 5], start: '07:00', end: '07:15' }, 2);
    const id = `tpl:${tpl.id}:2026-12-14`;
    const res = await weeks.completeItem(jegor, jegor.id, WEEK, id);
    expect(res.points).toBe(2);
    expect(await repo.balance(jegor.id)).toBe(2);
    await expect(weeks.undoTick(jegor, jegor.id, WEEK, id)).rejects.toThrow();
    await weeks.undoTick(dima, jegor.id, WEEK, id);
    expect(await repo.balance(jegor.id)).toBe(0);
  });

  it('keeps a tamper-evident ledger', async () => {
    await weeks.adjustPoints(dima, jegor.id, 5, 'Bonus');
    await weeks.adjustPoints(dima, jegor.id, 1, 'Bonus 2');
    expect(await repo.verifyLedger()).toBe(-1);
    // swap two ledger rows: each still decrypts, but the chain breaks
    const raw = rows.raw('points');
    [raw[0], raw[1]] = [raw[1], raw[0]];
    expect(await repo.verifyLedger()).toBe(0);
  });

  it('stores only encrypted cells', () => {
    expect(rows.raw('users').join('')).not.toContain('Jegor');
  });
});

describe('invites', () => {
  it('stores only the code hash and expires after use', async () => {
    const code = await repo.createInvite(ania.id);
    const invite = await repo.findValidInvite(code);
    expect(invite?.userId).toBe(ania.id);
    expect(JSON.stringify(invite)).not.toContain(code);
    await repo.markInviteUsed(invite!.id);
    expect(await repo.findValidInvite(code)).toBeUndefined();
  });
});
