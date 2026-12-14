import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing, sha256Hex } from '@/lib/crypto/cells';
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
    await expect(weeks.getWeek(jegor, dima.id, WEEK)).rejects.toThrow(/Not allowed/);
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

describe('family calendar', () => {
  const skate = { title: 'Skate Park', date: '2026-12-16', start: '16:00', end: '17:30' };

  beforeEach(async () => {
    for (const u of [dima, jegor, ania]) await repo.upsertGoogleLink(u.id, { googleEmail: `${u.name}@Example.com` });
    await weeks.setFamilyCalendar(dima, 'family');
  });

  it('shows an event only on the weeks of the people it is for', async () => {
    const res = await weeks.addFamilyEvent(dima, { ...skate, personIds: [dima.id, jegor.id] });
    expect('event' in res).toBe(true);
    const titles = async (u: User) => (await weeks.getWeek(dima, u.id, WEEK)).events.map((e) => e.title);
    expect(await titles(dima)).toEqual(['Skate Park']);
    expect(await titles(jegor)).toEqual(['Skate Park']);
    expect(await titles(ania)).toEqual([]);
    expect((await weeks.getWeek(dima, jegor.id, WEEK)).events[0].family).toBe(true);
  });

  it('returns conflicts instead of writing, unless forced', async () => {
    await weeks.addEvent(jegor, jegor.id, { title: 'Basen', date: '2026-12-16', start: '17:00', end: '18:00' });
    const res = await weeks.addFamilyEvent(dima, { ...skate, personIds: [jegor.id, ania.id] });
    expect(res).toEqual({ conflicts: [expect.objectContaining({ personId: jegor.id, title: 'Basen' })], unchecked: [] });
    expect(await weeks.listFamilyEvents(dima, '2026-12-14', '2026-12-20')).toHaveLength(0);
    expect('event' in (await weeks.addFamilyEvent(dima, { ...skate, personIds: [jegor.id, ania.id] }, true))).toBe(true);
    // the family event now blocks the kid's own calendar too
    const own = await weeks.addEvent(ania, ania.id, { title: 'Urodziny', date: '2026-12-16', start: '15:00', end: '16:30' });
    expect('conflicts' in own && own.conflicts[0].title).toBe('Skate Park');
  });

  it('ignores the event itself when moving it, and lets only admins manage it', async () => {
    const res = await weeks.addFamilyEvent(dima, { ...skate, personIds: [jegor.id] });
    if (!('event' in res)) throw new Error('expected event');
    const moved = await weeks.updateFamilyEvent(dima, res.event.id, { ...skate, start: '16:30', end: '18:00', personIds: [jegor.id] });
    expect('event' in moved && moved.event.start).toBe('16:30');
    await expect(weeks.addFamilyEvent(jegor, { ...skate, personIds: [jegor.id] })).rejects.toThrow(/Only a parent/);
    await expect(weeks.deleteFamilyEvent(jegor, res.event.id)).rejects.toThrow();
    await weeks.deleteFamilyEvent(dima, res.event.id);
    expect((await weeks.getWeek(dima, jegor.id, WEEK)).events).toEqual([]);
  });

  it('counts a vacation (all-day) as busy and shows each event once', async () => {
    await weeks.addFamilyEvent(dima, { title: 'Urlop', date: '2026-12-19', allDay: true, endDate: '2026-12-27', personIds: [dima.id, jegor.id, ania.id] });
    const res = await weeks.checkConflicts(dima, [ania.id], { title: 'x', date: '2026-12-20', start: '10:00', end: '11:00' });
    expect(res.conflicts.map((c) => c.title)).toEqual(['Urlop']);
    expect((await weeks.getWeek(dima, ania.id, WEEK)).events).toHaveLength(1);
  });
});

describe('MCP token', () => {
  it('stores only the hash, and a new token replaces the old one', async () => {
    const first = await repo.createMcpToken(dima.id);
    const second = await repo.createMcpToken(dima.id);
    expect(second).not.toBe(first);
    expect(await repo.getConfig('mcp:tokenHash')).toBe(sha256Hex(second));
    expect(await repo.getConfig('mcp:actorId')).toBe(dima.id);
    expect(JSON.stringify(rows)).not.toContain(second);
  });
});
