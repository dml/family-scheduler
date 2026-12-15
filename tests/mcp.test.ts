import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@/lib/crypto/cells';
import { LocalPersonalData } from '@/lib/data/localPersonal';
import type { CalEvent } from '@/lib/domain/types';
import { createMcpServer } from '@/lib/mcp/server';
import { WeekService } from '@/lib/services/weekService';
import { Repo, type User } from '@/lib/system/repo';
import { MemoryRowStore } from '@/lib/system/rowStore';
import { SystemStore } from '@/lib/system/store';

/** The four example requests from the MCP design, run as real tool calls over an in-memory MCP connection. */
let client: Client;
let weeks: WeekService;
let dima: User;
let jegor: User;
let ania: User;
let toma: User;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(name: string, args: Record<string, unknown>): Promise<any> {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as { text: string }[])[0].text;
  if (res.isError) throw new Error(text);
  return JSON.parse(text);
}

beforeEach(async () => {
  const repo = new Repo(new SystemStore(new MemoryRowStore(), parseKeyRing(randomBytes(32).toString('base64'), 1), 0));
  weeks = new WeekService(repo, new LocalPersonalData(mkdtempSync(path.join(tmpdir(), 'fs-mcp-'))));
  dima = await repo.createUser({ name: 'Dima', role: 'admin', status: 'active' });
  jegor = await repo.createUser({ name: 'Jegor', role: 'kid', status: 'active' });
  toma = await repo.createUser({ name: 'Toma', role: 'admin', status: 'active' });
  ania = await repo.createUser({ name: 'Ania', role: 'kid', status: 'active' }); // no Google account
  for (const u of [dima, jegor, toma]) await repo.upsertGoogleLink(u.id, { googleEmail: `${u.name}@example.com` });
  await weeks.setFamilyCalendar(dima, 'family');

  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(dima, { repo, weeks }).connect(a);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
});

describe('MCP tools', () => {
  it('adds a vacation for everyone, skipping people without Google', async () => {
    const vacation = { title: 'Urlop', date: '2026-12-28', endDate: '2027-01-03', allDay: true };
    const res = await call('add_family_event', vacation);
    expect(res.skipped).toEqual(['Ania']);
    expect(res.event.attendeeEmails).toEqual(['Dima@example.com', 'Jegor@example.com', 'Toma@example.com']);
    const week = await call('get_week', { personId: jegor.id, week: '2026-W53' });
    expect(week.events.map((e: CalEvent) => e.title)).toEqual(['Urlop']);
  });

  it('adds a task for a kid', async () => {
    const title = 'Zapytaj nauczyciela matematyki, kiedy i o której jest konkurs';
    await call('add_item', { personId: jegor.id, kind: 'task', title, date: '2026-12-15' });
    const week = await call('get_week', { personId: jegor.id, week: '2026-W51' });
    expect(week.items.map((i: { title: string }) => i.title)).toContain(title);
  });

  it('adds a repeating training, warns about clashes, and cancels occurrences in a date range', async () => {
    const training = { personId: jegor.id, title: 'Skatepark (w tym 30 min dojazdu)', date: '2026-12-14', start: '15:30', end: '17:30', repeat: { weekdays: [1, 3], until: '2027-01-31' } };
    await call('add_event', { personId: jegor.id, title: 'Dentysta', date: '2027-01-13', start: '17:00', end: '18:00' });
    const clash = await call('add_event', training);
    expect(clash.conflicts.map((c: CalEvent) => c.title)).toEqual(['Dentysta']);
    expect((await call('add_event', { ...training, force: true })).event.date).toBe('2026-12-14');

    const holidays = (await call('list_events', { personId: jegor.id, from: '2026-12-28', to: '2027-01-03' })) as CalEvent[];
    const trainings = holidays.filter((e) => e.title.startsWith('Skatepark'));
    expect(trainings.map((e) => e.date)).toEqual(['2026-12-28', '2026-12-30']);
    expect(trainings.every((e) => e.managed)).toBe(true);
    for (const e of trainings) await call('delete_event', { personId: jegor.id, calendarId: e.calendarId, eventId: e.id });

    const left = (await call('list_events', { personId: jegor.id, from: '2026-12-21', to: '2027-01-06' })) as CalEvent[];
    expect(left.filter((e) => e.title.startsWith('Skatepark')).map((e) => e.date)).toEqual(['2026-12-21', '2026-12-23', '2027-01-04', '2027-01-06']);
  });

  it('shares a whole series by contact name, skipping family without Google and refusing unknown names', async () => {
    const lider = { title: 'Lider - Szkółka narciarska', date: '2027-01-09', start: '09:00', end: '12:00', repeat: { weekdays: [6], until: '2027-01-23' } };
    await call('add_event', { personId: jegor.id, ...lider });
    const [first] = (await call('list_events', { personId: jegor.id, from: '2027-01-09', to: '2027-01-09' })) as CalEvent[];
    expect(first.attendeeEmails).toBeUndefined(); // private until shared
    const share = { personId: jegor.id, calendarId: first.calendarId, eventId: first.id };
    await expect(call('share_event', { ...share, with: ['Babcia'] })).rejects.toThrow(/Unknown contact: Babcia/);
    await call('set_contact', { name: 'Babcia', email: 'babcia@example.com' });
    expect((await call('list_contacts', {})).map((c: { name: string }) => c.name)).toEqual(['Babcia', 'Dima', 'Jegor', 'Toma']);
    const res = await call('share_event', { ...share, with: ['toma', 'Babcia', 'Ania'] });
    expect(res.skipped).toEqual(['Ania']);
    const all = (await call('list_events', { personId: jegor.id, from: '2027-01-01', to: '2027-01-31' })) as CalEvent[];
    expect(all.map((e) => [e.date, e.attendeeEmails])).toEqual(['2027-01-09', '2027-01-16', '2027-01-23'].map((d) => [d, ['Toma@example.com', 'babcia@example.com']]));
  });

  it("adds a kid's event with parents as guests, and moves it to the family calendar for everyone", async () => {
    const skate = { personId: jegor.id, title: 'Skatepark', date: '2027-01-11', start: '15:30', end: '17:30', repeat: { weekdays: [1], until: '2027-01-18' } };
    const res = await call('add_event', { ...skate, shareWith: ['Dima', 'Toma'] });
    expect(res.event.attendeeEmails).toEqual(['Dima@example.com', 'Toma@example.com']);
    const moved = await call('move_to_family_calendar', { personId: jegor.id, calendarId: res.event.calendarId, eventId: res.event.id });
    expect(moved.skipped).toEqual(['Ania']);
    expect(moved.event.attendeeEmails).toEqual(['Dima@example.com', 'Toma@example.com', 'Jegor@example.com']);
    expect(await call('list_events', { personId: jegor.id, from: '2027-01-11', to: '2027-01-18' })).toEqual([]);
    const fam = (await call('list_family_events', { from: '2027-01-11', to: '2027-01-18' })) as CalEvent[];
    expect(fam.map((e) => [e.date, e.attendeeIds?.length])).toEqual([['2027-01-11', 3], ['2027-01-18', 3]]);
  });

  it('refuses to delete a family event through delete_event', async () => {
    await expect(call('delete_event', { personId: jegor.id, calendarId: 'family', eventId: 'x' })).rejects.toThrow(/delete_family_event/);
  });
});
