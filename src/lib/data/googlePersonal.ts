import { randomUUID } from 'node:crypto';
import { calendar, type calendar_v3 } from '@googleapis/calendar';
import { sheets, type sheets_v4 } from '@googleapis/sheets';
import type { OAuth2Client } from 'google-auth-library';
import type { CalEvent, EventInput, ISODate, Item, Lesson, LongTask, Question, Template } from '../domain/types';
import { occurrences, SIGNATURE } from '../domain/events';
import { addDays, localDateTime } from '../domain/week';
import { userClient } from '../google/oauth';
import type { Repo } from '../system/repo';
import type { NewItem, PersonalDataSource, PersonalWeekRaw } from './personal';

/**
 * Production data source: each person's own Google calendars and their
 * "Family Scheduler – <name>" spreadsheet (created by the app, so the drive.file scope can reach it).
 * Plain, readable tabs with a header row; no points here (those live in the encrypted system sheet).
 */
const TABS = {
  Templates: ['id', 'title', 'weekdays', 'start', 'end'],
  Lessons: ['weekday', 'slot', 'start', 'end', 'subject'],
  Items: ['id', 'kind', 'title', 'date', 'start', 'end', 'due', 'templateId', 'done', 'doneBy', 'doneAt'],
  Questions: ['id', 'date', 'text', 'answer', 'answeredBy'],
  LongTasks: ['id', 'title', 'startDate', 'dueDate', 'done'],
} as const;
type TabName = keyof typeof TABS;

const col = (n: number) => String.fromCharCode(64 + n); // 1 → A (tabs have < 26 columns)
const lastCol = (tab: TabName) => col(TABS[tab].length);

function toRow(tab: TabName, obj: Record<string, unknown>): string[] {
  return TABS[tab].map((k) => {
    const v = obj[k];
    if (v === undefined || v === null) return '';
    if (Array.isArray(v)) return v.join(',');
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  });
}

function fromRow(tab: TabName, row: string[]): Record<string, string> {
  return Object.fromEntries(TABS[tab].map((k, i) => [k, row[i] ?? '']));
}

const opt = (s: string) => (s === '' ? undefined : s);
const bool = (s: string) => s.toUpperCase() === 'TRUE';

export class GooglePersonalData implements PersonalDataSource {
  constructor(
    private repo: Repo,
    private timeZone: string,
  ) {}

  private async link(userId: string) {
    const link = await this.repo.getGoogleLink(userId);
    if (!link?.refreshToken) throw new Error('This person has not connected Google yet');
    return link;
  }
  private async clients(userId: string): Promise<{ auth: OAuth2Client; sheetsApi: sheets_v4.Sheets; calApi: calendar_v3.Calendar; sheetId?: string; link: Awaited<ReturnType<GooglePersonalData['link']>> }> {
    const link = await this.link(userId);
    const auth = userClient(link.refreshToken);
    return { auth, sheetsApi: sheets({ version: 'v4', auth }), calApi: calendar({ version: 'v3', auth }), sheetId: link.taskSheetId, link };
  }
  private async sheet(userId: string) {
    const c = await this.clients(userId);
    if (!c.sheetId) throw new Error('Task sheet not created yet; finish the Google connection step');
    return { api: c.sheetsApi, id: c.sheetId };
  }

  async ensureTaskSheet(userId: string, name: string): Promise<string> {
    const c = await this.clients(userId);
    if (c.sheetId) return c.sheetId;
    const created = await c.sheetsApi.spreadsheets.create({
      requestBody: {
        properties: { title: `Family Scheduler – ${name}`, locale: 'pl_PL', timeZone: this.timeZone },
        sheets: (Object.keys(TABS) as TabName[]).map((title) => ({ properties: { title, gridProperties: { frozenRowCount: 1 } } })),
      },
    });
    const id = created.data.spreadsheetId!;
    await c.sheetsApi.spreadsheets.values.batchUpdate({
      spreadsheetId: id,
      requestBody: {
        valueInputOption: 'RAW',
        data: (Object.keys(TABS) as TabName[]).map((tab) => ({ range: `${tab}!A1`, values: [[...TABS[tab]]] })),
      },
    });
    await this.repo.upsertGoogleLink(userId, { taskSheetId: id });
    return id;
  }

  private async readTab(api: sheets_v4.Sheets, id: string, tab: TabName): Promise<Record<string, string>[]> {
    const res = await api.spreadsheets.values.get({ spreadsheetId: id, range: `${tab}!A2:${lastCol(tab)}` });
    return (res.data.values ?? []).filter((r) => r.some((c) => c !== '')).map((r) => fromRow(tab, r.map(String)));
  }

