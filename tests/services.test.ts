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
let personal: LocalPersonalData;

beforeEach(async () => {
  rows = new MemoryRowStore();
  repo = new Repo(new SystemStore(rows, parseKeyRing(randomBytes(32).toString('base64'), 1), 0));
  personal = new LocalPersonalData(mkdtempSync(path.join(tmpdir(), 'fs-')));
  weeks = new WeekService(repo, personal);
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

  it('invites every family member and shows the event on everyone\'s week', async () => {
    const res = await weeks.addFamilyEvent(dima, skate);
    expect('event' in res && res.event.attendeeEmails).toHaveLength(3);
    const titles = async (u: User) => (await weeks.getWeek(dima, u.id, WEEK)).events.map((e) => e.title);
    expect(await titles(dima)).toEqual(['Skate Park']);
    expect(await titles(jegor)).toEqual(['Skate Park']);
    expect(await titles(ania)).toEqual(['Skate Park']);
    expect((await weeks.getWeek(dima, jegor.id, WEEK)).events[0].family).toBe(true);
  });

  it('returns conflicts instead of writing, unless forced', async () => {
    await weeks.addEvent(jegor, jegor.id, { title: 'Basen', date: '2026-12-16', start: '17:00', end: '18:00' });
    const res = await weeks.addFamilyEvent(dima, skate);
    expect(res).toEqual({ conflicts: [expect.objectContaining({ personId: jegor.id, title: 'Basen' })], unchecked: [] });
    expect(await weeks.listFamilyEvents(dima, '2026-12-14', '2026-12-20')).toHaveLength(0);
    expect('event' in (await weeks.addFamilyEvent(dima, skate, true))).toBe(true);
    // the family event now blocks the kid's own calendar too
    const own = await weeks.addEvent(ania, ania.id, { title: 'Urodziny', date: '2026-12-16', start: '15:00', end: '16:30' });
    expect('conflicts' in own && own.conflicts[0].title).toBe('Skate Park');
  });

  it('ignores the event itself when moving it, and lets only admins manage it', async () => {
    const res = await weeks.addFamilyEvent(dima, skate);
    if (!('event' in res)) throw new Error('expected event');
    const moved = await weeks.updateFamilyEvent(dima, res.event.id, { ...skate, start: '16:30', end: '18:00' });
    expect('event' in moved && moved.event.start).toBe('16:30');
    await expect(weeks.addFamilyEvent(jegor, skate)).rejects.toThrow(/Only a parent/);
    await expect(weeks.deleteFamilyEvent(jegor, res.event.id)).rejects.toThrow();
    await weeks.deleteFamilyEvent(dima, res.event.id);
    expect((await weeks.getWeek(dima, jegor.id, WEEK)).events).toEqual([]);
  });

  it('does not invite people who have the family calendar, but still shows them its events', async () => {
    await weeks.saveCalendarSettings(jegor, { readCalendarIds: ['local', 'family'], writeCalendarId: 'local', familyCalendarId: 'family' });
    const res = await weeks.addFamilyEvent(dima, skate);
    expect('event' in res && res.event.attendeeEmails).toEqual(['Dima@Example.com', 'Ania@Example.com']);
    expect((await weeks.getWeek(dima, jegor.id, WEEK)).events.map((e) => e.title)).toEqual(['Skate Park']); // once, though 'family' is also shown
    await expect(weeks.saveCalendarSettings(jegor, { readCalendarIds: [], writeCalendarId: 'family', familyCalendarId: 'family' })).rejects.toThrow(/must be different/);
  });

  it('lets a parent set the family calendar from their settings', async () => {
    const toma = await repo.createUser({ name: 'Toma', role: 'admin', status: 'active' });
    await weeks.saveCalendarSettings(toma, { readCalendarIds: ['local'], writeCalendarId: 'local', familyCalendarId: 'family' });
    expect(await weeks.familyCalendar()).toEqual({ ownerId: dima.id, calendarId: 'family' }); // same calendar: owner kept
    await expect(weeks.saveCalendarSettings(toma, { readCalendarIds: ['nope'] })).rejects.toThrow(/Unknown calendar/);
  });

  it('finds and removes duplicates of family events in a personal calendar', async () => {
    const res = await weeks.addFamilyEvent(dima, skate);
    if (!('event' in res)) throw new Error('expected event');
    // Google would put a guest copy (same iCalUID) in Dima's calendar; Dima also typed the same event by hand.
    const data = await personal.load(dima.id);
    data.events.push({ ...skate, id: 'copy1', uid: res.event.uid, calendarId: 'local' }, { ...skate, title: 'skate park ', id: 'hand1', uid: 'hand1', calendarId: 'local' });
    data.events.push({ ...skate, title: 'Basen', id: 'other', uid: 'other', calendarId: 'local' });
    await personal.save(dima.id, data);
    const found = await weeks.familyDuplicates(dima, dima.id, '2026-12-14', '2026-12-20');
    expect(found.map((d) => [d.eventId, d.kind])).toEqual([['copy1', 'copy'], ['hand1', 'same']]);
    // Without the family calendar in Settings the copy is how Dima sees the event, so it stays.
    expect((await weeks.removeFamilyDuplicates(dima, dima.id, '2026-12-14', '2026-12-20')).kept.map((d) => d.eventId)).toEqual(['copy1']);
    await weeks.saveCalendarSettings(dima, { readCalendarIds: ['local'], writeCalendarId: 'local', familyCalendarId: 'family' });
    expect((await weeks.removeFamilyDuplicates(dima, dima.id, '2026-12-14', '2026-12-20')).removed.map((d) => d.eventId)).toEqual(['copy1']);
    expect((await weeks.listFamilyEvents(dima, '2026-12-16', '2026-12-16'))[0].attendeeEmails).not.toContain('Dima@Example.com');
    expect((await personal.load(dima.id)).events.map((e) => e.id)).toEqual(['copy1', 'other']); // Google would drop copy1 itself
  });

  it('counts a vacation (all-day) as busy and shows each event once', async () => {
    await weeks.addFamilyEvent(dima, { title: 'Urlop', date: '2026-12-19', allDay: true, endDate: '2026-12-27' });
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
