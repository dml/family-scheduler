import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { occurrences } from '../domain/events';
import type { CalEvent, EventInput, ISODate, Item, Lesson, LongTask, Question, Template } from '../domain/types';
import type { NewItem, PersonalDataSource, PersonalWeekRaw } from './personal';

/** Development stand-in for a person's Google task sheet + calendars: .data/people/<userId>.json */
interface PersonFile {
  lessons: Lesson[];
  templates: Template[];
  items: Item[];
  questions: Question[];
  longTasks: LongTask[];
  events: CalEvent[];
}

const EMPTY: PersonFile = { lessons: [], templates: [], items: [], questions: [], longTasks: [], events: [] };

export class LocalPersonalData implements PersonalDataSource {
  constructor(private dir = path.join(process.cwd(), '.data', 'people')) {}

  private file(userId: string) {
    if (!/^[\w-]+$/.test(userId)) throw new Error('Bad user id');
    return path.join(this.dir, `${userId}.json`);
  }
  async load(userId: string): Promise<PersonFile> {
    try {
      return { ...EMPTY, ...JSON.parse(await fs.readFile(this.file(userId), 'utf8')) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(EMPTY);
      throw err;
    }
  }
  async save(userId: string, data: PersonFile) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(userId), JSON.stringify(data, null, 2));
  }
  private async mutate<T>(userId: string, fn: (d: PersonFile) => T): Promise<T> {
    const d = await this.load(userId);
    const out = fn(d);
    await this.save(userId, d);
    return out;
  }

  async ensureTaskSheet(userId: string) {
    const d = await this.load(userId);
    await this.save(userId, d);
    return this.file(userId);
  }

  async readWeek(userId: string, dates: ISODate[]): Promise<PersonalWeekRaw> {
    const d = await this.load(userId);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const inWeek = (date: ISODate) => date >= first && date <= last;
    return {
      lessons: d.lessons,
      templates: d.templates,
      items: d.items.filter((i) => inWeek(i.date)),
      questions: d.questions.filter((q) => inWeek(q.date)),
      longTasks: d.longTasks.filter((t) => t.startDate <= last && t.dueDate >= first),
      events: d.events.filter((e) => (e.allDay ? e.date <= last && (e.endDate ?? e.date) >= first : inWeek(e.date))),
    };
  }

  addItem(userId: string, item: NewItem) {
    return this.mutate(userId, (d) => {
      const it: Item = { id: randomUUID(), done: false, ...item };
      d.items.push(it);
      return it;
    });
  }
  saveItem(userId: string, item: Item) {
    return this.mutate(userId, (d) => {
      const i = d.items.findIndex((x) => x.id === item.id);
      if (i >= 0) d.items[i] = item;
      else d.items.push(item);
      return item;
    });
  }
  addTemplate(userId: string, t: Omit<Template, 'id'>) {
    return this.mutate(userId, (d) => {
      const tpl = { id: randomUUID(), ...t };
      d.templates.push(tpl);
      return tpl;
    });
  }
  setTimetable(userId: string, lessons: Lesson[]) {
    return this.mutate(userId, (d) => {
      d.lessons = lessons;
    });
  }
  addQuestion(userId: string, q: Omit<Question, 'id'>) {
    return this.mutate(userId, (d) => {
      const out = { id: randomUUID(), ...q };
      d.questions.push(out);
      return out;
    });
  }
  saveQuestion(userId: string, q: Question) {
    return this.mutate(userId, (d) => {
      const i = d.questions.findIndex((x) => x.id === q.id);
      if (i < 0) throw new Error(`Question ${q.id} not found`);
      d.questions[i] = q;
      return q;
    });
  }
  addLongTask(userId: string, t: Omit<LongTask, 'id' | 'done'>) {
    return this.mutate(userId, (d) => {
      const out: LongTask = { id: randomUUID(), done: false, ...t };
      d.longTasks.push(out);
      return out;
    });
  }
  saveLongTask(userId: string, t: LongTask) {
    return this.mutate(userId, (d) => {
      const i = d.longTasks.findIndex((x) => x.id === t.id);
      if (i < 0) throw new Error(`Long task ${t.id} not found`);
      d.longTasks[i] = t;
      return t;
    });
  }
  addEvent(userId: string, e: EventInput, attendeeEmails: string[] = []) {
    return this.mutate(userId, (d) => {
      const id = randomUUID();
      const all = series(e, id, 'local').map((x) => (attendeeEmails.length ? { ...x, attendeeEmails } : x));
      d.events.push(...all);
      return { ...all[0], repeat: e.repeat };
    });
  }
  async listCalendars() {
    return [
      { id: 'local', name: 'Kalendarz lokalny (dev)', primary: true },
      { id: 'family', name: 'Rodzina (dev)' },
    ];
  }

  // Calendars other than a person's own 'local' one (e.g. the family calendar): <dir>/calendar.<id>.json
  // (the dot keeps them apart from <userId>.json).
  private calFile(calendarId: string) {
    if (!/^[\w-]+$/.test(calendarId)) throw new Error('Bad calendar id');
    return path.join(this.dir, `calendar.${calendarId}.json`);
  }
  private async loadCal(userId: string, calendarId: string): Promise<CalEvent[]> {
    if (calendarId === 'local') return (await this.load(userId)).events;
    try {
      return JSON.parse(await fs.readFile(this.calFile(calendarId), 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }
  private async saveCal(userId: string, calendarId: string, events: CalEvent[]) {
    if (calendarId === 'local') return this.mutate(userId, (d) => void (d.events = events));
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.calFile(calendarId), JSON.stringify(events, null, 2));
  }

  async readEvents(userId: string, from: ISODate, to: ISODate) {
    return this.listEvents(userId, 'local', from, to);
  }
  async listEvents(userId: string, calendarId: string, from: ISODate, to: ISODate) {
    return (await this.loadCal(userId, calendarId)).filter((e) => e.date <= to && (e.endDate ?? e.date) >= from);
  }
  async getEvent(userId: string, calendarId: string, eventId: string) {
    return (await this.loadCal(userId, calendarId)).find((e) => e.id === eventId);
  }
  async shareEvent(userId: string, calendarId: string, eventId: string, emails: string[]) {
    const events = await this.loadCal(userId, calendarId);
    const uid = events.find((e) => e.id === eventId)?.uid;
    if (!uid) throw new Error(`Event ${eventId} not found`);
    for (const e of events.filter((x) => x.uid === uid)) e.attendeeEmails = [...new Set([...(e.attendeeEmails ?? []), ...emails])];
    await this.saveCal(userId, calendarId, events);
    return events.find((e) => e.id === eventId)!;
  }
  async removeGuest(userId: string, calendarId: string, eventId: string, email: string) {
    const events = await this.loadCal(userId, calendarId);
    const uid = events.find((e) => e.id === eventId)?.uid;
    if (!uid) throw new Error(`Event ${eventId} not found`);
    for (const e of events.filter((x) => x.uid === uid)) e.attendeeEmails = (e.attendeeEmails ?? []).filter((m) => m.toLowerCase() !== email.toLowerCase());
    await this.saveCal(userId, calendarId, events);
  }
  async moveEvent(from: { userId: string; calendarId: string }, eventId: string, to: { userId: string; calendarId: string }, emails: string[]) {
    const src = await this.loadCal(from.userId, from.calendarId);
    const uid = src.find((e) => e.id === eventId)?.uid;
    if (!uid) throw new Error(`Event ${eventId} not found`);
    const moving = src.filter((e) => e.uid === uid).map((e) => ({ ...e, calendarId: to.calendarId, attendeeEmails: [...new Set([...(e.attendeeEmails ?? []), ...emails])] }));
    await this.saveCal(from.userId, from.calendarId, src.filter((e) => e.uid !== uid));
    await this.saveCal(to.userId, to.calendarId, [...(await this.loadCal(to.userId, to.calendarId)), ...moving]);
    return moving.find((e) => e.id === eventId)!;
  }
  async writeEvent(userId: string, calendarId: string, e: EventInput, attendeeEmails: string[], eventId?: string) {
    const events = await this.loadCal(userId, calendarId);
    const id = eventId ?? randomUUID();
    if (e.repeat && eventId) throw new Error('Updating a repeating event is not supported locally'); // shortcut: dev store only; Google handles it
    const out: CalEvent = { ...e, id, uid: id, calendarId, attendeeEmails, managed: true };
    const i = events.findIndex((x) => x.id === id);
    if (eventId && i < 0) throw new Error(`Event ${eventId} not found`);
    if (i >= 0) events[i] = out;
    else events.push(...series(e, id, calendarId).map((x) => ({ ...x, attendeeEmails })));
    await this.saveCal(userId, calendarId, events);
    return { ...out, id: e.repeat ? `${id}_${out.date}` : id };
  }
  async deleteEvent(userId: string, calendarId: string, eventId: string) {
    await this.saveCal(userId, calendarId, (await this.loadCal(userId, calendarId)).filter((e) => e.id !== eventId));
  }
}

/** Stores a series like Google's expanded instances: one event per occurrence, ids `<id>_<date>`, shared uid. */
function series(e: EventInput, id: string, calendarId: string): CalEvent[] {
  if (!e.repeat) return [{ ...e, id, uid: id, calendarId, managed: true }];
  return occurrences(e).map((o) => ({ ...o, repeat: undefined, id: `${id}_${o.date}`, uid: id, calendarId, managed: true }));
}