  private async appendRow(userId: string, tab: TabName, obj: Record<string, unknown>) {
    const { api, id } = await this.sheet(userId);
    await api.spreadsheets.values.append({
      spreadsheetId: id,
      range: `${tab}!A:${lastCol(tab)}`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [toRow(tab, obj)] },
    });
  }

  /** Updates the row whose first column equals obj.id; appends when missing. */
  private async upsertRow(userId: string, tab: TabName, obj: Record<string, unknown> & { id: string }) {
    const { api, id } = await this.sheet(userId);
    const res = await api.spreadsheets.values.get({ spreadsheetId: id, range: `${tab}!A:A` });
    const rowIdx = (res.data.values ?? []).findIndex((r) => r[0] === obj.id);
    if (rowIdx < 1) return this.appendRow(userId, tab, obj);
    await api.spreadsheets.values.update({
      spreadsheetId: id,
      range: `${tab}!A${rowIdx + 1}:${lastCol(tab)}${rowIdx + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values: [toRow(tab, obj)] },
    });
  }

  async readWeek(userId: string, dates: ISODate[]): Promise<PersonalWeekRaw> {
    const c = await this.clients(userId);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const inWeek = (d: ISODate) => d >= first && d <= last;

    const sheetPart = c.sheetId
      ? await Promise.all((Object.keys(TABS) as TabName[]).map((t) => this.readTab(c.sheetsApi, c.sheetId!, t)))
      : [[], [], [], [], []];
    const [tpl, les, its, qs, lts] = sheetPart;

    const templates: Template[] = tpl.map((r) => ({ id: r.id, title: r.title, weekdays: r.weekdays.split(',').filter(Boolean).map(Number), start: r.start, end: r.end }));
    const lessons: Lesson[] = les.map((r) => ({ weekday: Number(r.weekday), slot: Number(r.slot), start: r.start, end: r.end, subject: r.subject }));
    const items: Item[] = its
      .map((r) => ({
        id: r.id,
        kind: r.kind as Item['kind'],
        title: r.title,
        date: r.date,
        start: opt(r.start),
        end: opt(r.end),
        due: opt(r.due),
        templateId: opt(r.templateId),
        done: bool(r.done),
        doneBy: opt(r.doneBy),
        doneAt: opt(r.doneAt),
      }))
      .filter((i) => inWeek(i.date));
    const questions: Question[] = qs.map((r) => ({ id: r.id, date: r.date, text: r.text, answer: opt(r.answer), answeredBy: opt(r.answeredBy) })).filter((q) => inWeek(q.date));
    const longTasks: LongTask[] = lts
      .map((r) => ({ id: r.id, title: r.title, startDate: r.startDate, dueDate: r.dueDate, done: bool(r.done) }))
      .filter((t) => t.startDate <= last && t.dueDate >= first);

    const events = await this.readEventsWith(c, first, last);
    return { lessons, templates, items, questions, longTasks, events };
  }

  async readEvents(userId: string, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    return this.readEventsWith(await this.clients(userId), from, to);
  }
  private async readEventsWith(c: Awaited<ReturnType<GooglePersonalData['clients']>>, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    const lists = await Promise.all(c.link.readCalendarIds.map((calendarId) => this.listWith(c.calApi, calendarId, from, to)));
    return lists.flat();
  }

  async listEvents(userId: string, calendarId: string, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    return this.listWith((await this.clients(userId)).calApi, calendarId, from, to);
  }
  private async listWith(calApi: calendar_v3.Calendar, calendarId: string, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    const events: CalEvent[] = [];
    let pageToken: string | undefined;
    do {
      const res = await calApi.events.list({
        calendarId,
        timeMin: `${addDays(from, -1)}T00:00:00Z`,
        timeMax: `${addDays(to, 2)}T00:00:00Z`,
        singleEvents: true, // recurring series come back as occurrences, each deletable by its own id
        orderBy: 'startTime',
        maxResults: 250,
        pageToken,
      });
      for (const ev of res.data.items ?? []) {
        const mapped = this.mapEvent(ev, calendarId);
        if (mapped && mapped.date <= to && (mapped.endDate ?? mapped.date) >= from) events.push(mapped);
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
    return events;
  }

  async getEvent(userId: string, calendarId: string, eventId: string): Promise<CalEvent | undefined> {
    const c = await this.clients(userId);
    try {
      return this.mapEvent((await c.calApi.events.get({ calendarId, eventId })).data, calendarId);
    } catch (err) {
      if ((err as { code?: number }).code === 404) return undefined;
      throw err;
    }
  }

  async writeEvent(userId: string, calendarId: string, e: EventInput, attendeeEmails: string[], eventId?: string): Promise<CalEvent> {
    const c = await this.clients(userId);
    const requestBody = { ...this.eventBody(e), attendees: attendeeEmails.map((email) => ({ email })), guestsCanModify: false };
    const res = eventId
      ? await c.calApi.events.update({ calendarId, eventId, sendUpdates: 'all', requestBody })
      : await c.calApi.events.insert({ calendarId, sendUpdates: 'all', requestBody });
    return { ...e, id: res.data.id!, calendarId, uid: res.data.iCalUID ?? undefined, attendeeEmails, managed: true };
  }

  async deleteEvent(userId: string, calendarId: string, eventId: string): Promise<void> {
    const c = await this.clients(userId);
    await c.calApi.events.delete({ calendarId, eventId, sendUpdates: 'all' });
  }

  async shareEvent(userId: string, calendarId: string, eventId: string, emails: string[]): Promise<CalEvent> {
    const c = await this.clients(userId);
    return this.addGuests(c.calApi, calendarId, await this.seriesOf(c.calApi, calendarId, eventId), emails);
  }

  async moveEvent(from: { userId: string; calendarId: string }, eventId: string, to: { userId: string; calendarId: string }, emails: string[]): Promise<CalEvent> {
    const src = await this.clients(from.userId);
    const ev = await this.seriesOf(src.calApi, from.calendarId, eventId);
    if (from.userId === to.userId) {
      // events.move keeps the id, recurrence and existing guests' copies; it only works within one account.
      const moved = (await src.calApi.events.move({ calendarId: from.calendarId, eventId: ev.id!, destination: to.calendarId, sendUpdates: 'none' })).data;
      return this.addGuests(src.calApi, to.calendarId, moved, emails);
    }
    // Across accounts: copy (with the series rule) into the target calendar first, then delete the original.
    const dst = await this.clients(to.userId);
    const have = new Set((ev.attendees ?? []).map((a) => a.email?.toLowerCase()));
    const attendees = [...(ev.attendees ?? []).map((a) => ({ email: a.email })), ...emails.filter((e) => !have.has(e.toLowerCase())).map((email) => ({ email }))];
    const copy = (
      await dst.calApi.events.insert({
        calendarId: to.calendarId,
        sendUpdates: 'all',
        requestBody: {
          summary: ev.summary,
          description: ev.description || SIGNATURE,
          extendedProperties: { shared: { src: SIGNATURE.slice(1) } },
          start: ev.start,
          end: ev.end,
          recurrence: ev.recurrence,
          attendees,
        },
      })
    ).data;
    await src.calApi.events.delete({ calendarId: from.calendarId, eventId: ev.id!, sendUpdates: 'all' });
    return this.mapEvent(copy, to.calendarId)!;
  }

  /** The event itself, or its series when given one occurrence; refuses events someone else organizes. */
  private async seriesOf(calApi: calendar_v3.Calendar, calendarId: string, eventId: string): Promise<calendar_v3.Schema$Event> {
    const one = (await calApi.events.get({ calendarId, eventId })).data;
    const ev = one.recurringEventId ? (await calApi.events.get({ calendarId, eventId: one.recurringEventId })).data : one;
    if (ev.organizer && !ev.organizer.self) throw new Error(`Only the organizer can change guests: "${ev.summary}" was sent by ${ev.organizer.email}`);
    return ev;
  }

  async removeGuest(userId: string, calendarId: string, eventId: string, email: string): Promise<void> {
    const c = await this.clients(userId);
    const ev = await this.seriesOf(c.calApi, calendarId, eventId);
    const attendees = (ev.attendees ?? []).filter((a) => a.email?.toLowerCase() !== email.toLowerCase());
    await c.calApi.events.patch({ calendarId, eventId: ev.id!, sendUpdates: 'none', requestBody: { attendees } });
  }

  private async addGuests(calApi: calendar_v3.Calendar, calendarId: string, ev: calendar_v3.Schema$Event, emails: string[]): Promise<CalEvent> {
    const have = new Set((ev.attendees ?? []).map((a) => a.email?.toLowerCase()));
    const attendees = [...(ev.attendees ?? []), ...emails.filter((e) => !have.has(e.toLowerCase())).map((email) => ({ email }))];
    const res = await calApi.events.patch({ calendarId, eventId: ev.id!, sendUpdates: 'all', requestBody: { attendees } });
    return this.mapEvent(res.data, calendarId)!;
  }

  private mapEvent(ev: calendar_v3.Schema$Event, calendarId: string): CalEvent | undefined {
    if (ev.status === 'cancelled' || !ev.start) return undefined;
    if (ev.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return undefined;
    const title = ev.summary ?? '(bez tytułu)';
    const managed = ev.extendedProperties?.shared?.src === SIGNATURE.slice(1) || undefined;
    const common = { id: ev.id!, managed, title, calendarId, uid: ev.iCalUID ?? undefined, attendeeEmails: ev.attendees?.map((a) => a.email!).filter(Boolean) };
    if (ev.start.date) {
      const endExclusive = ev.end?.date ?? addDays(ev.start.date, 1);
      return { ...common, date: ev.start.date, endDate: addDays(endExclusive, -1), allDay: true };
    }
    if (!ev.start.dateTime) return undefined;
    const s = localDateTime(ev.start.dateTime, this.timeZone);
    const e = ev.end?.dateTime ? localDateTime(ev.end.dateTime, this.timeZone) : undefined;
    if (e && e.date !== s.date) return { ...common, date: s.date, endDate: e.date, allDay: true };
    return { ...common, date: s.date, start: s.time, end: e?.time };
  }

  private eventBody(input: EventInput): calendar_v3.Schema$Event {
    if (input.repeat) {
      // RFC 5545 always counts DTSTART as an occurrence, so start on the first matching weekday.
      const e = occurrences(input)[0];
      const byDay = input.repeat.weekdays.map((d) => ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'][d - 1]).join(',');
      return { ...this.eventBody(e), recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${input.repeat.until.replaceAll('-', '')}T235959Z`] };
    }
    const e = input;
    // `shared` so guests' copies of family events carry the marker too.
    const signed = { summary: e.title, description: SIGNATURE, extendedProperties: { shared: { src: SIGNATURE.slice(1) } } };
    return e.allDay
      ? { ...signed, start: { date: e.date }, end: { date: addDays(e.endDate ?? e.date, 1) } }
      : {
          ...signed,
          start: { dateTime: `${e.date}T${e.start}:00`, timeZone: this.timeZone },
          end: { dateTime: `${e.date}T${e.end ?? e.start}:00`, timeZone: this.timeZone },
        };
  }

  async addItem(userId: string, item: NewItem): Promise<Item> {
    const out: Item = { id: randomUUID(), done: false, ...item };
    await this.appendRow(userId, 'Items', out as unknown as Record<string, unknown>);
    return out;
  }
  async saveItem(userId: string, item: Item): Promise<Item> {
    await this.upsertRow(userId, 'Items', item as unknown as Record<string, unknown> & { id: string });
    return item;
  }
  async addTemplate(userId: string, t: Omit<Template, 'id'>): Promise<Template> {
    const out = { id: randomUUID(), ...t };
    await this.appendRow(userId, 'Templates', out);
    return out;
  }
  async setTimetable(userId: string, lessons: Lesson[]): Promise<void> {
    const { api, id } = await this.sheet(userId);
    await api.spreadsheets.values.clear({ spreadsheetId: id, range: 'Lessons!A2:E' });
    if (lessons.length) {
      await api.spreadsheets.values.update({
        spreadsheetId: id,
        range: 'Lessons!A2',
        valueInputOption: 'RAW',
        requestBody: { values: lessons.map((l) => toRow('Lessons', l as unknown as Record<string, unknown>)) },
      });
    }
  }
  async addQuestion(userId: string, q: Omit<Question, 'id'>): Promise<Question> {
    const out = { id: randomUUID(), ...q };
    await this.appendRow(userId, 'Questions', out);
    return out;
  }
  async saveQuestion(userId: string, q: Question): Promise<Question> {
    await this.upsertRow(userId, 'Questions', q as unknown as Record<string, unknown> & { id: string });
    return q;
  }
  async addLongTask(userId: string, t: Omit<LongTask, 'id' | 'done'>): Promise<LongTask> {
    const out: LongTask = { id: randomUUID(), done: false, ...t };
    await this.appendRow(userId, 'LongTasks', out as unknown as Record<string, unknown>);
    return out;
  }
  async saveLongTask(userId: string, t: LongTask): Promise<LongTask> {
    await this.upsertRow(userId, 'LongTasks', t as unknown as Record<string, unknown> & { id: string });
    return t;
  }
  async addEvent(userId: string, e: EventInput, attendeeEmails: string[] = []): Promise<CalEvent> {
    const c = await this.clients(userId);
    const calendarId = c.link.writeCalendarId ?? 'primary';
    const guests = attendeeEmails.length ? { attendees: attendeeEmails.map((email) => ({ email })) } : {};
    const res = await c.calApi.events.insert({ calendarId, sendUpdates: attendeeEmails.length ? 'all' : 'none', requestBody: { ...this.eventBody(e), ...guests } });
    return { ...e, id: res.data.id!, calendarId, uid: res.data.iCalUID ?? undefined, managed: true, ...(attendeeEmails.length ? { attendeeEmails } : {}) };
  }
  async listCalendars(userId: string) {
    const c = await this.clients(userId);
    const res = await c.calApi.calendarList.list({ minAccessRole: 'reader' });
    return (res.data.items ?? []).map((cal) => ({ id: cal.id!, name: cal.summaryOverride ?? cal.summary ?? cal.id!, primary: cal.primary ?? undefined }));
  }
}
